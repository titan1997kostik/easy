import { hashPassword, normalizeUsername, verifyPassword } from "../lib/password.js";
import {
  ACCESS_TOKEN_TTL,
  createAccessToken,
  createRefreshToken,
  parseRefreshToken,
  verifyAccessToken,
  verifyRefreshTokenSecret
} from "./tokens.js";

const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DUMMY_PASSWORD = "easy-v2-invalid-account-check-password";
let dummyPasswordHashPromise;

export class AuthenticationError extends Error {
  constructor(message = "Invalid username or password.") {
    super(message);
    this.name = "AuthenticationError";
    this.statusCode = 401;
  }
}

function parseJsonObject(value, fallback) {
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : fallback;
  } catch {
    return fallback;
  }
}

function parseStringArray(value) {
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry) => typeof entry === "string" && entry.length <= 128);
  } catch {
    return [];
  }
}

function toMillis(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

export function buildAuthPrincipal(userRow, sessionId) {
  const profile = parseJsonObject(userRow.profile_json, {});
  const storeIds = parseStringArray(userRow.store_ids_json);
  if (userRow.role === "seller" && profile.store &&
      !storeIds.includes(String(profile.store))) {
    storeIds.push(String(profile.store));
  }
  return {
    sub: String(userRow.user_id),
    sid: String(sessionId),
    username: String(userRow.username),
    role: String(userRow.role),
    org: String(profile.org || userRow.org_id || "mine"),
    store: String(profile.store || ""),
    storeIds,
    isSuperAdmin: userRow.is_super_admin === true
  };
}

export function sanitizeAuthProfile(userRow) {
  const profile = parseJsonObject(userRow.profile_json, {});
  delete profile.password;
  delete profile.passwordHash;
  delete profile.password_hash;
  delete profile.refreshToken;
  delete profile.accessToken;
  profile.id = String(userRow.user_id);
  profile.username = String(userRow.username);
  profile.role = String(userRow.role);
  profile.org = String(profile.org || userRow.org_id || "mine");
  profile.isSuperAdmin = userRow.is_super_admin === true;
  return profile;
}

async function getDummyPasswordHash() {
  dummyPasswordHashPromise ??= hashPassword(DUMMY_PASSWORD);
  return dummyPasswordHashPromise;
}

async function selectUser(executor, username) {
  const [rows] = await executor`SELECT username, user_id, password_hash, role,
    is_super_admin, org_id, store_ids_json, profile_json, is_disabled
    FROM easy_auth_users WHERE username = ${username};`;
  return rows?.[0] ?? null;
}

async function isAccountDeleted(executor, user) {
  const [deletedIds] = await executor`SELECT payload FROM easy_entities
    WHERE root = "deleted_user_ids_data" AND scope_key = ${String(user.user_id)};`;
  if (deletedIds?.length) return true;

  const [deletedAdmins] = await executor`SELECT payload FROM easy_entities
    WHERE root = "deleted_super_admins_data" AND scope_key = ${String(user.username)};`;
  return Boolean(deletedAdmins?.length);
}

function makeSessionResponse(user, sessionId, refreshToken, secret, nowMs) {
  const principal = buildAuthPrincipal(user, sessionId);
  return {
    accessToken: createAccessToken(principal, secret, { nowMs }),
    refreshToken,
    tokenType: "Bearer",
    expiresIn: ACCESS_TOKEN_TTL,
    user: sanitizeAuthProfile(user)
  };
}

export function createAuthService(sql, {
  secret = process.env.EASY_ACCESS_TOKEN_SECRET,
  now = () => Date.now()
} = {}) {
  if (typeof sql !== "function" || typeof sql.begin !== "function") {
    throw new TypeError("A YDB SQL client is required.");
  }
  if (typeof secret !== "string" || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("EASY_ACCESS_TOKEN_SECRET must contain at least 32 bytes.");
  }

  async function login(usernameInput, password) {
    let username;
    try {
      username = normalizeUsername(usernameInput);
    } catch {
      throw new AuthenticationError();
    }

    const user = await selectUser(sql, username);
    const passwordHash = user?.password_hash || await getDummyPasswordHash();
    const validPassword = await verifyPassword(password, passwordHash);
    if (!user || !validPassword || user.is_disabled === true ||
        !["admin", "seller"].includes(user.role) ||
        await isAccountDeleted(sql, user)) {
      throw new AuthenticationError();
    }

    const refresh = createRefreshToken();
    const expiresAt = new Date(now() + REFRESH_TOKEN_TTL_MS);
    await sql`UPSERT INTO easy_auth_sessions
      (session_id, user_id, username, refresh_hash, expires_at, revoked, created_at)
      VALUES (${refresh.sessionId}, ${String(user.user_id)}, ${username},
        ${refresh.secretHash.toString("hex")}, ${expiresAt}, false,
        CurrentUtcTimestamp());`;

    return makeSessionResponse(user, refresh.sessionId, refresh.token, secret, now());
  }

  async function refresh(refreshTokenInput) {
    const parsed = parseRefreshToken(refreshTokenInput);
    if (!parsed) throw new AuthenticationError("Refresh token is invalid or expired.");

    const outcome = await sql.begin({ idempotent: true }, async (tx) => {
      const [sessions] = await tx`SELECT user_id, username, refresh_hash,
        expires_at, revoked
        FROM easy_auth_sessions WHERE session_id = ${parsed.sessionId};`;
      const session = sessions?.[0];
      if (!session || session.revoked === true ||
          toMillis(session.expires_at) <= now() ||
          !verifyRefreshTokenSecret(parsed.secret, String(session.refresh_hash || ""))) {
        return { error: "invalid" };
      }

      const user = await selectUser(tx, String(session.username));
      if (!user || String(user.user_id) !== String(session.user_id) ||
          user.is_disabled === true || await isAccountDeleted(tx, user)) {
        await tx`UPDATE easy_auth_sessions SET revoked = true
          WHERE session_id = ${parsed.sessionId};`;
        return { error: "inactive" };
      }

      const nextRefresh = createRefreshToken(parsed.sessionId);
      const nextExpiry = new Date(now() + REFRESH_TOKEN_TTL_MS);
      await tx`UPDATE easy_auth_sessions
        SET refresh_hash = ${nextRefresh.secretHash.toString("hex")},
            expires_at = ${nextExpiry}
        WHERE session_id = ${parsed.sessionId};`;

      return {
        response: makeSessionResponse(
          user, parsed.sessionId, nextRefresh.token, secret, now()
        )
      };
    });

    if (outcome?.error === "inactive") {
      throw new AuthenticationError("Session is no longer active.");
    }
    if (!outcome?.response) {
      throw new AuthenticationError("Refresh token is invalid or expired.");
    }
    return outcome.response;
  }

  async function resolveAccessToken(token) {
    let claims;
    try {
      claims = verifyAccessToken(token, secret, { nowMs: now() });
    } catch {
      throw new AuthenticationError("Access token is invalid or expired.");
    }

    const [sessions] = await sql`SELECT user_id, username, expires_at, revoked
      FROM easy_auth_sessions WHERE session_id = ${claims.sid};`;
    const session = sessions?.[0];
    if (!session || session.revoked === true ||
        String(session.user_id) !== claims.sub || toMillis(session.expires_at) <= now()) {
      throw new AuthenticationError("Session is no longer active.");
    }

    const user = await selectUser(sql, String(session.username));
    if (!user || user.is_disabled === true ||
        String(user.user_id) !== claims.sub || await isAccountDeleted(sql, user)) {
      throw new AuthenticationError("Account is no longer active.");
    }
    return {
      ...buildAuthPrincipal(user, claims.sid),
      user: sanitizeAuthProfile(user)
    };
  }

  async function logout(principal) {
    if (!principal || typeof principal.sid !== "string") return;
    await sql`UPDATE easy_auth_sessions SET revoked = true
      WHERE session_id = ${principal.sid};`;
  }

  return Object.freeze({ login, refresh, resolveAccessToken, logout });
}
