import { createHash, randomUUID } from "node:crypto";

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/u;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const MAX_AMOUNT_KOPECKS = 9_000_000_000_000;

export class CleanFinanceError extends Error {
  constructor(message, statusCode = 400, code = "invalid_finance_request") {
    super(message);
    this.name = "CleanFinanceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function requireAdmin(principal) {
  if (!principal || principal.role !== "admin") {
    throw new CleanFinanceError("Administrator permission is required.", 403, "forbidden");
  }
}

function requireMember(principal) {
  if (!principal || !["admin", "seller"].includes(principal.role)) {
    throw new CleanFinanceError("An active workspace member is required.", 403, "forbidden");
  }
}

function normalizeId(value, label) {
  const id = String(value || "");
  if (!ID_RE.test(id)) throw new CleanFinanceError(`${label} is invalid.`);
  return id;
}

function requireText(value, label, maxLength, { optional = false } = {}) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text && optional) return "";
  if (!text || text.length > maxLength) {
    throw new CleanFinanceError(`${label} is required and must not exceed ${maxLength} characters.`);
  }
  return text;
}

async function resolveOrganization(sql, orgId) {
  const [rows] = await sql`SELECT org_id, currency, is_active
    FROM app_organizations WHERE org_id = ${orgId};`;
  const row = rows?.[0];
  if (!row || row.is_active !== true) {
    throw new CleanFinanceError("Organization is unavailable.", 403, "organization_unavailable");
  }
  return row;
}

async function resolveStore(sql, principal, requestedStoreId) {
  const orgId = normalizeId(principal.org, "Organization");
  let storeId;
  if (principal.role === "seller") {
    storeId = normalizeId(principal.store, "Store");
    if (requestedStoreId && String(requestedStoreId) !== storeId) {
      throw new CleanFinanceError("You cannot access another store.", 403, "forbidden");
    }
  } else if (principal.store !== "all" && principal.isSuperAdmin !== true) {
    storeId = normalizeId(principal.store, "Store");
    if (requestedStoreId && String(requestedStoreId) !== storeId) {
      throw new CleanFinanceError("You cannot access another store.", 403, "forbidden");
    }
  } else {
    storeId = normalizeId(requestedStoreId, "Store");
  }
  const [rows] = await sql`SELECT store_id, is_active
    FROM app_stores WHERE org_id = ${orgId} AND store_id = ${storeId};`;
  if (!rows?.[0] || rows[0].is_active !== true) {
    throw new CleanFinanceError("Store is unavailable.", 404, "store_not_found");
  }
  return { orgId, storeId };
}

function normalizeExpense(input) {
  const expenseId = String(input?.expenseId || "");
  if (!UUID_RE.test(expenseId)) {
    throw new CleanFinanceError("A UUID expenseId is required for safe retry.");
  }
  const category = requireText(input?.category, "Expense category", 80);
  const amountKopecks = Number(input?.amountKopecks);
  if (!Number.isSafeInteger(amountKopecks) || amountKopecks <= 0 ||
      amountKopecks > MAX_AMOUNT_KOPECKS) {
    throw new CleanFinanceError("Expense amount must be a positive integer number of kopecks.");
  }
  const paymentMethod = String(input?.paymentMethod || "");
  if (!["cash", "card", "transfer"].includes(paymentMethod)) {
    throw new CleanFinanceError("Unsupported expense payment method.");
  }
  const note = requireText(input?.note || "", "Note", 500, { optional: true });
  const requestHash = createHash("sha256")
    .update(JSON.stringify({ category, amountKopecks, paymentMethod, note }))
    .digest("hex");
  return { expenseId, category, amountKopecks, paymentMethod, note, requestHash };
}

