import { createHash, randomUUID } from "node:crypto";

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/u;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const MAX_LINE_ITEMS = 50;
const MAX_QUANTITY = 1_000_000;
const MAX_AMOUNT_KOPECKS = 9_000_000_000_000;

export class CleanSalesError extends Error {
  constructor(message, statusCode = 400, code = "invalid_sale") {
    super(message);
    this.name = "CleanSalesError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function requireMember(principal) {
  if (!principal || !["admin", "seller"].includes(principal.role)) {
    throw new CleanSalesError("A signed-in organization member is required.", 403, "forbidden");
  }
}

function normalizeId(value, label) {
  const id = String(value || "");
  if (!ID_RE.test(id)) throw new CleanSalesError(`${label} is invalid.`);
  return id;
}

async function getOrganization(sql, orgId) {
  const [rows] = await sql`SELECT org_id, currency, is_active
    FROM app_organizations WHERE org_id = ${orgId};`;
  const organization = rows?.[0];
  if (!organization || organization.is_active !== true) {
    throw new CleanSalesError("Organization is unavailable.", 403, "organization_unavailable");
  }
  return organization;
}

async function getStore(sql, principal, requestedStoreId) {
  const orgId = normalizeId(principal.org, "Organization");
  let storeId;
  if (principal.role === "seller") {
    storeId = normalizeId(principal.store, "Store");
    if (requestedStoreId && String(requestedStoreId) !== storeId) {
      throw new CleanSalesError("You cannot access another store.", 403, "forbidden");
    }
  } else if (principal.store !== "all" && principal.isSuperAdmin !== true) {
    storeId = normalizeId(principal.store, "Store");
    if (requestedStoreId && String(requestedStoreId) !== storeId) {
      throw new CleanSalesError("You cannot access another store.", 403, "forbidden");
    }
  } else {
    storeId = normalizeId(requestedStoreId, "Store");
  }
  const [rows] = await sql`SELECT store_id, is_active
    FROM app_stores WHERE org_id = ${orgId} AND store_id = ${storeId};`;
  const store = rows?.[0];
  if (!store || store.is_active !== true) {
    throw new CleanSalesError("Store is unavailable.", 404, "store_not_found");
  }
  return { orgId, storeId };
}

function normalizeSaleInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new CleanSalesError("Sale body must be an object.");
  }
  const saleId = String(input.saleId || "");
  if (!UUID_RE.test(saleId)) {
    throw new CleanSalesError("A UUID saleId is required for safe retry.");
  }

  if (!Array.isArray(input.items) || input.items.length < 1 ||
      input.items.length > MAX_LINE_ITEMS) {
    throw new CleanSalesError(`A sale must contain between 1 and ${MAX_LINE_ITEMS} line items.`);
  }
  const seenProducts = new Set();
  const items = input.items.map((item) => {
    const productId = normalizeId(item?.productId, "Product");
    const quantity = Number(item?.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      throw new CleanSalesError("Sale quantity must be a positive whole number.");
    }
    if (seenProducts.has(productId)) {
      throw new CleanSalesError("A product can appear only once in a sale. Combine its quantity into one line.");
    }
    seenProducts.add(productId);
    return { productId, quantity };
  });

  const discountKopecks = Number(input.discountKopecks ?? 0);
  if (!Number.isSafeInteger(discountKopecks) || discountKopecks < 0 ||
      discountKopecks > MAX_AMOUNT_KOPECKS) {
    throw new CleanSalesError("Discount must be a non-negative integer number of kopecks.");
  }

  if (!Array.isArray(input.payments) || input.payments.length < 1 || input.payments.length > 5) {
    throw new CleanSalesError("A sale must contain between 1 and 5 payment lines.");
  }
  const allowedMethods = new Set(["cash", "cash_check", "cash_no_check", "card", "sbp", "transfer"]);
  const payments = input.payments.map((payment) => {
    const paymentMethod = String(payment?.paymentMethod || "");
    const amountKopecks = Number(payment?.amountKopecks);
    if (!allowedMethods.has(paymentMethod)) {
      throw new CleanSalesError("Unsupported payment method.");
    }
    if (!Number.isSafeInteger(amountKopecks) || amountKopecks <= 0 ||
        amountKopecks > MAX_AMOUNT_KOPECKS) {
      throw new CleanSalesError("Payment amount must be a positive integer number of kopecks.");
    }
    return { paymentMethod, amountKopecks };
  });

  const canonical = {
    items: [...items].sort((a, b) => a.productId.localeCompare(b.productId)),
    discountKopecks,
    payments: [...payments].sort((a, b) =>
      a.paymentMethod.localeCompare(b.paymentMethod) ||
      a.amountKopecks - b.amountKopecks
    )
  };
  const requestHash = createHash("sha256")
    .update(JSON.stringify(canonical))
    .digest("hex");
  return { saleId, ...canonical, requestHash };
}

