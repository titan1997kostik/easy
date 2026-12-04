import test from "node:test";
import assert from "node:assert/strict";
import {
  FileScopeError,
  buildStockPhotoKey,
  validateStockPhotoKey,
  resolvePhotoOrgScope
} from "../src/storage/file-scope.js";

test("builds and validates a product photo object key in the org namespace", () => {
  const key = buildStockPhotoKey({
    orgId: "org-a",
    productId: "product_1",
    objectId: "123e4567-e89b-12d3-a456-426614174000",
    extension: "jpg"
  });
  assert.equal(
    key,
    "stock-products/org-a/product_1/123e4567-e89b-12d3-a456-426614174000.jpg"
  );
  assert.equal(validateStockPhotoKey(key, "org-a").productId, "product_1");
});

test("rejects a key from another organization and traversal attempts", () => {
  assert.throws(() => validateStockPhotoKey(
    "stock-products/org-b/product/123e4567-e89b-12d3-a456-426614174000.jpg",
    "org-a"
  ), FileScopeError);
  assert.throws(() => validateStockPhotoKey(
    "stock-products/org-a/../123e4567-e89b-12d3-a456-426614174000.jpg",
    "org-a"
  ), FileScopeError);
});

test("limits non-super-admin users to their assigned organization", async () => {
  const dataStore = {
    get: async (path) => {
      if (path === "stores_data/store-1") return "Store 1";
      if (path === "store_orgs_data/store-1") return "org-a";
      return null;
    }
  };
  const seller = { role: "seller", org: "org-a", store: "store-1", isSuperAdmin: false };
  assert.equal(await resolvePhotoOrgScope(seller, dataStore), "org-a");
  await assert.rejects(
    resolvePhotoOrgScope(seller, dataStore, "org-b"),
    FileScopeError
  );
});

test("allows a super-admin to select only an existing organization", async () => {
  const dataStore = {
    get: async (path) => {
      if (path === "orgs_data/org-b") return "Org B";
      if (path === "stores_data/store-1") return "Store 1";
      if (path === "store_orgs_data/store-1") return "org-a";
      return null;
    }
  };
  const admin = { role: "admin", org: "mine", isSuperAdmin: true };
  assert.equal(await resolvePhotoOrgScope(admin, dataStore, "org-b"), "org-b");
  await assert.rejects(
    resolvePhotoOrgScope(admin, dataStore, "missing-org"),
    FileScopeError
  );
});

test("rejects callers without an app role", async () => {
  await assert.rejects(
    resolvePhotoOrgScope({ role: "viewer", org: "org-a" }, { get: async () => "org-a" }),
    FileScopeError
  );
});
