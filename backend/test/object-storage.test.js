import test from "node:test";
import assert from "node:assert/strict";
import { buildObjectKey, MAX_OBJECT_BYTES } from "../src/storage/object-storage.js";

test("builds org/store-scoped Object Storage keys", () => {
  assert.equal(
    buildObjectKey({ orgId: "org_1", storeId: "shop-2", filePath: "products/a.webp" }),
    "orgs/org_1/stores/shop-2/products/a.webp"
  );
});

test("rejects traversal, absolute paths, backslashes and empty segments", () => {
  for (const filePath of ["../secret", "/secret", "a/../../secret", "a\\secret", "a//b"]) {
    assert.throws(() => buildObjectKey({
      orgId: "org", storeId: "store", filePath
    }), TypeError);
  }
});

test("rejects malformed organization and store IDs", () => {
  assert.throws(() => buildObjectKey({
    orgId: "../org", storeId: "store", filePath: "photo.jpg"
  }), TypeError);
  assert.throws(() => buildObjectKey({
    orgId: "org", storeId: "store/2", filePath: "photo.jpg"
  }), TypeError);
});

test("limits file size to 10 MiB", () => {
  assert.equal(MAX_OBJECT_BYTES, 10 * 1024 * 1024);
});
