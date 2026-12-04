import test from "node:test";
import assert from "node:assert/strict";
import { createCleanWorkspaceService, CleanWorkspaceError } from "../src/clean/workspace.js";

const MOVEMENT_ID = "123e4567-e89b-42d3-a456-426614174000";

function createDb() {
  const state = {
    organizations: new Map([["org-a", {
      org_id: "org-a", name: "Организация A", currency: "RUB", is_active: true
    }]]),
    stores: new Map([["org-a|store-a", {
      org_id: "org-a", store_id: "store-a", name: "Магазин A",
      address: "", is_active: true
    }]]),
    products: new Map([["product-a", {
      org_id: "org-a", product_id: "product-a", sku: "A-1",
      name: "Чай", category: "Напитки", unit: "упак", is_active: true
    }]]),
    balances: new Map(),
    movements: new Map(),
    audits: []
  };

  function bind() {
    const sql = async (strings, ...values) => {
      const query = strings.join(" ").replace(/\s+/gu, " ").trim();
      if (query.includes("FROM app_organizations")) {
        const row = state.organizations.get(String(values[0]));
        return [row ? [{ ...row }] : []];
      }
      if (query.includes("FROM app_stores") && query.includes("AND store_id =")) {
        const row = state.stores.get(`${values[0]}|${values[1]}`);
        return [row ? [{ ...row }] : []];
      }
      if (query.includes("FROM app_products") && query.includes("AND product_id =")) {
        const row = state.products.get(String(values[1]));
        return [row && row.org_id === String(values[0]) ? [{ ...row }] : []];
      }
      if (query.includes("FROM app_products")) {
        return [[...state.products.values()]
          .filter((row) => row.org_id === String(values[0]))
          .map((row) => ({ ...row }))];
      }
      if (query.includes("FROM app_stock_movements")) {
        const key = `${values[0]}|${values[1]}|${values[2]}`;
        const row = state.movements.get(key);
        return [row ? [{ ...row }] : []];
      }
      if (query.includes("FROM app_stock_balances")) {
        if (query.includes("AND product_id =")) {
          const row = state.balances.get(`${values[0]}|${values[1]}|${values[2]}`);
          return [row ? [{ quantity: row.quantity }] : []];
        }
        return [[...state.balances.values()]
          .filter((row) => row.org_id === String(values[0]) && row.store_id === String(values[1]))
          .map((row) => ({ product_id: row.product_id, quantity: row.quantity }))];
      }
      if (query.startsWith("INSERT INTO app_stock_movements")) {
        const [orgId, storeId, movementId, productId, relatedStoreId,
          movementType, quantityDelta, quantityAfter, reason, actorUserId] = values;
        const key = `${orgId}|${storeId}|${movementId}`;
        if (state.movements.has(key)) throw new Error("duplicate primary key");
        state.movements.set(key, {
          org_id: orgId, store_id: storeId, movement_id: movementId,
          product_id: productId, related_store_id: relatedStoreId,
          movement_type: movementType, quantity_delta: quantityDelta,
          quantity_after: quantityAfter, reason, actor_user_id: actorUserId
        });
        return [[]];
      }
      if (query.startsWith("UPSERT INTO app_stock_balances")) {
        const [orgId, storeId, productId, quantity] = values;
        state.balances.set(`${orgId}|${storeId}|${productId}`, {
          org_id: orgId, store_id: storeId, product_id: productId, quantity
        });
        return [[]];
      }
      if (query.startsWith("UPSERT INTO app_audit_events")) {
        state.audits.push({
          org_id: values[0], event_id: values[1], actor_user_id: values[2],
          entity_type: values[3], entity_id: values[4], action: values[5],
          details_json: values[6]
        });
        return [[]];
      }
      throw new Error("Unexpected fake YDB statement: " + query);
    };
    sql.begin = async (_options, callback) => callback(bind());
    return sql;
  }

  return { state, sql: bind() };
}

const admin = {
  sub: "admin-1", role: "admin", org: "org-a",
  store: "all", isSuperAdmin: true
};

