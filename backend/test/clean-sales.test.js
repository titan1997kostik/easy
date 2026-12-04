import test from "node:test";
import assert from "node:assert/strict";
import { createCleanSalesService, CleanSalesError } from "../src/clean/sales.js";

const SALE_ID = "123e4567-e89b-42d3-a456-426614174000";

function copyState(state) {
  return {
    organizations: new Map([...state.organizations].map(([key, row]) => [key, { ...row }])),
    stores: new Map([...state.stores].map(([key, row]) => [key, { ...row }])),
    products: new Map([...state.products].map(([key, row]) => [key, { ...row }])),
    balances: new Map([...state.balances].map(([key, row]) => [key, { ...row }])),
    sales: new Map([...state.sales].map(([key, row]) => [key, { ...row }])),
    saleItems: new Map([...state.saleItems].map(([key, row]) => [key, { ...row }])),
    payments: new Map([...state.payments].map(([key, row]) => [key, { ...row }])),
    movements: new Map([...state.movements].map(([key, row]) => [key, { ...row }])),
    cash: new Map([...state.cash].map(([key, row]) => [key, { ...row }])),
    returns: new Map([...state.returns].map(([key, row]) => [key, { ...row }])),
    returnItems: new Map([...state.returnItems].map(([key, row]) => [key, { ...row }])),
    audits: state.audits.map((row) => ({ ...row }))
  };
}

