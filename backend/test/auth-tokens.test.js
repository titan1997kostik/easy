import test from "node:test";
import assert from "node:assert/strict";
import {
  ACCESS_TOKEN_TTL,
  createAccessToken,
  verifyAccessToken,
  createRefreshToken,
  parseRefreshToken,
  verifyRefreshTokenSecret
} from "../src/auth/tokens.js";

const secret = "test-secret-that-is-longer-than-32-bytes";

test("signs and verifies a scoped access token", () => {
  const token = createAccessToken({
    sub: "user-1",
    sid: "session-1",
    username: "seller",
    role: "seller",
    org: "org-1",
    store: "store-1",
    storeIds: ["store-1"]
  }, secret, { nowMs: 1_800_000_000_000 });

  const claims = verifyAccessToken(token, secret, { nowMs: 1_800_000_100_000 });
  assert.equal(claims.sub, "user-1");
  assert.equal(claims.role, "seller");
  assert.equal(claims.org, "org-1");
  assert.deepEqual(claims.storeIds, ["store-1"]);
  assert.equal(ACCESS_TOKEN_TTL, 900);
});

test("rejects expired, tampered and malformed access tokens", () => {
  const token = createAccessToken({
    sub: "user-1", sid: "session-1", role: "admin"
  }, secret, { nowMs: 1_800_000_000_000 });

  assert.throws(() => verifyAccessToken(token, secret, {
    nowMs: 1_800_001_000_000
  }), /expired/u);
  const tampered = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
  assert.throws(() => verifyAccessToken(tampered, secret, {
    nowMs: 1_800_000_100_000
  }));
  assert.throws(() => verifyAccessToken("not-a-token", secret));
});

test("rejects invalid signing secrets and principals", () => {
  assert.throws(() => createAccessToken({ sub: "u", sid: "s", role: "owner" }, secret));
  assert.throws(() => createAccessToken({ sub: "u", sid: "s", role: "admin" }, "short"));
});

test("creates opaque refresh tokens and stores only their hash", () => {
  const refresh = createRefreshToken();
  const parsed = parseRefreshToken(refresh.token);
  assert.equal(parsed.sessionId, refresh.sessionId);
  assert.equal(verifyRefreshTokenSecret(parsed.secret, refresh.secretHash), true);
  assert.equal(verifyRefreshTokenSecret("a-different-long-refresh-secret-value", refresh.secretHash), false);
  assert.equal(parseRefreshToken("invalid"), null);
});
