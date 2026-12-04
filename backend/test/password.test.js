import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, normalizeUsername, verifyPassword } from "../src/lib/password.js";

test("normalizes usernames using NFKC, trim and case folding", () => {
  assert.equal(normalizeUsername("  User.Name  "), "user.name");
  assert.equal(normalizeUsername("  КОСТЯ  "), "костя");
});

test("rejects blank or excessively long usernames", () => {
  assert.throws(() => normalizeUsername("   "));
  assert.throws(() => normalizeUsername("x".repeat(101)));
});

test("hashes passwords with a random salt and verifies them", async () => {
  const first = await hashPassword("a-long-test-password");
  const second = await hashPassword("a-long-test-password");

  assert.notEqual(first, second);
  assert.match(first, /^scrypt\$32768\$8\$1\$/u);
  assert.equal(await verifyPassword("a-long-test-password", first), true);
  assert.equal(await verifyPassword("wrong-password", first), false);
  assert.equal(await verifyPassword("a-long-test-password", second), true);
});

test("rejects malformed or unsupported password hashes", async () => {
  assert.equal(await verifyPassword("password", "plain-text"), false);
  assert.equal(await verifyPassword("password", "scrypt$1$8$1$salt$hash"), false);
});

test("enforces password length policy", async () => {
  await assert.rejects(() => hashPassword("short"), RangeError);
  await assert.rejects(() => hashPassword("x".repeat(1025)), RangeError);
});