function makeDb() {
  let state = {
    organizations: new Map([["org-a", {
      org_id: "org-a", currency: "RUB", is_active: true
    }]]),
    stores: new Map([["org-a|store-a", {
      org_id: "org-a", store_id: "store-a", is_active: true
    }]]),
    products: new Map([["product-a", {
      org_id: "org-a", product_id: "product-a", name: "Чай",
      price_kopecks: 12500, is_active: true
    }]]),
    balances: new Map([["org-a|store-a|product-a", {
      org_id: "org-a", store_id: "store-a",
      product_id: "product-a", quantity: 5
    }]]),
    sales: new Map(),
    saleItems: new Map(),
    payments: new Map(),
    movements: new Map(),
    cash: new Map(),
    returns: new Map(),
    returnItems: new Map(),
    audits: []
  };

  function bind(getState, onCommit = null) {
    const sql = async (strings, ...values) => {
      const current = getState();
      const query = strings.join(" ").replace(/\s+/gu, " ").trim();

      if (query.includes("FROM app_organizations")) {
        const row = current.organizations.get(String(values[0]));
        return [row ? [{ ...row }] : []];
      }
      if (query.includes("FROM app_stores")) {
        const row = current.stores.get(`${values[0]}|${values[1]}`);
        return [row ? [{ ...row }] : []];
      }
      if (query.includes("FROM app_products")) {
        const row = current.products.get(String(values[1]));
        return [row && row.org_id === String(values[0]) ? [{ ...row }] : []];
      }
      if (query.includes("FROM app_returns")) {
        if (query.includes("AND return_id =")) {
          const row = current.returns.get(`${values[0]}|${values[1]}|${values[2]}`);
          return [row ? [{ ...row }] : []];
        }
        let rows = [...current.returns.values()].filter((row) =>
          row.org_id === String(values[0]) &&
          row.store_id === String(values[1]) &&
          row.sale_id === String(values[2]) &&
          (!query.includes('status = "returned"') || row.status === "returned")
        );
        if (query.includes("ORDER BY created_at DESC")) {
          rows = rows.reverse();
          if (query.includes("LIMIT 1")) rows = rows.slice(0, 1);
        }
        return [rows.map((row) => ({ ...row }))];
      }
      if (query.includes("FROM app_return_items")) {
        const rows = [...current.returnItems.values()].filter((row) =>
          row.org_id === String(values[0]) &&
          row.store_id === String(values[1]) &&
          row.return_id === String(values[2])
        );
        return [rows.map((row) => ({ ...row }))];
      }
      if (query.includes("FROM app_sale_items")) {
        const rows = [...current.saleItems.values()].filter((row) =>
          row.org_id === String(values[0]) &&
          row.store_id === String(values[1]) &&
          row.sale_id === String(values[2])
        );
        return [rows.map((row) => ({ ...row }))];
      }
      if (query.includes("FROM app_sale_payments")) {
        const rows = [...current.payments.values()].filter((row) =>
          row.org_id === String(values[0]) &&
          row.store_id === String(values[1]) &&
          row.sale_id === String(values[2])
        );
        return [rows.map((row) => ({ ...row }))];
      }
      if (query.includes("FROM app_sales") && query.includes("AND sale_id =")) {
        const row = current.sales.get(`${values[0]}|${values[1]}|${values[2]}`);
        return [row ? [{ ...row }] : []];
      }
      if (query.includes("FROM app_sales")) {
        const rows = [...current.sales.values()]
          .filter((row) => row.org_id === String(values[0]) && row.store_id === String(values[1]));
        return [rows.map((row) => ({ ...row }))];
      }
      if (query.includes("FROM app_stock_balances")) {
        const row = current.balances.get(`${values[0]}|${values[1]}|${values[2]}`);
        return [row ? [{ quantity: row.quantity }] : []];
      }
      if (query.startsWith("INSERT INTO app_sales")) {
        const [orgId, storeId, saleId, cashierUserId, subtotal, discount,
          total, currency, requestHash] = values;
        const key = `${orgId}|${storeId}|${saleId}`;
        if (current.sales.has(key)) throw new Error("duplicate sale primary key");
        current.sales.set(key, {
          org_id: orgId, store_id: storeId, sale_id: saleId,
          cashier_user_id: cashierUserId, status: "paid",
          subtotal_kopecks: subtotal, discount_kopecks: discount,
          total_kopecks: total, currency, request_hash: requestHash
        });
        return [[]];
      }
      if (query.startsWith("INSERT INTO app_returns")) {
        const [orgId, storeId, returnId, saleId, total, currency,
          reason, actor, requestHash, paymentBreakdown] = values;
        current.returns.set(`${orgId}|${storeId}|${returnId}`, {
          org_id: orgId, store_id: storeId, return_id: returnId,
          sale_id: saleId, status: "returned", total_kopecks: total,
          currency, reason, actor_user_id: actor,
          request_hash: requestHash, payment_breakdown_json: paymentBreakdown
        });
        return [[]];
      }
      if (query.startsWith("INSERT INTO app_return_items")) {
        const [orgId, storeId, returnId, lineId, productId, productName,
          quantity, unitPrice, lineTotal] = values;
        current.returnItems.set(`${orgId}|${storeId}|${returnId}|${lineId}`, {
          org_id: orgId, store_id: storeId, return_id: returnId,
          line_id: lineId, product_id: productId,
          product_name_snapshot: productName, quantity,
          unit_price_kopecks: unitPrice, line_total_kopecks: lineTotal
        });
        return [[]];
      }
      if (query.startsWith("INSERT INTO app_sale_items")) {
        const [orgId, storeId, saleId, lineId, productId,
          productName, quantity, unitPrice, lineTotal] = values;
        current.saleItems.set(`${orgId}|${storeId}|${saleId}|${lineId}`, {
          org_id: orgId, store_id: storeId, sale_id: saleId,
          line_id: lineId, product_id: productId,
          product_name_snapshot: productName, quantity,
          unit_price_kopecks: unitPrice, line_total_kopecks: lineTotal
        });
        return [[]];
      }
      if (query.startsWith("INSERT INTO app_sale_payments")) {
        const [orgId, storeId, paymentId, saleId, method, amount, actor] = values;
        current.payments.set(`${orgId}|${storeId}|${paymentId}`, {
          org_id: orgId, store_id: storeId, payment_id: paymentId,
          sale_id: saleId, payment_method: method,
          amount_kopecks: amount, actor_user_id: actor
        });
        return [[]];
      }
      if (query.startsWith("UPSERT INTO app_stock_balances")) {
        const [orgId, storeId, productId, quantity] = values;
        current.balances.set(`${orgId}|${storeId}|${productId}`, {
          org_id: orgId, store_id: storeId, product_id: productId, quantity
        });
        return [[]];
      }
      if (query.startsWith("INSERT INTO app_stock_movements")) {
        const [orgId, storeId, movementId, productId, delta, after, reason, actor] = values;
        const movementType = query.includes('"sale_return_cancel"') ? "sale_return_cancel" :
          (query.includes('"return"') ? "return" : "sale");
        current.movements.set(`${orgId}|${storeId}|${movementId}`, {
          org_id: orgId, store_id: storeId, movement_id: movementId,
          product_id: productId, movement_type: movementType,
          quantity_delta: delta, quantity_after: after,
          reason, actor_user_id: actor
        });
        return [[]];
      }
      if (query.startsWith("INSERT INTO app_cash_entries")) {
        const [orgId, storeId, entryId, amount, currency, note, actor] = values;
        const entryType = query.includes('"sale_return_cancel"') ? "sale_return_cancel" :
          (query.includes('"sale_return"') ? "sale_return" : "sale_payment");
        current.cash.set(`${orgId}|${storeId}|${entryId}`, {
          org_id: orgId, store_id: storeId, entry_id: entryId,
          entry_type: entryType, amount_kopecks: amount,
          currency, note, actor_user_id: actor
        });
        return [[]];
      }
      if (query.startsWith("UPDATE app_sales")) {
        const [status, orgId, storeId, saleId] = values;
        const row = current.sales.get(`${orgId}|${storeId}|${saleId}`);
        if (row) row.status = String(status);
        return [[]];
      }
      if (query.startsWith("UPDATE app_returns")) {
        const [orgId, storeId, returnId] = values;
        const row = current.returns.get(`${orgId}|${storeId}|${returnId}`);
        if (row) row.status = "cancelled";
        return [[]];
      }
      if (query.startsWith("UPSERT INTO app_audit_events")) {
        current.audits.push({
          org_id: values[0], event_id: values[1], actor_user_id: values[2],
          entity_id: values[3], details_json: values[4]
        });
        return [[]];
      }
      throw new Error("Unexpected fake YDB statement: " + query);
    };

    sql.begin = async (_options, callback) => {
      const draft = copyState(getState());
      const result = await callback(bind(() => draft));
      onCommit?.(draft);
      return result;
    };
    return sql;
  }

  return {
    get state() { return state; },
    sql: bind(() => state, (draft) => { state = draft; })
  };
}

