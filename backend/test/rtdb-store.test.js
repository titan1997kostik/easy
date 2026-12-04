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
});

test("creates lexically sortable event cursors", () => {
  const first = rtdbJson.makeEventId();
  const second = rtdbJson.makeEventId();
  assert.match(first, /^\d{13}[a-f0-9]{16}$/u);
  assert.match(second, /^\d{13}[a-f0-9]{16}$/u);
});
