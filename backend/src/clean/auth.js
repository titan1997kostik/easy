import { hashPassword, normalizeUsername, verifyPassword } from "../lib/password.js";
import {
  ACCESS_TOKEN_TTL,
  createAccessToken,
  createRefreshToken,
  parseRefreshToken,
  verifyAccessToken,
  verifyRefreshTokenSecret
} from "../auth/tokens.js";

const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DUMMY_PASSWORD = "clean-easy-invalid-login-password";
let dummyHashPromise;

export class CleanAuthenticationError extends Error {
  constructor(message = "Invalid username or password.") {
    super(message);
    this.name = "CleanAuthenticationError";
    this.statusCode = 401;
  }
}

function toMillis(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

async function getDummyHash() {
  dummyHashPromise ??= hashPassword(DUMMY_PASSWORD);
  return dummyHashPromise;
}

async function selectUser(executor, username) {
  const [rows] = await executor`SELECT username, user_id, password_hash,
    display_name, role, is_super_admin, org_id, store_id, is_disabled
    FROM app_users WHERE username = ${username};`;
  return rows?.[0] ?? null;
}

function buildPrincipal(user, sessionId) {
  return {
    sub: String(user.user_id),
    sid: String(sessionId),
    username: String(user.username),
    role: String(user.role),
    org: String(user.org_id),
    store: String(user.store_id || "all"),
    storeIds: user.store_id && user.store_id !== "all" ? [String(user.store_id)] : [],
    isSuperAdmin: user.is_super_admin === true
  };
}

function publicUser(user) {
  return {
    id: String(user.user_id),
    username: String(user.username),
    displayName: String(user.display_name),
    role: String(user.role),
    orgId: String(user.org_id),
    storeId: String(user.store_id || ""),
    isSuperAdmin: user.is_super_admin === true
  };
}

function makeSessionResponse(user, refresh, secret, nowMs) {
  const principal = buildPrincipal(user, refresh.sessionId);
  return {
    accessToken: createAccessToken(principal, secret, { nowMs }),
    refreshToken: refresh.token,
    tokenType: "Bearer",
    expiresIn: ACCESS_TOKEN_TTL,
    user: publicUser(user)
  };
}

export function createCleanAuthService(sql, {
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
      throw new CleanAuthenticationError();
    }

    const user = await selectUser(sql, username);
    const hash = user?.password_hash || await getDummyHash();
    const valid = await verifyPassword(password, hash);
    if (!user || !valid || user.is_disabled === true ||
        !["admin", "seller"].includes(user.role) ||
        (user.role === "seller" && (!user.org_id || !user.store_id || user.store_id === "all"))) {
      throw new CleanAuthenticationError();
    }

    const refresh = createRefreshToken();
    const expiresAt = new Date(now() + REFRESH_TOKEN_TTL_MS);
    await sql`UPSERT INTO app_auth_sessions
      (session_id, user_id, username, refresh_hash, expires_at, revoked, created_at)
      VALUES (${refresh.sessionId}, ${String(user.user_id)}, ${username},
        ${refresh.secretHash.toString("hex")}, ${expiresAt}, false,
        CurrentUtcTimestamp());`;

    return makeSessionResponse(user, refresh, secret, now());
  }

  async function refresh(refreshTokenInput) {
    const parsed = parseRefreshToken(refreshTokenInput);
    if (!parsed) throw new CleanAuthenticationError("Refresh token is invalid or expired.");

    // Create once outside the retryable transaction so YDB retries reuse the same response.
    const nextRefresh = createRefreshToken(parsed.sessionId);
    const nextExpiry = new Date(now() + REFRESH_TOKEN_TTL_MS);
    const outcome = await sql.begin({ idempotent: true }, async (tx) => {
      const [rows] = await tx`SELECT user_id, username, refresh_hash, expires_at, revoked
        FROM app_auth_sessions WHERE session_id = ${parsed.sessionId};`;
      const session = rows?.[0];
      if (!session || session.revoked === true ||
          toMillis(session.expires_at) <= now() ||
          !verifyRefreshTokenSecret(parsed.secret, String(session.refresh_hash || ""))) {
        return { error: "invalid" };
      }

      const user = await selectUser(tx, String(session.username));
      if (!user || String(user.user_id) !== String(session.user_id) ||
          user.is_disabled === true) {
        await tx`UPDATE app_auth_sessions SET revoked = true
          WHERE session_id = ${parsed.sessionId};`;
        return { error: "inactive" };
      }

      await tx`UPDATE app_auth_sessions
        SET refresh_hash = ${nextRefresh.secretHash.toString("hex")},
            expires_at = ${nextExpiry}
        WHERE session_id = ${parsed.sessionId};`;

      return { user, response: makeSessionResponse(user, nextRefresh, secret, now()) };
    });

    if (!outcome?.response) {
      throw new CleanAuthenticationError("Refresh token is invalid or expired.");
    }
    return outcome.response;
  }

  async function resolveAccessToken(token) {
    let claims;
    try {
      claims = verifyAccessToken(token, secret, { nowMs: now() });
    } catch {
      throw new CleanAuthenticationError("Access token is invalid or expired.");
    }

    const [rows] = await sql`SELECT user_id, username, expires_at, revoked
      FROM app_auth_sessions WHERE session_id = ${claims.sid};`;
    const session = rows?.[0];
    if (!session || session.revoked === true ||
        String(session.user_id) !== claims.sub || toMillis(session.expires_at) <= now()) {
      throw new CleanAuthenticationError("Session is no longer active.");
    }

    const user = await selectUser(sql, String(session.username));
    if (!user || user.is_disabled === true ||
        String(user.user_id) !== claims.sub) {
      throw new CleanAuthenticationError("Account is no longer active.");
    }
    return { ...buildPrincipal(user, claims.sid), user: publicUser(user) };
  }

  async function logout(principal) {
    if (!principal || typeof principal.sid !== "string") return;
    await sql`UPDATE app_auth_sessions SET revoked = true
      WHERE session_id = ${principal.sid};`;
  }

  return Object.freeze({ login, refresh, resolveAccessToken, logout });
}