const admin = {
  sub: "admin-1", role: "admin", org: "org-a",
  store: "all", isSuperAdmin: true
};

const saleInput = {
  saleId: SALE_ID,
  storeId: "store-a",
  items: [{ productId: "product-a", quantity: 1 }],
  discountKopecks: 500,
  payments: [{ paymentMethod: "cash", amountKopecks: 12000 }]
};

test("creates a paid sale, deducts stock and records cash/payment atomically", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  const result = await service.createSale(admin, saleInput);

  assert.equal(result.totalKopecks, 12000);
  assert.equal(result.subtotalKopecks, 12500);
  assert.equal(result.replayed, false);
  assert.equal(db.state.sales.size, 1);
  assert.equal(db.state.saleItems.size, 1);
  assert.equal(db.state.payments.size, 1);
  assert.equal(db.state.movements.size, 1);
  assert.equal(db.state.cash.size, 1);
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 4);
  assert.equal(db.state.audits.length, 1);
});

test("creates a multi-line sale with a discount and updates every product balance", async () => {
  const db = makeDb();
  db.state.products.set("product-b", {
    org_id: "org-a", product_id: "product-b", name: "Кофе",
    price_kopecks: 5000, is_active: true
  });
  db.state.balances.set("org-a|store-a|product-b", {
    org_id: "org-a", store_id: "store-a",
    product_id: "product-b", quantity: 4
  });

  const service = createCleanSalesService(db.sql);
  const result = await service.createSale(admin, {
    saleId: "223e4567-e89b-42d3-a456-426614174000",
    storeId: "store-a",
    items: [
      { productId: "product-a", quantity: 2 },
      { productId: "product-b", quantity: 1 }
    ],
    discountKopecks: 1000,
    payments: [{ paymentMethod: "card", amountKopecks: 29000 }]
  });

  assert.equal(result.subtotalKopecks, 30000);
  assert.equal(result.discountKopecks, 1000);
  assert.equal(result.totalKopecks, 29000);
  assert.equal(db.state.saleItems.size, 2);
  assert.equal(db.state.movements.size, 2);
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 3);
  assert.equal(db.state.balances.get("org-a|store-a|product-b").quantity, 3);
  assert.equal(db.state.payments.size, 1);
  assert.equal(db.state.cash.size, 0);
});

