import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword } from "../src/lib/password.js";
import {
  CleanAuthenticationError,
  createCleanAuthService
} from "../src/clean/auth.js";

function createFakeYdb(userRow) {
  const state = { userRow, sessions: new Map() };
  const sql = async (strings, ...values) => {
    const statement = strings.join(" ").replace(/\s+/gu, " ").trim();

    if (statement.includes("FROM app_users")) {
      return [[state.userRow && state.userRow.username === values[0]
        ? { ...state.userRow }
        : undefined].filter(Boolean)];
    }

    if (statement.includes("FROM app_auth_sessions")) {
      const session = state.sessions.get(values[0]);
      return [session ? [{ ...session }] : []];
    }

    if (statement.includes("UPSERT INTO app_auth_sessions")) {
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

    if (statement.includes("UPDATE app_auth_sessions SET revoked = true")) {
      const session = state.sessions.get(values[0]);
      if (session) session.revoked = true;
      return [[]];
    }

    if (statement.includes("UPDATE app_auth_sessions SET refresh_hash")) {
      const [refreshHash, expiresAt, sessionId] = values;
      const session = state.sessions.get(sessionId);
      if (session) {
        session.refresh_hash = refreshHash;
        session.expires_at = expiresAt;
      }
      return [[]];
    }

    throw new Error(`Unexpected clean auth SQL: ${statement}`);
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

test("new clean app login, refresh rotation and logout use only app auth tables", async () => {
  const passwordHash = await hashPassword("NewCleanPassword!2026");
  const { sql, state } = createFakeYdb({
    username: "owner",
    user_id: "clean-user-1",
    password_hash: passwordHash,
    display_name: "Новый владелец",
    role: "admin",
    is_super_admin: true,
    org_id: "default",
    store_id: "all",
    is_disabled: false
  });
  const auth = createCleanAuthService(sql, {
    secret: "clean-test-signing-secret-at-least-32-bytes",
    now: () => 1_800_000_000_000
  });

  const login = await auth.login(" OWNER ", "NewCleanPassword!2026");
  assert.equal(login.user.displayName, "Новый владелец");
  assert.equal(login.user.orgId, "default");
  assert.equal(login.user.isSuperAdmin, true);
  assert.equal(Object.hasOwn(login.user, "password_hash"), false);

  const principal = await auth.resolveAccessToken(login.accessToken);
  assert.equal(principal.sub, "clean-user-1");
  assert.equal(principal.isSuperAdmin, true);

  const rotated = await auth.refresh(login.refreshToken);
  assert.notEqual(rotated.refreshToken, login.refreshToken);
  await assert.rejects(auth.refresh(login.refreshToken), CleanAuthenticationError);

  const nextPrincipal = await auth.resolveAccessToken(rotated.accessToken);
  await auth.logout(nextPrincipal);
  await assert.rejects(auth.resolveAccessToken(rotated.accessToken), CleanAuthenticationError);
  assert.equal(state.sessions.size, 1);
});

test("clean app refuses disabled or missing users and does not migrate legacy accounts", async () => {
  const passwordHash = await hashPassword("AnotherCleanPassword!2026");
  const disabled = createFakeYdb({
    username: "disabled",
    user_id: "clean-user-2",
    password_hash: passwordHash,
    display_name: "Disabled",
    role: "admin",
    is_super_admin: false,
    org_id: "default",
    store_id: "all",
    is_disabled: true
  });
  const auth = createCleanAuthService(disabled.sql, {
    secret: "clean-test-signing-secret-at-least-32-bytes"
  });

  await assert.rejects(auth.login("disabled", "AnotherCleanPassword!2026"), CleanAuthenticationError);
  await assert.rejects(auth.login("old-firebase-user", "any-password"), CleanAuthenticationError);
  assert.equal(disabled.state.sessions.size, 0);
});