async function appendAudit(tx, { orgId, actorUserId, saleId, details }) {
  await tx`UPSERT INTO app_audit_events
    (org_id, event_id, actor_user_id, entity_type, entity_id,
     action, details_json, created_at)
    VALUES (${orgId}, ${randomUUID()}, ${actorUserId}, "sale",
      ${saleId}, "created", ${JSON.stringify(details)}, CurrentUtcTimestamp());`;
}

export function createCleanSalesService(sql) {
  if (typeof sql !== "function" || typeof sql.begin !== "function") {
    throw new TypeError("A YDB SQL client is required.");
  }

  async function createSale(principal, input) {
    requireMember(principal);
    const orgId = normalizeId(principal.org, "Organization");
    const sale = normalizeSaleInput(input);
    const { storeId } = await getStore(sql, principal, input.storeId);
    const organization = await getOrganization(sql, orgId);

    const [previousSales] = await sql`SELECT request_hash, total_kopecks, currency
      FROM app_sales WHERE org_id = ${orgId} AND store_id = ${storeId}
        AND sale_id = ${sale.saleId};`;
    if (previousSales?.[0]) {
      const previous = previousSales[0];
      if (String(previous.request_hash) !== sale.requestHash) {
        throw new CleanSalesError("Sale ID was already used for another request.", 409, "idempotency_conflict");
      }
      return {
        saleId: sale.saleId,
        storeId,
        totalKopecks: Number(previous.total_kopecks),
        currency: String(previous.currency),
        replayed: true
      };
    }

    const productLines = [];
    let subtotalKopecks = 0;
    for (const item of sale.items) {
      const [rows] = await sql`SELECT product_id, name, price_kopecks, is_active
        FROM app_products WHERE org_id = ${orgId} AND product_id = ${item.productId};`;
      const product = rows?.[0];
      if (!product || product.is_active !== true) {
        throw new CleanSalesError("A product is unavailable in this organization.", 404, "product_not_found");
      }
      const unitPriceKopecks = Number(product.price_kopecks);
      if (!Number.isSafeInteger(unitPriceKopecks) || unitPriceKopecks <= 0) {
        throw new CleanSalesError("Products in a sale must have a positive price.");
      }
      const lineTotalKopecks = unitPriceKopecks * item.quantity;
      if (!Number.isSafeInteger(lineTotalKopecks) ||
          subtotalKopecks + lineTotalKopecks > MAX_AMOUNT_KOPECKS) {
        throw new CleanSalesError("Sale amount exceeds the allowed limit.");
      }
      subtotalKopecks += lineTotalKopecks;
      productLines.push({
        ...item,
        productName: String(product.name),
        unitPriceKopecks,
        lineTotalKopecks,
        lineId: randomUUID(),
        movementId: randomUUID()
      });
    }

    if (sale.discountKopecks > subtotalKopecks) {
      throw new CleanSalesError("Discount cannot exceed the sale subtotal.");
    }
    const totalKopecks = subtotalKopecks - sale.discountKopecks;
    const paymentTotal = sale.payments.reduce((sum, payment) =>
      sum + payment.amountKopecks, 0
    );
    if (!Number.isSafeInteger(paymentTotal) || paymentTotal !== totalKopecks) {
      throw new CleanSalesError("Payment lines must equal the total sale amount.");
    }

    const paymentRows = sale.payments.map((payment) => ({
      ...payment,
      paymentId: randomUUID()
    }));
    const cashPaymentMethods = new Set(["cash", "cash_check", "cash_no_check"]);
    const cashRows = paymentRows.filter((payment) => cashPaymentMethods.has(payment.paymentMethod))
      .map((payment) => ({ ...payment, entryId: randomUUID() }));

    try {
      await sql.begin({ idempotent: true }, async (tx) => {
        const [existing] = await tx`SELECT request_hash, total_kopecks, currency
          FROM app_sales WHERE org_id = ${orgId} AND store_id = ${storeId}
            AND sale_id = ${sale.saleId};`;
        if (existing?.[0]) {
          if (String(existing[0].request_hash) !== sale.requestHash) {
            throw new CleanSalesError("Sale ID was already used for another request.", 409, "idempotency_conflict");
          }
          return;
        }

        const stockAfter = [];
        for (const line of productLines) {
          const [balances] = await tx`SELECT quantity FROM app_stock_balances
            WHERE org_id = ${orgId} AND store_id = ${storeId}
              AND product_id = ${line.productId};`;
          const before = Number(balances?.[0]?.quantity || 0);
          const after = before - line.quantity;
          if (after < 0) {
            throw new CleanSalesError(
              `Insufficient stock for "${line.productName}".`,
              409,
              "insufficient_stock"
            );
          }
          stockAfter.push({ line, after });
        }

        await tx`INSERT INTO app_sales
          (org_id, store_id, sale_id, cashier_user_id, status,
           subtotal_kopecks, discount_kopecks, total_kopecks, currency,
           request_hash, created_at, updated_at)
          VALUES (${orgId}, ${storeId}, ${sale.saleId}, ${principal.sub},
            "paid", ${subtotalKopecks}, ${sale.discountKopecks}, ${totalKopecks},
            ${String(organization.currency)}, ${sale.requestHash},
            CurrentUtcTimestamp(), CurrentUtcTimestamp());`;

        for (const line of productLines) {
          await tx`INSERT INTO app_sale_items
            (org_id, store_id, sale_id, line_id, product_id,
             product_name_snapshot, quantity, unit_price_kopecks, line_total_kopecks)
            VALUES (${orgId}, ${storeId}, ${sale.saleId}, ${line.lineId},
              ${line.productId}, ${line.productName}, ${line.quantity},
              ${line.unitPriceKopecks}, ${line.lineTotalKopecks});`;
        }

        for (const payment of paymentRows) {
          await tx`INSERT INTO app_sale_payments
            (org_id, store_id, payment_id, sale_id, payment_method,
             amount_kopecks, actor_user_id, created_at)
            VALUES (${orgId}, ${storeId}, ${payment.paymentId}, ${sale.saleId},
              ${payment.paymentMethod}, ${payment.amountKopecks},
              ${principal.sub}, CurrentUtcTimestamp());`;
        }

        for (const { line, after } of stockAfter) {
          await tx`UPSERT INTO app_stock_balances
            (org_id, store_id, product_id, quantity, updated_at)
            VALUES (${orgId}, ${storeId}, ${line.productId}, ${after},
              CurrentUtcTimestamp());`;
          await tx`INSERT INTO app_stock_movements
            (org_id, store_id, movement_id, product_id, related_store_id,
             movement_type, quantity_delta, quantity_after, reason,
             actor_user_id, created_at)
            VALUES (${orgId}, ${storeId}, ${line.movementId}, ${line.productId},
              "", "sale", ${-line.quantity}, ${after},
              ${`Продажа ${sale.saleId}`}, ${principal.sub},
              CurrentUtcTimestamp());`;
        }

        for (const payment of cashRows) {
          await tx`INSERT INTO app_cash_entries
            (org_id, store_id, entry_id, entry_type, amount_kopecks,
             currency, note, actor_user_id, created_at)
            VALUES (${orgId}, ${storeId}, ${payment.entryId}, "sale_payment",
              ${payment.amountKopecks}, ${String(organization.currency)},
              ${`Оплата продажи ${sale.saleId} · ${payment.paymentMethod}`}, ${principal.sub},
              CurrentUtcTimestamp());`;
        }

        await appendAudit(tx, {
          orgId,
          actorUserId: principal.sub,
          saleId: sale.saleId,
          details: {
            storeId, subtotalKopecks, discountKopecks: sale.discountKopecks,
            totalKopecks, items: productLines.map((line) => ({
              productId: line.productId,
              quantity: line.quantity,
              lineTotalKopecks: line.lineTotalKopecks
            }))
          }
        });
      });
    } catch (error) {
      if (error instanceof CleanSalesError) throw error;
      const [replayed] = await sql`SELECT request_hash, total_kopecks, currency
        FROM app_sales WHERE org_id = ${orgId} AND store_id = ${storeId}
          AND sale_id = ${sale.saleId};`;
      if (replayed?.[0] && String(replayed[0].request_hash) === sale.requestHash) {
        return {
          saleId: sale.saleId,
          storeId,
          totalKopecks: Number(replayed[0].total_kopecks),
          currency: String(replayed[0].currency),
          replayed: true
        };
      }
      throw error;
    }

    return {
      saleId: sale.saleId,
      storeId,
      subtotalKopecks,
      discountKopecks: sale.discountKopecks,
      totalKopecks,
      currency: String(organization.currency),
      replayed: false
    };
  }



  async function createReturn(principal, input) {
    requireMember(principal);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new CleanSalesError("Return body must be an object.");
    }
    const returnId = String(input.returnId || "");
    const saleId = String(input.saleId || "");
    if (!UUID_RE.test(returnId) || !UUID_RE.test(saleId)) {
      throw new CleanSalesError("UUID returnId and saleId are required.");
    }
    const reason = String(input.reason || "Возврат товара").trim().slice(0, 200);
    let requestedItems = null;
    if (input.items !== undefined) {
      if (!Array.isArray(input.items) || input.items.length < 1 ||
          input.items.length > MAX_LINE_ITEMS) {
        throw new CleanSalesError("A partial return must contain between 1 and 50 product lines.");
      }
      const seen = new Set();
      requestedItems = input.items.map((item) => {
        const productId = normalizeId(item?.productId, "Product");
        const quantity = Number(item?.quantity);
        if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
          throw new CleanSalesError("Return quantity must be a positive whole number.");
        }
        if (seen.has(productId)) {
          throw new CleanSalesError("A product can appear only once in a return. Combine its quantity into one line.");
        }
        seen.add(productId);
        return { productId, quantity };
      }).sort((a, b) => a.productId.localeCompare(b.productId));
    }
    const requestHash = createHash("sha256")
      .update(JSON.stringify({ saleId, reason, items: requestedItems }))
      .digest("hex");
    const orgId = normalizeId(principal.org, "Organization");
    const { storeId } = await getStore(sql, principal, input.storeId);
    const [previous] = await sql`SELECT sale_id, status, total_kopecks,
      request_hash, payment_breakdown_json
      FROM app_returns WHERE org_id = ${orgId} AND store_id = ${storeId}
        AND return_id = ${returnId};`;
    if (previous?.[0]) {
      if (String(previous[0].request_hash) !== requestHash ||
          String(previous[0].sale_id) !== saleId) {
        throw new CleanSalesError("Return ID was already used for another request.", 409, "idempotency_conflict");
      }
      return {
        returnId, saleId,
        totalKopecks: Number(previous[0].total_kopecks),
        status: String(previous[0].status),
        replayed: true
      };
    }

    try {
      let result;
      await sql.begin({ idempotent: true }, async (tx) => {
        const [existingReturn] = await tx`SELECT sale_id, status, total_kopecks,
          request_hash, payment_breakdown_json
          FROM app_returns WHERE org_id = ${orgId} AND store_id = ${storeId}
            AND return_id = ${returnId};`;
        if (existingReturn?.[0]) {
          if (String(existingReturn[0].request_hash) !== requestHash ||
              String(existingReturn[0].sale_id) !== saleId) {
            throw new CleanSalesError("Return ID was already used for another request.", 409, "idempotency_conflict");
          }
          result = {
            returnId, saleId,
            totalKopecks: Number(existingReturn[0].total_kopecks),
            status: String(existingReturn[0].status),
            replayed: true
          };
          return;
        }

        const [sales] = await tx`SELECT sale_id, status, subtotal_kopecks,
          total_kopecks, currency
          FROM app_sales WHERE org_id = ${orgId} AND store_id = ${storeId}
            AND sale_id = ${saleId};`;
        const sale = sales?.[0];
        if (!sale) throw new CleanSalesError("Sale was not found in this store.", 404, "sale_not_found");
        if (!["paid", "partially_returned"].includes(String(sale.status))) {
          throw new CleanSalesError("This sale has no remaining items to return.", 409, "sale_not_returnable");
        }

        const [activeReturns] = await tx`SELECT return_id, total_kopecks,
          payment_breakdown_json
          FROM app_returns WHERE org_id = ${orgId} AND store_id = ${storeId}
            AND sale_id = ${saleId} AND status = "returned";`;
        const activeReturnItems = [];
        const priorRefundByMethod = new Map();
        let priorReturnedTotal = 0;
        for (const activeReturn of activeReturns || []) {
          priorReturnedTotal += Number(activeReturn.total_kopecks || 0);
          let previousPayments;
          try {
            previousPayments = JSON.parse(String(activeReturn.payment_breakdown_json || "[]"));
          } catch {
            throw new CleanSalesError("Existing return payment details are invalid.", 409, "return_payment_details_invalid");
          }
          if (!Array.isArray(previousPayments)) {
            throw new CleanSalesError("Existing return payment details are invalid.", 409, "return_payment_details_invalid");
          }
          for (const payment of previousPayments) {
            const method = String(payment?.paymentMethod || "");
            const amount = Number(payment?.amountKopecks);
            if (!method || !Number.isSafeInteger(amount) || amount < 0) {
              throw new CleanSalesError("Existing return payment details are invalid.", 409, "return_payment_details_invalid");
            }
            priorRefundByMethod.set(method, (priorRefundByMethod.get(method) || 0) + amount);
          }
          const [items] = await tx`SELECT product_id, quantity
            FROM app_return_items WHERE org_id = ${orgId} AND store_id = ${storeId}
              AND return_id = ${String(activeReturn.return_id)};`;
          activeReturnItems.push(...(items || []));
        }

        const [saleItems] = await tx`SELECT line_id, product_id,
          product_name_snapshot, quantity, unit_price_kopecks, line_total_kopecks
          FROM app_sale_items WHERE org_id = ${orgId} AND store_id = ${storeId}
            AND sale_id = ${saleId} ORDER BY product_id;`;
        const [salePayments] = await tx`SELECT payment_method, amount_kopecks
          FROM app_sale_payments WHERE org_id = ${orgId} AND store_id = ${storeId}
            AND sale_id = ${saleId};`;
        const lines = saleItems || [];
        const originalPayments = (salePayments || []).map((row) => ({
          paymentMethod: String(row.payment_method),
          amountKopecks: Number(row.amount_kopecks)
        }));
        if (!lines.length || !originalPayments.length) {
          throw new CleanSalesError("Sale items or payment details are missing; the return cannot be reconciled.", 409, "sale_details_missing");
        }

        const subtotalKopecks = lines.reduce((sum, line) => sum + Number(line.line_total_kopecks), 0);
        const totalKopecks = Number(sale.total_kopecks);
        const originalPaymentTotal = originalPayments.reduce((sum, row) => sum + row.amountKopecks, 0);
        if (!Number.isSafeInteger(totalKopecks) || totalKopecks <= 0 ||
            !Number.isSafeInteger(originalPaymentTotal) || originalPaymentTotal !== totalKopecks ||
            subtotalKopecks !== Number(sale.subtotal_kopecks)) {
          throw new CleanSalesError("Sale totals do not reconcile; the return was not applied.", 409, "sale_totals_mismatch");
        }

        const soldByProduct = new Map();
        const returnedBeforeByProduct = new Map();
        for (const line of lines) {
          const productId = normalizeId(line.product_id, "Product");
          const quantity = Number(line.quantity);
          if (!Number.isSafeInteger(quantity) || quantity <= 0) {
            throw new CleanSalesError("Sale contains an invalid item quantity.", 409, "sale_items_invalid");
          }
          soldByProduct.set(productId, quantity);
          returnedBeforeByProduct.set(productId, 0);
        }
        for (const item of activeReturnItems) {
          const productId = String(item.product_id);
          const quantity = Number(item.quantity);
          if (!soldByProduct.has(productId) || !Number.isSafeInteger(quantity) || quantity <= 0) {
            throw new CleanSalesError("Existing return item details are invalid.", 409, "return_items_invalid");
          }
          returnedBeforeByProduct.set(productId, returnedBeforeByProduct.get(productId) + quantity);
        }
        for (const [productId, soldQuantity] of soldByProduct) {
          if (returnedBeforeByProduct.get(productId) > soldQuantity) {
            throw new CleanSalesError("Previously returned quantities exceed the original sale.", 409, "return_quantity_mismatch");
          }
        }

        const requestedByProduct = new Map((requestedItems || []).map((item) => [item.productId, item.quantity]));
        if (requestedItems) {
          for (const productId of requestedByProduct.keys()) {
            if (!soldByProduct.has(productId)) {
              throw new CleanSalesError("A returned product is not part of this sale.", 404, "return_product_not_found");
            }
          }
        }

        const receiptDiscount = Number(sale.subtotal_kopecks) - totalKopecks;
        let discountRemaining = receiptDiscount;
        let cumulativeReturnedTotal = priorReturnedTotal;
        const returnLines = [];
        const stockAfter = [];
        let returnedAll = true;

        for (let index = 0; index < lines.length; index += 1) {
          const line = lines[index];
          const productId = String(line.product_id);
          const soldQuantity = soldByProduct.get(productId);
          const returnedBefore = returnedBeforeByProduct.get(productId);
          const remaining = soldQuantity - returnedBefore;
          const quantity = requestedItems
            ? (requestedByProduct.get(productId) || 0)
            : remaining;
          if (quantity > remaining) {
            throw new CleanSalesError(
              "Return quantity for \"" + String(line.product_name_snapshot) +
                "\" exceeds the remaining sale quantity (" + remaining + ").",
              409,
              "return_quantity_exceeded"
            );
          }

          const grossLineTotal = Number(line.line_total_kopecks);
          const discountShare = index === lines.length - 1
            ? discountRemaining
            : Number((BigInt(receiptDiscount) * BigInt(grossLineTotal)) /
              BigInt(subtotalKopecks));
          discountRemaining -= discountShare;
          const netLineTotal = grossLineTotal - discountShare;
          const unitBase = Math.floor(netLineTotal / soldQuantity);
          const unitRemainder = netLineTotal % soldQuantity;
          const premiumUnitsBefore = Math.min(returnedBefore, unitRemainder);
          const premiumUnitsAfter = Math.min(returnedBefore + quantity, unitRemainder);
          const lineReturnTotal = unitBase * quantity + (premiumUnitsAfter - premiumUnitsBefore);
          if (!Number.isSafeInteger(lineReturnTotal) || lineReturnTotal < 0) {
            throw new CleanSalesError("Return line amount is invalid.", 409, "return_amount_invalid");
          }

          if (quantity > 0) {
            returnLines.push({
              productId,
              productName: String(line.product_name_snapshot),
              quantity,
              unitPriceKopecks: Number(line.unit_price_kopecks),
              lineTotalKopecks: lineReturnTotal
            });
            const [balances] = await tx`SELECT quantity FROM app_stock_balances
              WHERE org_id = ${orgId} AND store_id = ${storeId}
                AND product_id = ${productId};`;
            const before = Number(balances?.[0]?.quantity || 0);
            const after = before + quantity;
            if (!Number.isSafeInteger(after) || after > MAX_QUANTITY) {
              throw new CleanSalesError("Returned stock exceeds the allowed quantity.", 409, "stock_limit");
            }
            stockAfter.push({ productId, quantity, before, after, movementId: randomUUID() });
          }

          cumulativeReturnedTotal += lineReturnTotal;
          if (returnedBefore + quantity < soldQuantity) returnedAll = false;
        }

        if (!returnLines.length) {
          throw new CleanSalesError("Select at least one quantity to return.", 400, "empty_return");
        }
        if (!Number.isSafeInteger(cumulativeReturnedTotal) || cumulativeReturnedTotal > totalKopecks) {
          throw new CleanSalesError("Cumulative return exceeds the original receipt total.", 409, "return_amount_exceeded");
        }

        const groupedOriginalPayments = new Map();
        for (const payment of originalPayments) {
          if (!payment.paymentMethod || !Number.isSafeInteger(payment.amountKopecks) || payment.amountKopecks <= 0) {
            throw new CleanSalesError("Original sale payment details are invalid.", 409, "sale_payment_details_invalid");
          }
          groupedOriginalPayments.set(
            payment.paymentMethod,
            (groupedOriginalPayments.get(payment.paymentMethod) || 0) + payment.amountKopecks
          );
        }
        const methodEntries = [...groupedOriginalPayments.entries()].sort(([a], [b]) => a.localeCompare(b));
        let paymentTargetRemaining = cumulativeReturnedTotal;
        const currentPaymentBreakdown = [];
        const priorPaymentTotal = [...priorRefundByMethod.values()].reduce((sum, amount) => sum + amount, 0);
        if (priorPaymentTotal !== priorReturnedTotal) {
          throw new CleanSalesError("Previously returned payment totals do not reconcile.", 409, "return_payment_totals_mismatch");
        }
        for (let index = 0; index < methodEntries.length; index += 1) {
          const [method, originalAmount] = methodEntries[index];
          const targetCumulative = index === methodEntries.length - 1
            ? paymentTargetRemaining
            : Number((BigInt(originalAmount) * BigInt(cumulativeReturnedTotal)) /
              BigInt(totalKopecks));
          paymentTargetRemaining -= targetCumulative;
          const previousAmount = priorRefundByMethod.get(method) || 0;
          const amount = targetCumulative - previousAmount;
          if (!Number.isSafeInteger(amount) || amount < 0) {
            throw new CleanSalesError("Return payment allocation is invalid.", 409, "return_payment_allocation_invalid");
          }
          if (amount > 0) currentPaymentBreakdown.push({ paymentMethod: method, amountKopecks: amount });
        }
        const currentPaymentTotal = currentPaymentBreakdown.reduce((sum, payment) => sum + payment.amountKopecks, 0);
        const currentReturnTotal = returnLines.reduce((sum, line) => sum + line.lineTotalKopecks, 0);
        if (currentPaymentTotal !== currentReturnTotal) {
          throw new CleanSalesError("Return payment allocation does not match returned item totals.", 409, "return_payment_totals_mismatch");
        }

        const returnStatus = returnedAll ? "returned" : "partially_returned";
        const paymentBreakdownJson = JSON.stringify(currentPaymentBreakdown);
        await tx`INSERT INTO app_returns
          (org_id, store_id, return_id, sale_id, status, total_kopecks,
           currency, reason, actor_user_id, request_hash, payment_breakdown_json,
           created_at, updated_at)
          VALUES (${orgId}, ${storeId}, ${returnId}, ${saleId}, "returned",
            ${currentReturnTotal}, ${String(sale.currency)}, ${reason}, ${principal.sub},
            ${requestHash}, ${paymentBreakdownJson},
            CurrentUtcTimestamp(), CurrentUtcTimestamp());`;

        for (const line of returnLines) {
          await tx`INSERT INTO app_return_items
            (org_id, store_id, return_id, line_id, product_id,
             product_name_snapshot, quantity, unit_price_kopecks, line_total_kopecks)
            VALUES (${orgId}, ${storeId}, ${returnId}, ${randomUUID()},
              ${line.productId}, ${line.productName}, ${line.quantity},
              ${line.unitPriceKopecks}, ${line.lineTotalKopecks});`;
        }

        for (const row of stockAfter) {
          await tx`UPSERT INTO app_stock_balances
            (org_id, store_id, product_id, quantity, updated_at)
            VALUES (${orgId}, ${storeId}, ${row.productId}, ${row.after},
              CurrentUtcTimestamp());`;
          await tx`INSERT INTO app_stock_movements
            (org_id, store_id, movement_id, product_id, related_store_id,
             movement_type, quantity_delta, quantity_after, reason,
             actor_user_id, created_at)
            VALUES (${orgId}, ${storeId}, ${row.movementId}, ${row.productId},
              "", "return", ${row.quantity}, ${row.after},
              ${"Возврат продажи " + saleId}, ${principal.sub},
              CurrentUtcTimestamp());`;
        }

        const cashMethods = new Set(["cash", "cash_check", "cash_no_check"]);
        for (const payment of currentPaymentBreakdown.filter((row) => cashMethods.has(row.paymentMethod))) {
          await tx`INSERT INTO app_cash_entries
            (org_id, store_id, entry_id, entry_type, amount_kopecks,
             currency, note, actor_user_id, created_at)
            VALUES (${orgId}, ${storeId}, ${randomUUID()}, "sale_return",
              ${-payment.amountKopecks}, ${String(sale.currency)},
              ${"Возврат продажи " + saleId + " · " + payment.paymentMethod},
              ${principal.sub}, CurrentUtcTimestamp());`;
        }

        await tx`UPDATE app_sales SET status = ${returnStatus},
          updated_at = CurrentUtcTimestamp()
          WHERE org_id = ${orgId} AND store_id = ${storeId} AND sale_id = ${saleId};`;
        await tx`UPSERT INTO app_audit_events
          (org_id, event_id, actor_user_id, entity_type, entity_id,
           action, details_json, created_at)
          VALUES (${orgId}, ${randomUUID()}, ${principal.sub}, "sale_return",
            ${returnId}, "created",
            ${JSON.stringify({ saleId, storeId, totalKopecks: currentReturnTotal, itemCount: returnLines.length })},
            CurrentUtcTimestamp());`;
        result = {
          returnId, saleId,
          totalKopecks: currentReturnTotal,
          status: returnStatus,
          items: returnLines.map((line) => ({ productId: line.productId, quantity: line.quantity })),
          replayed: false
        };
      });
      return result;
    } catch (error) {
      if (error instanceof CleanSalesError) throw error;
      const [replayed] = await sql`SELECT sale_id, status, total_kopecks,
        request_hash FROM app_returns WHERE org_id = ${orgId}
          AND store_id = ${storeId} AND return_id = ${returnId};`;
      if (replayed?.[0] &&
          String(replayed[0].sale_id) === saleId &&
          String(replayed[0].request_hash) === requestHash) {
        return {
          returnId, saleId,
          totalKopecks: Number(replayed[0].total_kopecks),
          status: String(replayed[0].status),
          replayed: true
        };
      }
      throw error;
    }
  }

  async function cancelReturn(principal, input) {
    requireMember(principal);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new CleanSalesError("Return cancellation body must be an object.");
    }
    const returnId = String(input.returnId || "");
    if (!UUID_RE.test(returnId)) throw new CleanSalesError("A UUID returnId is required.");
    const orgId = normalizeId(principal.org, "Organization");
    const { storeId } = await getStore(sql, principal, input.storeId);
    let result;

    await sql.begin({ idempotent: true }, async (tx) => {
      const [rows] = await tx`SELECT return_id, sale_id, status, total_kopecks,
        currency, payment_breakdown_json
        FROM app_returns WHERE org_id = ${orgId} AND store_id = ${storeId}
          AND return_id = ${returnId};`;
      const returned = rows?.[0];
      if (!returned) throw new CleanSalesError("Return was not found in this store.", 404, "return_not_found");
      const saleId = String(returned.sale_id);
      if (String(returned.status) === "cancelled") {
        result = {
          returnId, saleId,
          totalKopecks: Number(returned.total_kopecks),
          status: "cancelled",
          replayed: true
        };
        return;
      }
      if (String(returned.status) !== "returned") {
        throw new CleanSalesError("This return cannot be cancelled.", 409, "return_not_active");
      }
      const [latestActiveReturns] = await tx`SELECT return_id
        FROM app_returns WHERE org_id = ${orgId} AND store_id = ${storeId}
          AND sale_id = ${saleId} AND status = "returned"
        ORDER BY created_at DESC, return_id DESC LIMIT 1;`;
      if (!latestActiveReturns?.[0] ||
          String(latestActiveReturns[0].return_id) !== returnId) {
        throw new CleanSalesError(
          "Cancel partial returns in reverse order, starting with the most recent return.",
          409,
          "return_cancellation_order"
        );
      }

      const [returnItems] = await tx`SELECT product_id, product_name_snapshot,
        quantity, unit_price_kopecks, line_total_kopecks
        FROM app_return_items WHERE org_id = ${orgId} AND store_id = ${storeId}
          AND return_id = ${returnId};`;
      if (!returnItems?.length) {
        throw new CleanSalesError("Return item details are missing.", 409, "return_items_missing");
      }

      const stockBefore = [];
      for (const item of returnItems) {
        const productId = normalizeId(item.product_id, "Product");
        const quantity = Number(item.quantity);
        if (!Number.isSafeInteger(quantity) || quantity <= 0) {
          throw new CleanSalesError("Return contains an invalid item quantity.", 409, "return_items_invalid");
        }
        const [balances] = await tx`SELECT quantity FROM app_stock_balances
          WHERE org_id = ${orgId} AND store_id = ${storeId}
            AND product_id = ${productId};`;
        const before = Number(balances?.[0]?.quantity || 0);
        const after = before - quantity;
        if (after < 0) {
          throw new CleanSalesError(
            `Cannot cancel this return because stock for "${String(item.product_name_snapshot)}" has already been sold or transferred.`,
            409,
            "return_stock_unavailable"
          );
        }
        stockBefore.push({ item, productId, quantity, before, after, movementId: randomUUID() });
      }

      let payments;
      try {
        payments = JSON.parse(String(returned.payment_breakdown_json || "[]"));
      } catch {
        throw new CleanSalesError("Return payment details are invalid.", 409, "return_payment_details_invalid");
      }
      if (!Array.isArray(payments)) {
        throw new CleanSalesError("Return payment details are invalid.", 409, "return_payment_details_invalid");
      }

      for (const row of stockBefore) {
        await tx`UPSERT INTO app_stock_balances
          (org_id, store_id, product_id, quantity, updated_at)
          VALUES (${orgId}, ${storeId}, ${row.productId}, ${row.after},
            CurrentUtcTimestamp());`;
        await tx`INSERT INTO app_stock_movements
          (org_id, store_id, movement_id, product_id, related_store_id,
           movement_type, quantity_delta, quantity_after, reason,
           actor_user_id, created_at)
          VALUES (${orgId}, ${storeId}, ${row.movementId}, ${row.productId},
            "", "sale_return_cancel", ${-row.quantity}, ${row.after},
            ${`Отмена возврата ${returnId}`}, ${principal.sub},
            CurrentUtcTimestamp());`;
      }

      const cashMethods = new Set(["cash", "cash_check", "cash_no_check"]);
      for (const payment of payments) {
        const method = String(payment?.paymentMethod || "");
        const amount = Number(payment?.amountKopecks);
        if (!cashMethods.has(method) || !Number.isSafeInteger(amount) || amount <= 0) continue;
        await tx`INSERT INTO app_cash_entries
          (org_id, store_id, entry_id, entry_type, amount_kopecks,
           currency, note, actor_user_id, created_at)
          VALUES (${orgId}, ${storeId}, ${randomUUID()}, "sale_return_cancel",
            ${amount}, ${String(returned.currency || "RUB")},
            ${`Отмена возврата ${returnId} · ${method}`},
            ${principal.sub}, CurrentUtcTimestamp());`;
      }

      await tx`UPDATE app_returns SET status = "cancelled",
        updated_at = CurrentUtcTimestamp()
        WHERE org_id = ${orgId} AND store_id = ${storeId}
          AND return_id = ${returnId};`;
      const [remainingActiveReturns] = await tx`SELECT return_id
        FROM app_returns WHERE org_id = ${orgId} AND store_id = ${storeId}
          AND sale_id = ${saleId} AND status = "returned";`;
      const nextSaleStatus = remainingActiveReturns?.length ? "partially_returned" : "paid";
      await tx`UPDATE app_sales SET status = ${nextSaleStatus},
        updated_at = CurrentUtcTimestamp()
        WHERE org_id = ${orgId} AND store_id = ${storeId}
          AND sale_id = ${saleId};`;
      await tx`UPSERT INTO app_audit_events
        (org_id, event_id, actor_user_id, entity_type, entity_id,
         action, details_json, created_at)
        VALUES (${orgId}, ${randomUUID()}, ${principal.sub}, "sale_return",
          ${returnId}, "cancelled",
          ${JSON.stringify({ saleId, storeId, totalKopecks: Number(returned.total_kopecks) })},
          CurrentUtcTimestamp());`;
      result = {
        returnId, saleId,
        totalKopecks: Number(returned.total_kopecks),
        status: "cancelled",
        replayed: false
      };
    });
    return result;
  }

  async function listSales(principal, { storeId, limit = 100 } = {}) {
    requireMember(principal);
    const orgId = normalizeId(principal.org, "Organization");
    const { storeId: resolvedStore } = await getStore(sql, principal, storeId || principal.store);
    const boundedLimit = Math.max(1, Math.min(100, Number(limit) || 100));
    const [rows] = await sql`SELECT sale_id, status, subtotal_kopecks,
      discount_kopecks, total_kopecks, currency, created_at
      FROM app_sales WHERE org_id = ${orgId} AND store_id = ${resolvedStore}
      ORDER BY created_at DESC
      LIMIT ${boundedLimit};`;
    return Promise.all((rows || []).map(async (row) => {
      const saleId = String(row.sale_id);
      const [activeReturns] = await sql`SELECT return_id FROM app_returns
        WHERE org_id = ${orgId} AND store_id = ${resolvedStore}
          AND sale_id = ${saleId} AND status = "returned"
        ORDER BY created_at DESC, return_id DESC;`;
      const returnedByProduct = new Map();
      for (const activeReturn of activeReturns || []) {
        const [returnItems] = await sql`SELECT product_id, quantity
          FROM app_return_items WHERE org_id = ${orgId}
            AND store_id = ${resolvedStore}
            AND return_id = ${String(activeReturn.return_id)};`;
        for (const item of returnItems || []) {
          const productId = String(item.product_id);
          returnedByProduct.set(
            productId,
            (returnedByProduct.get(productId) || 0) + Number(item.quantity)
          );
        }
      }
      const [saleItems] = await sql`SELECT product_id, product_name_snapshot, quantity
        FROM app_sale_items WHERE org_id = ${orgId} AND store_id = ${resolvedStore}
          AND sale_id = ${saleId} ORDER BY product_id;`;
      const items = (saleItems || []).map((item) => {
        const productId = String(item.product_id);
        const quantity = Number(item.quantity);
        const returnedQuantity = returnedByProduct.get(productId) || 0;
        return {
          productId,
          productName: String(item.product_name_snapshot),
          quantity,
          returnedQuantity,
          remainingQuantity: Math.max(0, quantity - returnedQuantity)
        };
      });
      return {
        id: saleId,
        status: String(row.status),
        returnId: activeReturns?.[0] ? String(activeReturns[0].return_id) : "",
        items,
        subtotalKopecks: Number(row.subtotal_kopecks),
        discountKopecks: Number(row.discount_kopecks),
        totalKopecks: Number(row.total_kopecks),
        currency: String(row.currency),
        createdAt: row.created_at
      };
    }));
  }

  return Object.freeze({ createSale, createReturn, cancelReturn, listSales });
}
