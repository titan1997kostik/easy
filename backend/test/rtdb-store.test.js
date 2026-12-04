import test from "node:test";
import assert from "node:assert/strict";
import { rtdbJson } from "../src/db/rtdb-store.js";

test("writes and reads nested Firebase paths without mutating the input", () => {
  const original = { products: { p1: { title: "Tea" } } };
  const updated = rtdbJson.writeAt(original, ["products", "p1", "price"], 120);
  assert.deepEqual(original, { products: { p1: { title: "Tea" } } });
  assert.deepEqual(updated, { products: { p1: { title: "Tea", price: 120 } } });
});

test("removes null child values using Firebase semantics", () => {
  const updated = rtdbJson.writeAt(
    { products: { p1: { title: "Tea", price: 120 } } },
    ["products", "p1", "price"],
    null
  );
  assert.deepEqual(updated, { products: { p1: { title: "Tea" } } });
});

test("applies shallow and slash-delimited multipath updates", () => {
  const updated = rtdbJson.applyUpdate(
    { title: "Tea", meta: { supplier: "A" } },
    { price: 120, "meta/category": "drinks" }
  );
  assert.deepEqual(updated, {
    title: "Tea",
    price: 120,
    meta: { supplier: "A", category: "drinks" }
  });
});

test("rejects reserved or malformed update paths", () => {
  assert.throws(() => rtdbJson.applyUpdate({}, { "__proto__/polluted": true }));
  assert.throws(() => rtdbJson.applyUpdate({}, { "bad//path": true }));
  assert.throws(() => rtdbJson.applyUpdate(
    { a: { b: 1 } },
    { a: 2, "a/b": 3 }
  ), /overlap/u);
});

test("formats monotonic numeric event cursors that sort lexically", () => {
  const first = rtdbJson.formatEventId(99);
  const second = rtdbJson.formatEventId(100);
  assert.match(first, /^\d{20}$/u);
  assert.match(second, /^\d{20}$/u);
  assert.ok(first < second);
});

test("prunes empty nested nodes after deleting their final child", () => {
  const result = rtdbJson.writeAt(
    { products: { p1: { meta: { category: "tea" } } } },
    ["products", "p1", "meta", "category"],
    null
  );
  assert.equal(result, null);
});

test("normalizes empty objects and arrays to Firebase null nodes", () => {
  assert.equal(rtdbJson.writeAt({ child: 1 }, ["child"], {}), null);
  assert.equal(rtdbJson.writeAt({ child: 1 }, ["child"], []), null);
});