test("split payments preserve the chosen methods and record only cash portions in the till", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  const result = await service.createSale(admin, {
    ...saleInput,
    saleId: "323e4567-e89b-42d3-a456-426614174000",
    payments: [
      { paymentMethod: "cash_no_check", amountKopecks: 7000 },
      { paymentMethod: "sbp", amountKopecks: 5000 }
    ]
  });

  assert.equal(result.totalKopecks, 12000);
  assert.equal(db.state.payments.size, 2);
  assert.deepEqual(
    [...db.state.payments.values()].map((row) => row.payment_method).sort(),
    ["cash_no_check", "sbp"]
  );
  assert.equal(db.state.cash.size, 1);
  assert.equal([...db.state.cash.values()][0].amount_kopecks, 7000);
  assert.match([...db.state.cash.values()][0].note, /cash_no_check/u);
});

test("cash with receipt is also added to the cash ledger", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  await service.createSale(admin, {
    ...saleInput,
    saleId: "423e4567-e89b-42d3-a456-426614174000",
    payments: [
      { paymentMethod: "cash_check", amountKopecks: 8000 },
      { paymentMethod: "card", amountKopecks: 4000 }
    ]
  });

  assert.equal(db.state.payments.size, 2);
  assert.equal(db.state.cash.size, 1);
  assert.equal([...db.state.cash.values()][0].amount_kopecks, 8000);
  assert.match([...db.state.cash.values()][0].note, /cash_check/u);
});

test("full sale return restores stock and reverses cash in one transaction", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  await service.createSale(admin, saleInput);

  const result = await service.createReturn(admin, {
    returnId: "523e4567-e89b-42d3-a456-426614174000",
    saleId: SALE_ID,
    storeId: "store-a",
    reason: "Покупатель вернул товар"
  });

  assert.equal(result.status, "returned");
  assert.equal(result.totalKopecks, 12000);
  assert.equal(db.state.returns.size, 1);
  assert.equal(db.state.returnItems.size, 1);
  assert.equal([...db.state.returnItems.values()][0].line_total_kopecks, 12000);
  assert.equal(db.state.sales.get("org-a|store-a|" + SALE_ID).status, "returned");
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 5);
  assert.equal(db.state.movements.size, 2);
  assert.equal(db.state.cash.size, 2);
  assert.equal([...db.state.cash.values()].reduce((sum, row) => sum + row.amount_kopecks, 0), 0);
  assert.equal(db.state.audits.length, 2);
});

