import test from "node:test";
import assert from "node:assert/strict";
import { createImportPlan } from "../src/db/import-firebase-export.js";

test("preserves root/entity keys and strips legacy plaintext passwords", () => {
  const plan = createImportPlan({
    sales_data: {
      "sale-1": { id: "sale-1", total: 1250, nested: { source: "offline" } }
    },
    users_data: {
      "user-1": {
        id: "legacy-id",
        username: "  SELLER.One ",
        password: "four",
        role: "seller",
        org: "org-a",
        store: "store-2",
        name: "Test user"
      }
    }
  });

  const sale = plan.entities.find((item) => item.root === "sales_data");
  const user = plan.entities.find((item) => item.root === "users_data");
  assert.equal(sale.scopeKey, "sale-1");
  assert.deepEqual(JSON.parse(sale.payload), {
    id: "sale-1", total: 1250, nested: { source: "offline" }
  });
  assert.equal(user.scopeKey, "user-1");
  assert.equal(Object.hasOwn(JSON.parse(user.payload), "password"), false);
  assert.equal(plan.authUsers.length, 1);
  assert.equal(plan.authUsers[0].username, "seller.one");
  assert.equal(plan.authUsers[0].legacyPassword, "four");
  assert.deepEqual(plan.authUsers[0].storeIds, ["store-2"]);
});

test("does not migrate hardcoded/super-admin records into ordinary auth", () => {
  const plan = createImportPlan({
    users_data: {
      "super_owner": {
        username: "root",
        password: "secret",
        role: "admin",
        isSuperAdmin: true
      }
    }
  });
  assert.equal(plan.authUsers.length, 0);
  assert.equal(plan.entities.length, 1);
  assert.equal(Object.hasOwn(JSON.parse(plan.entities[0].payload), "password"), false);
  assert.equal(plan.usersWithoutMigratablePassword, 1);
});

test("rejects duplicate usernames after normalization", () => {
  assert.throws(() => createImportPlan({
    users_data: {
      a: { username: "Seller", password: "abcd", role: "seller", store: "s1" },
      b: { username: " seller ", password: "efgh", role: "seller", store: "s2" }
    }
  }), /duplicate normalized usernames/u);
});

test("rejects oversized entity payloads and unsafe keys", () => {
  assert.throws(() => createImportPlan({
    sales_data: { huge: { memo: "x".repeat(520 * 1024) } }
  }), /512 KiB/u);
  assert.throws(() => createImportPlan({
    sales_data: { "../bad": { total: 1 } }
  }));
});

test("never retains an unusable account password in the compatibility payload", () => {
  const plan = createImportPlan({
    users_data: {
      "user-no-pass": { username: "no-pass", role: "seller", store: "s1" }
    }
  });
  assert.equal(plan.authUsers.length, 0);
  assert.equal(Object.hasOwn(JSON.parse(plan.entities[0].payload), "password"), false);
});
