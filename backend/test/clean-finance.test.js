import test from "node:test";
import assert from "node:assert/strict";
import { createCleanFinanceService, CleanFinanceError } from "../src/clean/finance.js";

const EXPENSE_ID = "123e4567-e89b-42d3-a456-426614174000";

function cloneState(state) {
  return {
    organizations: new Map([...state.organizations].map(([key, row]) => [key, { ...row }])),
    stores: new Map([...state.stores].map(([key, row]) => [key, { ...row }])),
    expenses: new Map([...state.expenses].map(([key, row]) => [key, { ...row }])),
    cash: new Map([...state.cash].map(([key, row]) => [key, { ...row }])),
    shifts: new Map([...state.shifts].map(([key, row]) => [key, { ...row }])),
    audits: state.audits.map((row) => ({ ...row }))
  };
}

function makeDb() {
  let state = {
    organizations: new Map([["org-a", { org_id: "org-a", currency: "RUB", is_active: true }]]),
    stores: new Map([["org-a|store-a", { org_id: "org-a", store_id: "store-a", is_active: true }]]),
    expenses: new Map(),
    cash: new Map([["org-a|store-a|opening", {
      org_id: "org-a", store_id: "store-a", entry_id: "opening",
      entry_type: "opening_balance", amount_kopecks: 50000,
      currency: "RUB", note: "Начальный остаток"
    }]]),
    shifts: new Map(),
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
      if (query.includes("FROM app_store_shifts")) {
        const row = [...current.shifts.values()].find((item) =>
          item.org_id === String(values[0]) &&
          item.store_id === String(values[1]) &&
          item.status === "open" &&
          item.opened_by === String(values[2])
        );
        return [row ? [{ shift_id: row.shift_id }] : []];
      }
      if (query.includes("FROM app_expenses") && query.includes("AND expense_id =")) {
        const row = current.expenses.get(`${values[0]}|${values[1]}|${values[2]}`);
        return [row ? [{ ...row }] : []];
      }
      if (query.includes("FROM app_expenses")) {
        const rows = [...current.expenses.values()]
          .filter((row) => row.org_id === String(values[0]) && row.store_id === String(values[1]));
        return [rows.map((row) => ({ ...row }))];
      }
      if (query.includes("SUM(amount_kopecks)")) {
        const total = [...current.cash.values()]
          .filter((row) => row.org_id === String(values[0]) && row.store_id === String(values[1]))
          .reduce((sum, row) => sum + Number(row.amount_kopecks), 0);
        return [[{ cash_balance_kopecks: total }]];
      }
      if (query.startsWith("INSERT INTO app_expenses")) {
        const [orgId, storeId, expenseId, category, amount, currency,
          paymentMethod, note, actorUserId, requestHash] = values;
        const key = `${orgId}|${storeId}|${expenseId}`;
        if (current.expenses.has(key)) throw new Error("duplicate expense id");
        current.expenses.set(key, {
          org_id: orgId, store_id: storeId, expense_id: expenseId,
          category, amount_kopecks: amount, currency,
          payment_method: paymentMethod, note,
          actor_user_id: actorUserId, request_hash: requestHash
        });
        return [[]];
      }
      if (query.startsWith("INSERT INTO app_cash_entries")) {
        const [orgId, storeId, entryId, amount, currency, note, actorUserId] = values;
        const key = `${orgId}|${storeId}|${entryId}`;
        current.cash.set(key, {
          org_id: orgId, store_id: storeId, entry_id: entryId,
          entry_type: "expense_payment", amount_kopecks: amount,
          currency, note, actor_user_id: actorUserId
        });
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
      const draft = cloneState(getState());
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

const input = {
  expenseId: EXPENSE_ID,
  storeId: "store-a",
  category: "Аренда",
  amountKopecks: 12500,
  paymentMethod: "cash",
  note: "Аренда за декабрь"
};

test("cash expense writes one expense and reduces cash balance in the same transaction", async () => {
  const db = makeDb();
  const service = createCleanFinanceService(db.sql);
  const result = await service.createExpense(admin, input);
  assert.equal(result.replayed, false);
  assert.equal(db.state.expenses.size, 1);
  assert.equal(db.state.cash.get(`org-a|store-a|${EXPENSE_ID}`).amount_kopecks, -12500);
  assert.equal(db.state.audits.length, 1);
  const summary = await service.getSummary(admin, { storeId: "store-a" });
  assert.equal(summary.cashBalanceKopecks, 37500);
  assert.equal(summary.expenses.length, 1);
});

test("card and transfer expenses do not change the cash balance", async () => {
  const db = makeDb();
  const service = createCleanFinanceService(db.sql);
  await service.createExpense(admin, {
    ...input, paymentMethod: "card"
  });
  const summary = await service.getSummary(admin, { storeId: "store-a" });
  assert.equal(summary.cashBalanceKopecks, 50000);
  assert.equal(db.state.cash.size, 1);
  assert.equal(summary.expenses[0].paymentMethod, "card");
});

test("replaying an expense ID does not double-post the cash outflow", async () => {
  const db = makeDb();
  const service = createCleanFinanceService(db.sql);
  const first = await service.createExpense(admin, input);
  const second = await service.createExpense(admin, input);
  assert.equal(first.amountKopecks, 12500);
  assert.equal(second.replayed, true);
  assert.equal(db.state.expenses.size, 1);
  assert.equal(db.state.cash.size, 2);
  assert.equal((await service.getSummary(admin, { storeId: "store-a" })).cashBalanceKopecks, 37500);
});

test("reusing an expense ID for a different request is rejected", async () => {
  const db = makeDb();
  const service = createCleanFinanceService(db.sql);
  await service.createExpense(admin, input);
  await assert.rejects(
    service.createExpense(admin, { ...input, amountKopecks: 15000 }),
    (error) => error instanceof CleanFinanceError &&
      error.statusCode === 409 && error.code === "idempotency_conflict"
  );
});

test("seller finance summary is restricted to the seller's assigned store", async () => {
  const db = makeDb();
  const service = createCleanFinanceService(db.sql);
  const seller = { ...admin, sub: "seller-1", role: "seller", store: "store-a", isSuperAdmin: false };
  const summary = await service.getSummary(seller, { storeId: "store-a" });
  assert.equal(summary.storeId, "store-a");
  assert.equal(summary.cashBalanceKopecks, 50000);
  await assert.rejects(
    service.getSummary(seller, { storeId: "another-store" }),
    (error) => error instanceof CleanFinanceError && error.statusCode === 403
  );
});

test("seller may record a cash expense only during their own open shift", async () => {
  const db = makeDb();
  const service = createCleanFinanceService(db.sql);
  const seller = { ...admin, sub: "seller-1", role: "seller", store: "store-a", isSuperAdmin: false };
  await assert.rejects(
    service.createExpense(seller, input),
    (error) => error instanceof CleanFinanceError &&
      error.statusCode === 403 && error.code === "active_shift_required"
  );
  db.state.shifts.set("org-a|store-a|shift-1", {
    org_id: "org-a", store_id: "store-a", shift_id: "shift-1",
    status: "open", opened_by: "seller-1"
  });
  const result = await service.createExpense(seller, input);
  assert.equal(result.replayed, false);
  assert.equal(db.state.expenses.size, 1);
  assert.equal(db.state.cash.get("org-a|store-a|" + EXPENSE_ID).amount_kopecks, -12500);
  assert.equal(db.state.audits.length, 1);
});

test("seller cannot record an expense in another employee's shift or create a non-cash expense", async () => {
  const db = makeDb();
  const service = createCleanFinanceService(db.sql);
  const seller = { ...admin, sub: "seller-1", role: "seller", store: "store-a", isSuperAdmin: false };
  db.state.shifts.set("org-a|store-a|shift-1", {
    org_id: "org-a", store_id: "store-a", shift_id: "shift-1",
    status: "open", opened_by: "other-seller"
  });
  await assert.rejects(
    service.createExpense(seller, input),
    (error) => error instanceof CleanFinanceError &&
      error.statusCode === 403 && error.code === "active_shift_required"
  );
  await assert.rejects(
    service.createExpense(seller, { ...input, paymentMethod: "card" }),
    (error) => error instanceof CleanFinanceError && error.statusCode === 403
  );
});

test("invalid amount, payment method and sale identifiers are rejected", async () => {
  const db = makeDb();
  const service = createCleanFinanceService(db.sql);
  await assert.rejects(service.createExpense(admin, { ...input, amountKopecks: 0 }), CleanFinanceError);
  await assert.rejects(service.createExpense(admin, { ...input, paymentMethod: "crypto" }), CleanFinanceError);
  await assert.rejects(service.createExpense(admin, { ...input, expenseId: "not-a-uuid" }), CleanFinanceError);
  assert.equal(db.state.expenses.size, 0);
});