test("multi-line discounted return items reconcile exactly to the receipt total", async () => {
  const db = makeDb();
  db.state.products.set("product-b", {
    org_id: "org-a", product_id: "product-b", name: "Кофе",
    price_kopecks: 5000, is_active: true
  });
  db.state.balances.set("org-a|store-a|product-b", {
    org_id: "org-a", store_id: "store-a",
    product_id: "product-b", quantity: 4
  });
  const service = createCleanSalesService(db.sql);
  const saleId = "923e4567-e89b-42d3-a456-426614174000";
  await service.createSale(admin, {
    saleId,
    storeId: "store-a",
    items: [
      { productId: "product-a", quantity: 2 },
      { productId: "product-b", quantity: 1 }
    ],
    discountKopecks: 1000,
    payments: [{ paymentMethod: "card", amountKopecks: 29000 }]
  });

  const result = await service.createReturn(admin, {
    returnId: "a23e4567-e89b-42d3-a456-426614174000",
    saleId,
    storeId: "store-a"
  });
  const returnLineTotal = [...db.state.returnItems.values()]
    .reduce((sum, row) => sum + row.line_total_kopecks, 0);

  assert.equal(result.totalKopecks, 29000);
  assert.equal(returnLineTotal, 29000);
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 5);
  assert.equal(db.state.balances.get("org-a|store-a|product-b").quantity, 4);
  assert.equal(db.state.cash.size, 0);
});

test("supports sequential partial returns and proportionally reverses split payments", async () => {
  const db = makeDb();
  db.state.products.set("product-b", {
    org_id: "org-a", product_id: "product-b", name: "Кофе",
    price_kopecks: 5000, is_active: true
  });
  db.state.balances.set("org-a|store-a|product-b", {
    org_id: "org-a", store_id: "store-a",
    product_id: "product-b", quantity: 5
  });
  const service = createCleanSalesService(db.sql);
  const saleId = "b23e4567-e89b-42d3-a456-426614174000";
  await service.createSale(admin, {
    saleId,
    storeId: "store-a",
    items: [
      { productId: "product-a", quantity: 2 },
      { productId: "product-b", quantity: 2 }
    ],
    discountKopecks: 1000,
    payments: [
      { paymentMethod: "cash_check", amountKopecks: 17000 },
      { paymentMethod: "card", amountKopecks: 17000 }
    ]
  });

  const firstReturnId = "c23e4567-e89b-42d3-a456-426614174000";
  const first = await service.createReturn(admin, {
    returnId: firstReturnId,
    saleId,
    storeId: "store-a",
    items: [{ productId: "product-a", quantity: 1 }]
  });
  assert.equal(first.status, "partially_returned");
  assert.equal(first.totalKopecks, 12143);
  assert.equal(db.state.sales.get("org-a|store-a|" + saleId).status, "partially_returned");
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 4);
  assert.equal(db.state.balances.get("org-a|store-a|product-b").quantity, 3);
  const firstReturn = db.state.returns.get("org-a|store-a|" + firstReturnId);
  const firstPayments = JSON.parse(firstReturn.payment_breakdown_json);
  assert.equal(firstPayments.reduce((sum, payment) => sum + payment.amountKopecks, 0), first.totalKopecks);
  assert.equal(db.state.cash.size, 2);
  assert.equal([...db.state.cash.values()].reduce((sum, row) => sum + row.amount_kopecks, 0), 10928);

  const secondReturnId = "d23e4567-e89b-42d3-a456-426614174000";
  const second = await service.createReturn(admin, {
    returnId: secondReturnId,
    saleId,
    storeId: "store-a"
  });
  assert.equal(second.status, "returned");
  assert.equal(second.totalKopecks, 21857);
  assert.equal(db.state.sales.get("org-a|store-a|" + saleId).status, "returned");
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 5);
  assert.equal(db.state.balances.get("org-a|store-a|product-b").quantity, 5);
  assert.equal([...db.state.cash.values()].reduce((sum, row) => sum + row.amount_kopecks, 0), 0);

  await assert.rejects(
    service.cancelReturn(admin, { returnId: firstReturnId, storeId: "store-a" }),
    (error) => error instanceof CleanSalesError &&
      error.code === "return_cancellation_order" && error.statusCode === 409
  );

  const cancelSecond = await service.cancelReturn(admin, {
    returnId: secondReturnId, storeId: "store-a"
  });
  assert.equal(cancelSecond.status, "cancelled");
  assert.equal(db.state.sales.get("org-a|store-a|" + saleId).status, "partially_returned");
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 4);
  assert.equal(db.state.balances.get("org-a|store-a|product-b").quantity, 3);

  const cancelFirst = await service.cancelReturn(admin, {
    returnId: firstReturnId, storeId: "store-a"
  });
  assert.equal(cancelFirst.status, "cancelled");
  assert.equal(db.state.sales.get("org-a|store-a|" + saleId).status, "paid");
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 3);
  assert.equal(db.state.balances.get("org-a|store-a|product-b").quantity, 3);
  assert.equal([...db.state.cash.values()].reduce((sum, row) => sum + row.amount_kopecks, 0), 17000);
});

