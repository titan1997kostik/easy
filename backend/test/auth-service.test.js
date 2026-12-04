import test from "node:test";
import assert from "node:assert/strict";
import { hashLegacyPassword } from "../src/lib/password.js";
import {
  AuthenticationError,
  createAuthService
} from "../src/auth/service.js";

function createFakeYdb(userRow) {
  const state = { userRow, sessions: new Map(), deleted: new Set() };

  const sql = async (strings, ...values) => {
    const statement = strings.join(" ").replace(/\s+/gu, " ").trim();

    if (statement.includes("FROM easy_auth_users")) {
      return [[state.userRow && state.userRow.username === values[0]
        ? { ...state.userRow }
        : undefined].filter(Boolean)];
    }

    if (statement.includes("FROM easy_entities")) {
      const key = values.at(-1);
      return [state.deleted.has(String(key)) ? [{ payload: JSON.stringify(key) }] : []];
    }

    if (statement.includes("FROM easy_auth_sessions")) {
      const session = state.sessions.get(values[0]);
      return [session ? [{ ...session }] : []];
    }

    if (statement.includes("UPSERT INTO easy_auth_sessions")) {
      const [sessionId, userId, username, refreshHash, expiresAt] = values;
      state.sessions.set(sessionId, {
        user_id: userId,
        username,
        refresh_hash: refreshHash,
        expires_at: expiresAt,
        revoked: false
      });
      return [[]];
    }

    if (statement.includes("UPDATE easy_auth_sessions SET revoked = true")) {
      const session = state.sessions.get(values[0]);
      if (session) session.revoked = true;
      return [[]];
    }

    if (statement.includes("UPDATE easy_auth_sessions SET refresh_hash")) {
      const [refreshHash, expiresAt, sessionId] = values;
      const session = state.sessions.get(sessionId);
      if (session) {
        session.refresh_hash = refreshHash;
        session.expires_at = expiresAt;
      }
      return [[]];
    }

    throw new Error(`Unexpected test SQL: ${statement}`);
  };
  sql.begin = async (optionsOrCallback, maybeCallback) => {
    const callback = typeof optionsOrCallback === "function"
      ? optionsOrCallback
      : maybeCallback;
    if (typeof callback !== "function") {
      throw new TypeError("A YDB transaction callback is required.");
    }
    return callback(sql);
  };
  return { sql, state };
}

test("logs in, resolves and rotates a session, rejects replay, and logs out", async () => {
  const passwordHash = await hashLegacyPassword("four");
  const { sql, state } = createFakeYdb({
    username: "seller.one",
    user_id: "user-1",
    password_hash: passwordHash,
    role: "seller",
    is_super_admin: false,
    org_id: "org-a",
    store_ids_json: '["store-1"]',
    profile_json: JSON.stringify({
      id: "user-1",
      username: "seller.one",
      role: "seller",
      name: "Seller One",
      store: "store-evil",
      org: "org-evil",
      password: "must-not-leak"
    }),
    is_disabled: false
  });
  const auth = createAuthService(sql, {
    secret: "test-auth-signing-secret-at-least-32-bytes",
    now: () => 1_800_000_000_000
  });

  const login = await auth.login(" SELLER.ONE ", "four");
  assert.equal(login.user.name, "Seller One");
  assert.equal(login.user.org, "org-a");
  assert.equal(login.user.store, "store-1");
  assert.equal(Object.hasOwn(login.user, "password"), false);
  assert.ok(login.accessToken);
  assert.ok(login.refreshToken);

  const principal = await auth.resolveAccessToken(login.accessToken);
  assert.equal(principal.sub, "user-1");
  assert.equal(principal.org, "org-a");
  assert.equal(principal.store, "store-1");
  assert.deepEqual(principal.storeIds, ["store-1"]);

  const rotated = await auth.refresh(login.refreshToken);
  assert.ok(rotated.refreshToken);
  assert.notEqual(rotated.refreshToken, login.refreshToken);
  await assert.rejects(auth.refresh(login.refreshToken), AuthenticationError);

  const freshPrincipal = await auth.resolveAccessToken(rotated.accessToken);
  await auth.logout(freshPrincipal);
  await assert.rejects(auth.resolveAccessToken(rotated.accessToken), AuthenticationError);
  assert.equal(state.sessions.size, 1);
});

test("does not issue a session to disabled or deleted users", async () => {
  const passwordHash = await hashLegacyPassword("four");
  const { sql, state } = createFakeYdb({
    username: "seller.one",
    user_id: "user-1",
    password_hash: passwordHash,
    role: "seller",
    org_id: "org-a",
    store_ids_json: '["store-1"]',
    profile_json: JSON.stringify({ store: "store-1" }),
    is_disabled: true
  });
  const auth = createAuthService(sql, {
    secret: "test-auth-signing-secret-at-least-32-bytes"
  });

  await assert.rejects(auth.login("seller.one", "four"), AuthenticationError);
  state.userRow.is_disabled = false;
  state.deleted.add("user-1");
  await assert.rejects(auth.login("seller.one", "four"), AuthenticationError);
  assert.equal(state.sessions.size, 0);
});
