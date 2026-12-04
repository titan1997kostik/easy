import test from "node:test";
import assert from "node:assert/strict";
import { normalizeFirebasePath, splitFirebasePath } from "../src/lib/firebase-path.js";

test("normalizes leading and trailing slashes", () => {
  assert.equal(normalizeFirebasePath("/sales_data/store-1/"), "sales_data/store-1");
});

test("allows the empty path to represent the database root", () => {
  assert.equal(normalizeFirebasePath(""), "");
});

test("rejects invalid Firebase key characters", () => {
  for (const key of ["a.b", "a#b", "a$b", "a[b", "a]b", "a\nb"]) {
    assert.throws(() => normalizeFirebasePath(key));
  }
});

test("rejects prototype-sensitive object keys", () => {
  assert.throws(() => normalizeFirebasePath("sales_data/__proto__"));
  assert.throws(() => normalizeFirebasePath("sales_data/constructor"));
});

test("splits root and nested path", () => {
  assert.deepEqual(splitFirebasePath("sales_data/store-1/sale-8"), {
    root: "sales_data",
    childPath: "store-1/sale-8",
    segments: ["sales_data", "store-1", "sale-8"]
  });
});

test("rejects a missing root", () => {
  assert.throws(() => splitFirebasePath("/"));
});