test("partial return rejects quantities beyond the remaining sold quantity", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  const saleId = "e23e4567-e89b-42d3-a456-426614174000";
  await service.createSale(admin, {
    ...saleInput,
    saleId,
    items: [{ productId: "product-a", quantity: 2 }],
    discountKopecks: 0,
    payments: [{ paymentMethod: "card", amountKopecks: 25000 }]
  });
  await service.createReturn(admin, {
    returnId: "f23e4567-e89b-42d3-a456-426614174000",
    saleId,
    storeId: "store-a",
    items: [{ productId: "product-a", quantity: 1 }]
  });

  await assert.rejects(
    service.createReturn(admin, {
      returnId: "023e4567-e89b-42d3-a456-426614174000",
      saleId,
      storeId: "store-a",
      items: [{ productId: "product-a", quantity: 2 }]
    }),
    (error) => error instanceof CleanSalesError &&
      error.statusCode === 409 && error.code === "return_quantity_exceeded"
  );
  assert.equal(db.state.returns.size, 1);
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 4);
});

test("sales history returns item-level remaining quantities and latest active return ID", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  const saleId = "113e4567-e89b-42d3-a456-426614174000";
  const returnId = "213e4567-e89b-42d3-a456-426614174000";
  await service.createSale(admin, {
    ...saleInput,
    saleId,
    items: [{ productId: "product-a", quantity: 2 }],
    discountKopecks: 0,
    payments: [{ paymentMethod: "card", amountKopecks: 25000 }]
  });
  await service.createReturn(admin, {
    returnId,
    saleId,
    storeId: "store-a",
    items: [{ productId: "product-a", quantity: 1 }]
  });

  const [sale] = await service.listSales(admin, { storeId: "store-a" });
  assert.equal(sale.status, "partially_returned");
  assert.equal(sale.returnId, returnId);
  assert.deepEqual(sale.items, [{
    productId: "product-a",
    productName: "Чай",
    quantity: 2,
    returnedQuantity: 1,
    remainingQuantity: 1
  }]);
});

test("repeating the same return ID does not restore stock or reverse cash twice", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  await service.createSale(admin, saleInput);
  const input = {
    returnId: "623e4567-e89b-42d3-a456-426614174000",
    saleId: SALE_ID,
    storeId: "store-a"
  };
  const first = await service.createReturn(admin, input);
  const second = await service.createReturn(admin, input);

  assert.equal(first.replayed, false);
  assert.equal(second.replayed, true);
  assert.equal(db.state.returns.size, 1);
  assert.equal(db.state.movements.size, 2);
  assert.equal(db.state.cash.size, 2);
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 5);
});

test("cancelling a return reverses its stock and cash movements", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  await service.createSale(admin, saleInput);
  const returnId = "723e4567-e89b-42d3-a456-426614174000";
  await service.createReturn(admin, { returnId, saleId: SALE_ID, storeId: "store-a" });

  const result = await service.cancelReturn(admin, { returnId, storeId: "store-a" });

  assert.equal(result.status, "cancelled");
  assert.equal(db.state.returns.get("org-a|store-a|" + returnId).status, "cancelled");
  assert.equal(db.state.sales.get("org-a|store-a|" + SALE_ID).status, "paid");
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 4);
  assert.equal(db.state.movements.size, 3);
  assert.equal(db.state.cash.size, 3);
  assert.equal([...db.state.cash.values()].reduce((sum, row) => sum + row.amount_kopecks, 0), 12000);
});