test("stock list combines clean product catalogue with the selected store balance", async () => {
  const db = createDb();
  db.state.balances.set("org-a|store-a|product-a", {
    org_id: "org-a", store_id: "store-a", product_id: "product-a", quantity: 12
  });
  const service = createCleanWorkspaceService(db.sql);
  const items = await service.listStock(admin, { storeId: "store-a" });
  assert.deepEqual(items, [{
    productId: "product-a", sku: "A-1", name: "Чай",
    category: "Напитки", unit: "упак", quantity: 12
  }]);
});

test("stock adjustment updates balance, writes a movement and audit atomically", async () => {
  const db = createDb();
  const service = createCleanWorkspaceService(db.sql);
  const result = await service.createStockMovement(admin, {
    storeId: "store-a",
    productId: "product-a",
    quantityDelta: 8,
    reason: "Начальный остаток",
    idempotencyKey: MOVEMENT_ID
  });
  assert.equal(result.quantityAfter, 8);
  assert.equal(result.replayed, false);
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 8);
  assert.equal(db.state.movements.size, 1);
  assert.equal(db.state.audits.at(-1).entity_type, "stock");
});

test("replaying the same stock adjustment does not add the quantity twice", async () => {
  const db = createDb();
  const service = createCleanWorkspaceService(db.sql);
  const input = {
    storeId: "store-a", productId: "product-a", quantityDelta: 8,
    reason: "Начальный остаток", idempotencyKey: MOVEMENT_ID
  };
  const first = await service.createStockMovement(admin, input);
  const replay = await service.createStockMovement(admin, input);
  assert.equal(first.quantityAfter, 8);
  assert.equal(replay.quantityAfter, 8);
  assert.equal(replay.replayed, true);
  assert.equal(db.state.balances.get("org-a|store-a|product-a").quantity, 8);
  assert.equal(db.state.movements.size, 1);
  assert.equal(db.state.audits.length, 1);
});

test("reusing a stock movement idempotency key for another operation is rejected", async () => {
  const db = createDb();
  const service = createCleanWorkspaceService(db.sql);
  await service.createStockMovement(admin, {
    storeId: "store-a", productId: "product-a", quantityDelta: 8,
    reason: "Начальный остаток", idempotencyKey: MOVEMENT_ID
  });
  await assert.rejects(
    service.createStockMovement(admin, {
      storeId: "store-a", productId: "product-a", quantityDelta: 9,
      reason: "Другая операция", idempotencyKey: MOVEMENT_ID
    }),
    (error) => error instanceof CleanWorkspaceError &&
      error.statusCode === 409 && error.code === "idempotency_conflict"
  );
});

test("rejects stock adjustments that would make the balance negative", async () => {
  const db = createDb();
  const service = createCleanWorkspaceService(db.sql);
  await assert.rejects(
    service.createStockMovement(admin, {
      storeId: "store-a", productId: "product-a", quantityDelta: -1,
      reason: "Списание", idempotencyKey: MOVEMENT_ID
    }),
    (error) => error instanceof CleanWorkspaceError &&
      error.message.includes("cannot be negative")
  );
  assert.equal(db.state.movements.size, 0);
  assert.equal(db.state.balances.size, 0);
});

test("seller can list only the assigned store and cannot adjust stock", async () => {
  const db = createDb();
  db.state.balances.set("org-a|store-a|product-a", {
    org_id: "org-a", store_id: "store-a", product_id: "product-a", quantity: 4
  });
  const service = createCleanWorkspaceService(db.sql);
  const seller = { ...admin, sub: "seller-1", role: "seller", store: "store-a", isSuperAdmin: false };
  assert.equal((await service.listStock(seller)).[0]?.quantity, 4);
  await assert.rejects(
    service.listStock(seller, { storeId: "other-store" }),
    CleanWorkspaceError
  );
  await assert.rejects(
    service.createStockMovement(seller, {
      storeId: "store-a", productId: "product-a", quantityDelta: 2,
      reason: "Запрещено", idempotencyKey: MOVEMENT_ID
    }),
    (error) => error instanceof CleanWorkspaceError && error.statusCode === 403
  );
});