export function createCleanFinanceService(sql) {
  if (typeof sql !== "function" || typeof sql.begin !== "function") {
    throw new TypeError("A YDB SQL client is required.");
  }

  async function getSummary(principal, { storeId } = {}) {
    requireMember(principal);
    const orgId = normalizeId(principal.org, "Organization");
    const store = await resolveStore(sql, principal, storeId || principal.store);
    const organization = await resolveOrganization(sql, orgId);

    const [balanceRows] = await sql`SELECT SUM(amount_kopecks) AS cash_balance_kopecks
      FROM app_cash_entries WHERE org_id = ${orgId} AND store_id = ${store.storeId};`;
    const [expenseRows] = await sql`SELECT expense_id, category, amount_kopecks,
      currency, payment_method, note, expense_at
      FROM app_expenses WHERE org_id = ${orgId} AND store_id = ${store.storeId}
      ORDER BY expense_at DESC LIMIT 100;`;
    const cashValue = balanceRows?.[0]?.cash_balance_kopecks;
    return {
      storeId: store.storeId,
      currency: String(organization.currency),
      cashBalanceKopecks: cashValue == null ? 0 : Number(cashValue),
      expenses: (expenseRows || []).map((row) => ({
        id: String(row.expense_id),
        category: String(row.category),
        amountKopecks: Number(row.amount_kopecks),
        currency: String(row.currency),
        paymentMethod: String(row.payment_method),
        note: String(row.note || ""),
        createdAt: row.expense_at
      }))
    };
  }

  async function createExpense(principal, input) {
    requireMember(principal);
    const orgId = normalizeId(principal.org, "Organization");
    const store = await resolveStore(sql, principal, input?.storeId);
    const organization = await resolveOrganization(sql, orgId);
    const expense = normalizeExpense(input);
    if (principal.role === "seller" && expense.paymentMethod !== "cash") {
      throw new CleanFinanceError("Sellers may record only cash expenses during their own shift.", 403, "forbidden");
    }

    const readExisting = async (executor) => {
      const [rows] = await executor`SELECT request_hash, amount_kopecks, currency,
        category, payment_method
        FROM app_expenses WHERE org_id = ${orgId} AND store_id = ${store.storeId}
          AND expense_id = ${expense.expenseId};`;
      return rows?.[0] || null;
    };
    const replay = (row) => {
      if (String(row.request_hash) !== expense.requestHash) {
        throw new CleanFinanceError("Expense ID was already used for another request.", 409, "idempotency_conflict");
      }
      return {
        expenseId: expense.expenseId,
        storeId: store.storeId,
        amountKopecks: Number(row.amount_kopecks),
        currency: String(row.currency),
        paymentMethod: String(row.payment_method),
        replayed: true
      };
    };

    const previous = await readExisting(sql);
    if (previous) return replay(previous);

    try {
      const outcome = await sql.begin({ idempotent: true }, async (tx) => {
        const existing = await readExisting(tx);
        if (existing) return replay(existing);

        if (principal.role === "seller") {
          const [activeShifts] = await tx`SELECT shift_id FROM app_store_shifts
            WHERE org_id = ${orgId} AND store_id = ${store.storeId}
              AND status = "open" AND opened_by = ${principal.sub} LIMIT 1;`;
          if (!activeShifts?.[0]) {
            throw new CleanFinanceError(
              "Open your own shift before recording a cash expense.",
              403,
              "active_shift_required"
            );
          }
        }

        await tx`INSERT INTO app_expenses
          (org_id, store_id, expense_id, category, amount_kopecks,
           currency, payment_method, note, expense_at, actor_user_id,
           created_at, request_hash)
          VALUES (${orgId}, ${store.storeId}, ${expense.expenseId},
            ${expense.category}, ${expense.amountKopecks},
            ${String(organization.currency)}, ${expense.paymentMethod},
            ${expense.note}, CurrentUtcTimestamp(), ${principal.sub},
            CurrentUtcTimestamp(), ${expense.requestHash});`;

        if (expense.paymentMethod === "cash") {
          await tx`INSERT INTO app_cash_entries
            (org_id, store_id, entry_id, entry_type, amount_kopecks,
             currency, note, actor_user_id, created_at)
            VALUES (${orgId}, ${store.storeId}, ${expense.expenseId},
              "expense_payment", ${-expense.amountKopecks},
              ${String(organization.currency)},
              ${`Расход: ${expense.category}`}, ${principal.sub},
              CurrentUtcTimestamp());`;
        }

        await tx`UPSERT INTO app_audit_events
          (org_id, event_id, actor_user_id, entity_type, entity_id,
           action, details_json, created_at)
          VALUES (${orgId}, ${randomUUID()}, ${principal.sub}, "expense",
            ${expense.expenseId}, "created", ${JSON.stringify({
              storeId: store.storeId,
              category: expense.category,
              amountKopecks: expense.amountKopecks,
              paymentMethod: expense.paymentMethod
            })}, CurrentUtcTimestamp());`;
        return null;
      });
      if (outcome?.replayed) return outcome;
    } catch (error) {
      if (error instanceof CleanFinanceError) throw error;
      const existing = await readExisting(sql);
      if (existing) return replay(existing);
      throw error;
    }

    return {
      expenseId: expense.expenseId,
      storeId: store.storeId,
      amountKopecks: expense.amountKopecks,
      currency: String(organization.currency),
      paymentMethod: expense.paymentMethod,
      replayed: false
    };
  }

  return Object.freeze({ getSummary, createExpense });
}