test("return cancellation refuses to make stock negative and leaves return active", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  await service.createSale(admin, saleInput);
  const returnId = "823e4567-e89b-42d3-a456-426614174000";
  await service.createReturn(admin, { returnId, saleId: SALE_ID, storeId: "store-a" });
  db.state.balances.get("org-a|store-a|product-a").quantity = 0;

  await assert.rejects(
    service.cancelReturn(admin, { returnId, storeId: "store-a" }),
    (error) => error instanceof CleanSalesError &&
      error.statusCode === 409 && error.code === "return_stock_unavailable"
  );

  assert.equal(db.state.returns.get("org-a|store-a|" + returnId).status, "returned");
  assert.equal(db.state.sales.get("org-a|store-a|" + SALE_ID).status, "returned");
  assert.equal(db.state.movements.size, 2);
  assert.equal(db.state.cash.size, 2);
});

test("repeating the same sale ID returns the original sale without a second stock deduction", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  const first = await service.createSale(admin, saleInput);
  const second = await service.createSale(admin, saleInput);

  assert.equal(first.totalKopecks, second.totalKopecks);
  assert.equal(second.replayed, true);
  assert.equal(db.state.sales.size, 1);
  assert.equal(db.state.payments.size, 1);
  assert.equal(db.state.cash.size, 1);
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 4);
});

test("rejects reuse of a sale ID for a different request", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  await service.createSale(admin, saleInput);
  await assert.rejects(
    service.createSale(admin, {
      ...saleInput,
      items: [{ productId: "product-a", quantity: 2 }],
      payments: [{ paymentMethod: "cash", amountKopecks: 24500 }]
    }),
    (error) => error instanceof CleanSalesError &&
      error.statusCode === 409 && error.code === "idempotency_conflict"
  );
});

test("rejects payment mismatch without modifying the database", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  await assert.rejects(
    service.createSale(admin, {
      ...saleInput,
      payments: [{ paymentMethod: "cash", amountKopecks: 100 }]
    }),
    (error) => error instanceof CleanSalesError && error.message.includes("must equal")
  );
  assert.equal(db.state.sales.size, 0);
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 5);
});

test("rejects sales that exceed stock and leaves all tables unchanged", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  await assert.rejects(
    service.createSale(admin, {
      ...saleInput,
      items: [{ productId: "product-a", quantity: 6 }],
      discountKopecks: 0,
      payments: [{ paymentMethod: "cash", amountKopecks: 75000 }]
    }),
    (error) => error instanceof CleanSalesError && error.code === "insufficient_stock"
  );
  assert.equal(db.state.sales.size, 0);
  assert.equal(db.state.saleItems.size, 0);
  assert.equal(db.state.movements.size, 0);
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 5);
});

test("seller can sell in the assigned store but cannot sell in another store", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  const seller = { ...admin, sub: "seller-1", role: "seller", store: "store-a", isSuperAdmin: false };
  const result = await service.createSale(seller, saleInput);
  assert.equal(result.totalKopecks, 12000);

  await assert.rejects(
    service.createSale(seller, { ...saleInput, saleId: "223e4567-e89b-42d3-a456-426614174000", storeId: "other-store" }),
    (error) => error instanceof CleanSalesError && error.statusCode === 403
  );
});

test("lists sales only for the selected authorized store", async () => {
  const db = makeDb();
  const service = createCleanSalesService(db.sql);
  await service.createSale(admin, saleInput);
  const rows = await service.listSales(admin, { storeId: "store-a" });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, SALE_ID);
  assert.equal(rows[0].totalKopecks, 12000);
});
