import test from "node:test";
import assert from "node:assert/strict";
import { PushIdGenerator } from "../src/lib/push-id.js";

const ALPHABET = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";

test("generates 20-character Firebase alphabet IDs", () => {
  const generator = new PushIdGenerator({
    now: () => 1_765_000_000_000,
    randomBytesFn: () => Buffer.alloc(12, 7)
  });
  const id = generator.next();
  assert.equal(id.length, 20);
  for (const character of id) assert.ok(ALPHABET.includes(character));
});

test("IDs generated in the same millisecond are monotonic", () => {
  const generator = new PushIdGenerator({
    now: () => 1_765_000_000_000,
    randomBytesFn: () => Buffer.alloc(12, 0)
  });
  const first = generator.next();
  const second = generator.next();
  const third = generator.next();

  assert.ok(first < second);
  assert.ok(second < third);
});

test("a later timestamp sorts after an earlier timestamp", () => {
  let timestamp = 1_765_000_000_000;
  const generator = new PushIdGenerator({
    now: () => timestamp,
    randomBytesFn: () => Buffer.alloc(12, 0)
  });
  const first = generator.next();
  timestamp += 1;
  const second = generator.next();
  assert.ok(first < second);
});

test("rejects invalid timestamps", () => {
  const generator = new PushIdGenerator({ now: () => -1 });
  assert.throws(() => generator.next(), RangeError);
});
