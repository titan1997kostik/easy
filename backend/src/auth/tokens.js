import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
  randomUUID
} from "node:crypto";

const TOKEN_ISSUER = "easy-v2";
const TOKEN_AUDIENCE = "easy-v2-web";
const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function safeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function getSigningKey(secret) {
  if (typeof secret !== "string" || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("EASY_ACCESS_TOKEN_SECRET must contain at least 32 bytes.");
  }
  return Buffer.from(secret, "utf8");
}

export function createAccessToken(principal, secret, {
  nowMs = Date.now(),
  ttlSeconds = ACCESS_TOKEN_TTL_SECONDS
} = {}) {
  if (!principal || typeof principal !== "object" ||
      typeof principal.sub !== "string" || !principal.sub ||
      typeof principal.sid !== "string" || !principal.sid ||
      !["admin", "seller"].includes(principal.role)) {
    throw new TypeError("Access-token principal is invalid.");
  }
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > 3600) {
    throw new RangeError("Access-token lifetime must be between 60 and 3600 seconds.");
  }

  const now = Math.floor(nowMs / 1000);
  const header = encodeJson({ alg: "HS256", typ: "JWT" });
  const payload = encodeJson({
    iss: TOKEN_ISSUER,
    aud: TOKEN_AUDIENCE,
    sub: principal.sub,
    sid: principal.sid,
    username: principal.username,
    role: principal.role,
    org: principal.org || "mine",
    store: principal.store || "",
    storeIds: Array.isArray(principal.storeIds) ? principal.storeIds : [],
    isSuperAdmin: principal.isSuperAdmin === true,
    iat: now,
    exp: now + ttlSeconds
  });
  const message = `${header}.${payload}`;
  const signature = createHmac("sha256", getSigningKey(secret))
    .update(message)
    .digest("base64url");
  return `${message}.${signature}`;
}

export function verifyAccessToken(token, secret, { nowMs = Date.now() } = {}) {
  if (typeof token !== "string" || token.length > 8192) {
    throw new TypeError("Access token is invalid.");
  }
  const parts = token.split(".");
  if (parts.length !== 3) throw new TypeError("Access token is malformed.");

  const [headerPart, payloadPart, signaturePart] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
  } catch {
    throw new TypeError("Access token encoding is invalid.");
  }

  if (header?.alg !== "HS256" || header?.typ !== "JWT") {
    throw new TypeError("Access token algorithm is not allowed.");
  }

  const expected = createHmac("sha256", getSigningKey(secret))
    .update(`${headerPart}.${payloadPart}`)
    .digest("base64url");
  if (!safeEqual(signaturePart, expected)) {
    throw new TypeError("Access token signature is invalid.");
  }

  const now = Math.floor(nowMs / 1000);
  if (payload?.iss !== TOKEN_ISSUER || payload?.aud !== TOKEN_AUDIENCE ||
      typeof payload.sub !== "string" || !payload.sub ||
      typeof payload.sid !== "string" || !payload.sid ||
      !["admin", "seller"].includes(payload.role) ||
      !Number.isInteger(payload.iat) || !Number.isInteger(payload.exp) ||
      payload.iat > now + 30 || payload.exp <= now ||
      payload.exp - payload.iat > 3600) {
    throw new TypeError("Access token claims are invalid or expired.");
  }
  if (!Array.isArray(payload.storeIds) || payload.storeIds.length > 1000 ||
      payload.storeIds.some((id) => typeof id !== "string" || id.length > 128)) {
    throw new TypeError("Access token scope is invalid.");
  }

  return payload;
}

export function createRefreshToken(sessionId = randomUUID()) {
  const secret = randomBytes(48).toString("base64url");
  return {
    sessionId,
    token: `${sessionId}.${secret}`,
    secretHash: hashRefreshTokenSecret(secret)
  };
}

export function parseRefreshToken(token) {
  if (typeof token !== "string" || token.length > 256) return null;
  const dot = token.indexOf(".");
  if (dot < 1 || dot === token.length - 1) return null;
  const sessionId = token.slice(0, dot);
  const secret = token.slice(dot + 1);
  if (!/^[0-9a-f-]{36}$/iu.test(sessionId) ||
      !/^[A-Za-z0-9_-]{50,80}$/u.test(secret)) return null;
  return { sessionId, secret };
}

export function hashRefreshTokenSecret(secret) {
  if (typeof secret !== "string" || secret.length < 40 || secret.length > 128) {
    throw new TypeError("Refresh-token secret is invalid.");
  }
  return createHash("sha256").update(secret).digest();
}

export function verifyRefreshTokenSecret(secret, expectedHash) {
  if (typeof secret !== "string" || secret.length < 40 || secret.length > 128) {
    return false;
  }
  let hashBytes = expectedHash;
  if (typeof expectedHash === "string" && /^[a-f0-9]{64}$/iu.test(expectedHash)) {
    hashBytes = Buffer.from(expectedHash, "hex");
  }
  if (!Buffer.isBuffer(hashBytes) && !(hashBytes instanceof Uint8Array)) return false;
  return safeEqual(hashRefreshTokenSecret(secret), hashBytes);
}

export const ACCESS_TOKEN_TTL = ACCESS_TOKEN_TTL_SECONDS;
