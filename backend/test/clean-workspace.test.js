import test from "node:test";
import assert from "node:assert/strict";
import { createCleanWorkspaceService, CleanWorkspaceError } from "../src/clean/workspace.js";

function makeDb() {
  const state = {
    organizations: new Map([["default", {
      org_id: "default", name: "Моя организация", currency: "RUB", is_active: true
    }]]),
    stores: new Map([["default|main-store", {
      org_id: "default", store_id: "main-store", name: "Основной магазин",
      address: "", is_active: true
    }]]),
    products: new Map(),
    productSkus: new Map(),
    users: new Map(),
    audits: []
  };

  function bind() {
    const sql = async (strings, ...values) => {
      const query = strings.join(" ").replace(/\s+/gu, " ").trim();

      if (query.includes("FROM app_organizations")) {
        const org = state.organizations.get(String(values[0]));
        return [org ? [{ ...org }] : []];
      }
      if (query.includes("FROM app_stores") && query.includes("AND store_id =")) {
        const store = state.stores.get(`${values[0]}|${values[1]}`);
        return [store ? [{ ...store }] : []];
      }
      if (query.includes("FROM app_stores")) {
        return [[...state.stores.values()]
          .filter((row) => row.org_id === String(values[0]))
          .map((row) => ({ ...row }))];
      }
      if (query.includes("FROM app_product_skus")) {
        const productId = state.productSkus.get(`${values[0]}|${values[1]}`);
        return [productId ? [{ product_id: productId }] : []];
      }
      if (query.includes("FROM app_products")) {
        return [[...state.products.values()]
          .filter((row) => row.org_id === String(values[0]))
          .map((row) => ({ ...row }))];
      }
      if (query.includes("FROM app_users") && query.includes("WHERE username =")) {
        const user = state.users.get(String(values[0]));
        return [user ? [{ username: user.username }] : []];
      }
      if (query.includes("FROM app_users")) {
        return [[...state.users.values()]
          .filter((row) => row.org_id === String(values[0]))
          .map((row) => ({ ...row }))];
      }
      if (query.startsWith("UPSERT INTO app_stores")) {
        const [orgId, storeId, name, address] = values;
        state.stores.set(`${orgId}|${storeId}`, {
          org_id: orgId, store_id: storeId, name, address, is_active: true
        });
        return [[]];
      }
      if (query.startsWith("INSERT INTO app_product_skus")) {
        const [orgId, sku, productId] = values;
        const key = `${orgId}|${sku}`;
        if (state.productSkus.has(key)) throw new Error("duplicate SKU");
        state.productSkus.set(key, productId);
        return [[]];
      }
      if (query.startsWith("UPSERT INTO app_products")) {
        const [orgId, productId, sku, name, description, category, unit,
          priceKopecks, createdBy] = values;
        state.products.set(productId, {
          org_id: orgId, product_id: productId, sku, name, description,
          category, unit, price_kopecks: priceKopecks, photo_key: null,
          is_active: true, created_by: createdBy
        });
        return [[]];
      }
      if (query.startsWith("INSERT INTO app_users")) {
        const [username, userId, passwordHash, displayName, role, isSuperAdmin,
          orgId, storeId, isDisabled] = values;
        state.users.set(username, {
          username, user_id: userId, password_hash: passwordHash,
          display_name: displayName, role, is_super_admin: isSuperAdmin,
          org_id: orgId, store_id: storeId, is_disabled: isDisabled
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

  return { sql: bind(), state };
}

const admin = {
  sub: "admin-user",
  role: "admin",
  org: "default",
  store: "all",
  isSuperAdmin: true
};

test("clean workspace returns only the authenticated organization's stores", async () => {
  const db = makeDb();
  const service = createCleanWorkspaceService(db.sql);
  const result = await service.getWorkspace(admin);
  assert.equal(result.organization.id, "default");
  assert.equal(result.organization.currency, "RUB");
  assert.equal(result.stores.length, 1);
  assert.equal(result.stores[0].id, "main-store");
});

test("seller workspace is restricted to the assigned store", async () => {
  const db = makeDb();
  db.state.stores.set("default|other-store", {
    org_id: "default", store_id: "other-store", name: "Другой", address: "", is_active: true
  });
  const service = createCleanWorkspaceService(db.sql);
  const seller = { ...admin, sub: "seller-1", role: "seller", store: "main-store" };
  const result = await service.getWorkspace(seller);
  assert.deepEqual(result.stores.map((store) => store.id), ["main-store"]);
});

test("administrator can add a store and the change is audited", async () => {
  const db = makeDb();
  const service = createCleanWorkspaceService(db.sql);
  const store = await service.createStore(admin, { name: "Второй магазин", address: "Центр" });
  assert.equal(store.name, "Второй магазин");
  assert.equal(db.state.stores.get(`default|${store.id}`).is_active, true);
  assert.equal(db.state.audits.at(-1).entity_type, "store");
  assert.equal(JSON.parse(db.state.audits.at(-1).details_json).name, "Второй магазин");
});

test("seller cannot create a store or product", async () => {
  const db = makeDb();
  const service = createCleanWorkspaceService(db.sql);
  const seller = { ...admin, sub: "seller-1", role: "seller", store: "main-store", isSuperAdmin: false };
  await assert.rejects(
    service.createStore(seller, { name: "Запрещённый магазин" }),
    (error) => error instanceof CleanWorkspaceError && error.statusCode === 403
  );
  await assert.rejects(
    service.createProduct(seller, { name: "Товар", priceKopecks: 100 }),
    (error) => error instanceof CleanWorkspaceError && error.statusCode === 403
  );
});

test("administrator can create a product and read it back from the clean catalog", async () => {
  const db = makeDb();
  const service = createCleanWorkspaceService(db.sql);
  const product = await service.createProduct(admin, {
    sku: "A-100",
    name: "Кофе",
    description: "Зёрна",
    category: "Напитки",
    unit: "упак",
    priceKopecks: 12500
  });
  const products = await service.listProducts(admin);
  assert.equal(products.length, 1);
  assert.equal(products[0].id, product.id);
  assert.equal(products[0].priceKopecks, 12500);
});

test("duplicate product SKUs and invalid prices are rejected", async () => {
  const db = makeDb();
  const service = createCleanWorkspaceService(db.sql);
  await service.createProduct(admin, {
    sku: "A-100", name: "Кофе", priceKopecks: 1000
  });
  await assert.rejects(
    service.createProduct(admin, { sku: "A-100", name: "Другой кофе", priceKopecks: 1000 }),
    (error) => error instanceof CleanWorkspaceError && error.statusCode === 409
  );
  await assert.rejects(
    service.createProduct(admin, { name: "Некорректный", priceKopecks: 1.5 }),
    CleanWorkspaceError
  );
});

test("administrator can create an employee account bound to a real store", async () => {
  const db = makeDb();
  const service = createCleanWorkspaceService(db.sql);
  const user = await service.createUser(admin, {
    username: "seller01",
    password: "Unique-Password-2026",
    displayName: "Продавец",
    role: "seller",
    storeId: "main-store"
  });
  assert.equal(user.role, "seller");
  assert.equal(user.storeId, "main-store");
  const stored = db.state.users.get("seller01");
  assert.notEqual(stored.password_hash, "Unique-Password-2026");
  assert.equal(db.state.audits.at(-1).entity_type, "user");
});

test("regular administrators cannot create other administrators", async () => {
  const db = makeDb();
  const service = createCleanWorkspaceService(db.sql);
  const regularAdmin = { ...admin, isSuperAdmin: false };
  await assert.rejects(
    service.createUser(regularAdmin, {
      username: "secondadmin",
      password: "Unique-Password-2026",
      displayName: "Другой администратор",
      role: "admin"
    }),
    (error) => error instanceof CleanWorkspaceError && error.statusCode === 403
  );
});
