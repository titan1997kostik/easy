import test from "node:test";
import assert from "node:assert/strict";
import {
  CleanShiftsError,
  createCleanShiftsService
} from "../src/clean/shifts.js";

const SHIFT_A = "123e4567-e89b-42d3-a456-426614174000";
const SHIFT_B = "123e4567-e89b-42d3-a456-426614174001";

function cloneState(state) {
  return {
    organizations: new Map([...state.organizations].map(([key, row]) => [key, { ...row }])),
    stores: new Map([...state.stores].map(([key, row]) => [key, { ...row }])),
    cash: new Map([...state.cash].map(([key, row]) => [key, { ...row }])),
    shifts: new Map([...state.shifts].map(([key, row]) => [key, { ...row }])),
    active: new Map([...state.active].map(([key, row]) => [key, { ...row }])),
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
    cash: new Map([["org-a|store-a|seed", {
      org_id: "org-a", store_id: "store-a", entry_id: "seed",
      entry_type: "opening_balance", amount_kopecks: 50000,
      created_at: new Date("2026-12-01T09:00:00.000Z")
    }]]),
    shifts: new Map(),
    active: new Map(),
    audits: []
  };

  function bind(getState, onCommit = null) {
    const sql = async (strings, ...values) => {
      const current = getState();
      const query = strings.join(" ").replace(/\s+/gu, " ").trim().toLowerCase();

      if (query.includes("from app_organizations")) {
        const row = current.organizations.get(String(values[0]));
        return [row ? [{ ...row }] : []];
      }
      if (query.includes("from app_stores")) {
        const row = current.stores.get(`${values[0]}|${values[1]}`);
        return [row ? [{ ...row }] : []];
      }
      if (query.includes("from app_active_shifts") && !query.startsWith("delete from app_active_shifts")) {
        const row = current.active.get(`${values[0]}|${values[1]}`);
        return [row ? [{ ...row }] : []];
      }
      if (query.includes("from app_store_shifts") && query.includes("and shift_id =")) {
        const row = current.shifts.get(`${values[0]}|${values[1]}|${values[2]}`);
        return [row ? [{ ...row }] : []];
      }
      if (query.includes("from app_store_shifts")) {
        let rows = [...current.shifts.values()]
          .filter((row) => row.org_id === String(values[0]) && row.store_id === String(values[1]));
        if (query.includes("and opened_by =")) {
          rows = rows.filter((row) => row.opened_by === String(values[2]));
        }
        const limit = Number(values[query.includes("and opened_by =") ? 3 : 2]);
        rows = rows.sort((a, b) => b.opened_at - a.opened_at).slice(0, limit);
        return [rows.map((row) => ({ ...row }))];
      }
      if (query.includes("from app_cash_entries") && query.includes("group by entry_type")) {
        const [orgId, storeId, openedAt, closedAt] = values;
        const totals = new Map();
        for (const row of current.cash.values()) {
          if (row.org_id !== String(orgId) || row.store_id !== String(storeId) ||
              row.created_at < openedAt || (closedAt && row.created_at > closedAt)) continue;
          totals.set(row.entry_type, (totals.get(row.entry_type) || 0) + row.amount_kopecks);
        }
        return [[...totals].map(([entry_type, amount_kopecks]) => ({ entry_type, amount_kopecks }))];
      }
      if (query.includes("from app_cash_entries") && query.includes("cash_movement_total_kopecks")) {
        const [orgId, storeId, openedAt] = values;
        const total = [...current.cash.values()]
          .filter((row) => row.org_id === String(orgId) &&
            row.store_id === String(storeId) && row.created_at >= openedAt)
          .reduce((sum, row) => sum + row.amount_kopecks, 0);
        return [[{ cash_movement_total_kopecks: total }]];
      }
      if (query.includes("sum(amount_kopecks)") && query.includes("cash_total_kopecks")) {
        const [orgId, storeId] = values;
        const total = [...current.cash.values()]
          .filter((row) => row.org_id === String(orgId) && row.store_id === String(storeId))
          .reduce((sum, row) => sum + row.amount_kopecks, 0);
        return [[{ cash_total_kopecks: total }]];
      }
      if (query.startsWith("insert into app_store_shifts")) {
        const [orgId, storeId, shiftId, openedBy, openingCash, expectedCash,
          openingVariance, openingHash, note] = values;
        const key = `${orgId}|${storeId}|${shiftId}`;
        if (current.shifts.has(key)) throw new Error("duplicate shift");
        current.shifts.set(key, {
          org_id: orgId, store_id: storeId, shift_id: shiftId,
          status: "open", opened_by: openedBy, closed_by: "",
          opening_cash_kopecks: openingCash,
          opening_expected_cash_kopecks: expectedCash,
          opening_variance_kopecks: openingVariance,
          closing_cash_kopecks: 0, expected_cash_kopecks: 0, variance_kopecks: 0,
          opening_request_hash: openingHash, closing_request_hash: "",
          opened_at: new Date(Date.now() - 10000), closed_at: null, note
        });
        return [[]];
      }
      if (query.startsWith("insert into app_active_shifts")) {
        const [orgId, storeId, shiftId] = values;
        const key = `${orgId}|${storeId}`;
        if (current.active.has(key)) throw new Error("duplicate active shift");
        current.active.set(key, { org_id: orgId, store_id: storeId, shift_id: shiftId, revision: 1 });
        return [[]];
      }
      if (query.startsWith("update app_store_shifts set")) {
        const [closedBy, closingCash, expectedCash, variance, closingHash,
          note, orgId, storeId, shiftId] = values;
        const row = current.shifts.get(`${orgId}|${storeId}|${shiftId}`);
        if (!row) throw new Error("missing shift");
        Object.assign(row, {
          status: "closed", closed_by: closedBy,
          closing_cash_kopecks: closingCash,
          expected_cash_kopecks: expectedCash,
          variance_kopecks: variance,
          closing_request_hash: closingHash,
          note, closed_at: new Date()
        });
        return [[]];
      }
      if (query.startsWith("delete from app_active_shifts")) {
        const [orgId, storeId, shiftId] = values;
        const key = `${orgId}|${storeId}`;
        const row = current.active.get(key);
        if (row?.shift_id === shiftId) current.active.delete(key);
        return [[]];
      }
      if (query.startsWith("upsert into app_audit_events")) {
        const [orgId, eventId, actorUserId, entityId, detailsJson] = values;
        current.audits.push({
          org_id: orgId, event_id: eventId, actor_user_id: actorUserId,
          entity_type: "store_shift", entity_id: entityId,
          action: query.includes('"closed"') ? "closed" : "opened",
          details_json: detailsJson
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
const seller = {
  sub: "seller-1", role: "seller", org: "org-a",
  store: "store-a", isSuperAdmin: false
};

test("opening a shift snapshots expected cash, stores the variance and is idempotent", async () => {
  const db = makeDb();
  const service = createCleanShiftsService(db.sql);
  const input = {
    shiftId: SHIFT_A, storeId: "store-a",
    openingCashKopecks: 52500, note: "Утро"
  };

  const opened = await service.openShift(seller, input);
  assert.equal(opened.status, "open");
  assert.equal(opened.openingExpectedCashKopecks, 50000);
  assert.equal(opened.openingVarianceKopecks, 2500);
  assert.equal(opened.replayed, false);
  assert.equal(db.state.shifts.size, 1);
  assert.equal(db.state.active.get("org-a|store-a").shift_id, SHIFT_A);
  assert.equal(db.state.audits.length, 1);

  const replay = await service.openShift(seller, input);
  assert.equal(replay.replayed, true);
  assert.equal(db.state.shifts.size, 1);
  assert.equal(db.state.audits.length, 1);
});

test("only one active shift can exist for a store", async () => {
  const db = makeDb();
  const service = createCleanShiftsService(db.sql);
  await service.openShift(seller, {
    shiftId: SHIFT_A, storeId: "store-a", openingCashKopecks: 50000
  });

  await assert.rejects(
    service.openShift(seller, {
      shiftId: SHIFT_B, storeId: "store-a", openingCashKopecks: 50000
    }),
    (error) => error instanceof CleanShiftsError &&
      error.statusCode === 409 && error.code === "active_shift_exists"
  );
  assert.equal(db.state.shifts.size, 1);
});

test("closing reconciles signed cash ledger movements and is idempotent", async () => {
  const db = makeDb();
  const service = createCleanShiftsService(db.sql);
  await service.openShift(seller, {
    shiftId: SHIFT_A, storeId: "store-a", openingCashKopecks: 50000
  });
  const openedAt = db.state.shifts.get(`org-a|store-a|${SHIFT_A}`).opened_at;
  db.state.cash.set("org-a|store-a|cash-sale", {
    org_id: "org-a", store_id: "store-a", entry_id: "cash-sale",
    entry_type: "sale_payment", amount_kopecks: 7000,
    created_at: new Date(openedAt.getTime() + 1000)
  });
  db.state.cash.set("org-a|store-a|cash-return", {
    org_id: "org-a", store_id: "store-a", entry_id: "cash-return",
    entry_type: "sale_return", amount_kopecks: -1500,
    created_at: new Date(openedAt.getTime() + 2000)
  });
  db.state.cash.set("org-a|store-a|cash-expense", {
    org_id: "org-a", store_id: "store-a", entry_id: "cash-expense",
    entry_type: "expense_payment", amount_kopecks: -500,
    created_at: new Date(openedAt.getTime() + 3000)
  });

  const closed = await service.closeShift(seller, {
    shiftId: SHIFT_A, storeId: "store-a", closingCashKopecks: 54900
  });
  assert.equal(closed.status, "closed");
  assert.equal(closed.expectedCashKopecks, 55000);
  assert.equal(closed.varianceKopecks, -100);
  assert.equal(closed.replayed, false);
  assert.equal(db.state.active.has("org-a|store-a"), false);

  const replay = await service.closeShift(seller, {
    shiftId: SHIFT_A, storeId: "store-a", closingCashKopecks: 54900
  });
  assert.equal(replay.replayed, true);
  assert.equal(db.state.audits.length, 2);

  await assert.rejects(
    service.closeShift(seller, {
      shiftId: SHIFT_A, storeId: "store-a", closingCashKopecks: 55000
    }),
    (error) => error instanceof CleanShiftsError &&
      error.statusCode === 409 && error.code === "idempotency_conflict"
  );

  db.state.cash.set("org-a|store-a|after-close", {
    org_id: "org-a", store_id: "store-a", entry_id: "after-close",
    entry_type: "sale_payment", amount_kopecks: 9000,
    created_at: new Date(db.state.shifts.get(`org-a|store-a|${SHIFT_A}`).closed_at.getTime() + 1000)
  });
  const report = await service.getShiftReport(seller, {
    storeId: "store-a", shiftId: SHIFT_A
  });
  assert.equal(report.cashMovementTotalKopecks, 5000);
  assert.deepEqual(
    report.cashMovements.map((item) => item.entryType).sort(),
    ["expense_payment", "sale_payment", "sale_return"].sort()
  );
});

test("a different seller cannot close or read another employee's shift; admin can override", async () => {
  const db = makeDb();
  const service = createCleanShiftsService(db.sql);
  await service.openShift(seller, {
    shiftId: SHIFT_A, storeId: "store-a", openingCashKopecks: 50000
  });
  const otherSeller = { ...seller, sub: "seller-2" };

  await assert.rejects(
    service.closeShift(otherSeller, {
      shiftId: SHIFT_A, storeId: "store-a", closingCashKopecks: 50000
    }),
    (error) => error instanceof CleanShiftsError && error.statusCode === 403
  );
  await assert.rejects(
    service.getShiftReport(otherSeller, { storeId: "store-a", shiftId: SHIFT_A }),
    (error) => error instanceof CleanShiftsError && error.statusCode === 403
  );

  const closed = await service.closeShift(admin, {
    shiftId: SHIFT_A, storeId: "store-a", closingCashKopecks: 50000
  });
  assert.equal(closed.status, "closed");
  const details = JSON.parse(db.state.audits.at(-1).details_json);
  assert.equal(details.adminOverride, true);
});

test("shift identifiers, store boundaries and cash amounts are validated", async () => {
  const db = makeDb();
  const service = createCleanShiftsService(db.sql);
  await assert.rejects(
    service.openShift(seller, {
      shiftId: "not-a-uuid", storeId: "store-a", openingCashKopecks: 1
    }),
    CleanShiftsError
  );
  await assert.rejects(
    service.openShift(seller, {
      shiftId: SHIFT_A, storeId: "another-store", openingCashKopecks: 1
    }),
    (error) => error instanceof CleanShiftsError && error.statusCode === 403
  );
  await assert.rejects(
    service.openShift(seller, {
      shiftId: SHIFT_A, storeId: "store-a", openingCashKopecks: -1
    }),
    CleanShiftsError
  );
  assert.equal(db.state.shifts.size, 0);
});


test("seller shift history contains only shifts opened by that seller", async () => {
  const db = makeDb();
  const service = createCleanShiftsService(db.sql);
  await service.openShift(seller, {
    shiftId: SHIFT_A, storeId: "store-a", openingCashKopecks: 50000
  });
  await service.closeShift(seller, {
    shiftId: SHIFT_A, storeId: "store-a", closingCashKopecks: 50000
  });
  await service.openShift(admin, {
    shiftId: SHIFT_B, storeId: "store-a", openingCashKopecks: 50000
  });

  const sellerHistory = await service.listShifts(seller, { limit: 10 });
  const adminHistory = await service.listShifts(admin, { storeId: "store-a", limit: 10 });
  assert.deepEqual(sellerHistory.map((row) => row.id), [SHIFT_A]);
  assert.deepEqual(adminHistory.map((row) => row.id).sort(), [SHIFT_A, SHIFT_B].sort());
});

test("shift history is limited to the caller's store", async () => {
  const db = makeDb();
  const service = createCleanShiftsService(db.sql);
  await service.openShift(seller, {
    shiftId: SHIFT_A, storeId: "store-a", openingCashKopecks: 50000
  });
  const rows = await service.listShifts(seller, { limit: 10 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, SHIFT_A);
  assert.equal(rows[0].status, "open");
});
