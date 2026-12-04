import { createYdbClient } from "./db/ydb.js";
import { AuthenticationError, createAuthService } from "./auth/service.js";
import { YdbRtdbStore } from "./db/rtdb-store.js";
import {
  assertPhotoKeyProductScope,
  FileScopeError,
  resolvePhotoOrgScope
} from "./storage/file-scope.js";
import {
  createStockPhotoDeleteUrl,
  createStockPhotoDownloadUrls,
  createStockPhotoUploadPost
} from "./storage/presigned-urls.js";

const ALLOWED_ORIGINS = new Set(
  (process.env.EASY_ALLOWED_ORIGINS ||
    "https://titan1997kostik.github.io,http://localhost:8080,http://127.0.0.1:8080,http://localhost:8000,http://127.0.0.1:8000")
    .split(",").map((origin) => origin.trim()).filter(Boolean)
);

const BASE_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Vary": "Origin"
};

export function getContextIamToken(context = {}) {
  const token = context.token;
  if (typeof token === "string") return token;
  if (token && typeof token.access_token === "string") return token.access_token;
  return process.env.YDB_ACCESS_TOKEN_CREDENTIALS || "";
}

function getRequestPath(event) {
  const rawPath = event?.rawPath || event?.path || event?.url || "/";
  try {
    return new URL(rawPath, "https://easy.invalid").pathname;
  } catch {
    return "/";
  }
}

function getHeader(event, name) {
  const headers = event?.headers || {};
  const key = Object.keys(headers).find((entry) => entry.toLowerCase() === name.toLowerCase());
  return key ? String(headers[key] || "") : "";
}

function getOriginHeaders(event) {
  const origin = getHeader(event, "origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return { ok: false, headers: BASE_HEADERS };
  }
  return {
    ok: true,
    headers: {
      ...BASE_HEADERS,
      ...(origin ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Authorization,Content-Type",
        "Access-Control-Max-Age": "600"
      } : {})
    }
  };
}

function response(statusCode, body, headers = BASE_HEADERS) {
  return {
    statusCode,
    headers,
    isBase64Encoded: false,
    body: statusCode === 204 ? "" : JSON.stringify(body)
  };
}

function parseRequestBody(event) {
  if (event.body == null || event.body === "") return {};
  if (typeof event.body === "object" && !Buffer.isBuffer(event.body)) return event.body;
  if (typeof event.body !== "string") throw new TypeError("Request body must be JSON.");
  const bytes = event.isBase64Encoded
    ? Buffer.from(event.body, "base64")
    : Buffer.from(event.body, "utf8");
  if (bytes.length > 8 * 1024) {
    const error = new RangeError("Authentication request is too large.");
    error.statusCode = 413;
    throw error;
  }
  try {
    const value = JSON.parse(bytes.toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new TypeError("JSON body must be an object.");
    }
    return value;
  } catch {
    const error = new TypeError("Request body must contain a valid JSON object.");
    error.statusCode = 400;
    throw error;
  }
}

function getBearerToken(event) {
  const header = getHeader(event, "authorization");
  const match = /^Bearer\s+(.+)$/iu.exec(header);
  return match ? match[1].trim() : "";
}

function isAuthEnabled() {
  return process.env.EASY_PUBLIC_AUTH_ENABLED === "true" &&
    typeof process.env.EASY_ACCESS_TOKEN_SECRET === "string";
}

function isFilesEnabled() {
  return process.env.EASY_PUBLIC_FILES_ENABLED === "true" && isAuthEnabled();
}

function requireSignerServiceAccountId() {
  const value = process.env.OBJECT_STORAGE_SIGNER_SERVICE_ACCOUNT_ID;
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Object Storage signer identity is not configured.");
  }
  return value.trim();
}

function requireBucketName() {
  const value = process.env.ASSETS_BUCKET_NAME;
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Object Storage bucket is not configured.");
  }
  return value.trim();
}

export async function handleRequest(event = {}, context = {}) {
  const method = String(
    event.httpMethod || event.requestContext?.http?.method || "GET"
  ).toUpperCase();
  const path = getRequestPath(event);
  const cors = getOriginHeaders(event);
  if (!cors.ok) return response(403, { error: "origin_not_allowed" });

  if (method === "OPTIONS") {
    return response(204, null, cors.headers);
  }

  if (method === "GET" && path === "/health/live") {
    return response(200, { ok: true, service: "easy-v2-backend" }, cors.headers);
  }

  if (method === "GET" && path === "/health/ready") {
    let client;
    try {
      client = await createYdbClient({
        connectionString: process.env.YDB_CONNECTION_STRING,
        token: getContextIamToken(context)
      });
      const [rows] = await client.sql`SELECT 1 AS ready;`;
      const ready = Number(rows?.[0]?.ready) === 1;
      return response(ready ? 200 : 503, {
        ok: ready,
        database: ready ? "ready" : "unavailable"
      }, cors.headers);
    } catch {
      return response(503, { ok: false, database: "unavailable" }, cors.headers);
    } finally {
      client?.close();
    }
  }


  if (path.startsWith("/v1/files/")) {
    if (!isFilesEnabled()) {
      return response(503, { error: "file_api_not_enabled" }, cors.headers);
    }
    if (method !== "POST" ||
        !["/v1/files/upload-policy", "/v1/files/download-urls", "/v1/files/delete-url"].includes(path)) {
      return response(404, { error: "not_found" }, cors.headers);
    }

    let client;
    try {
      const body = parseRequestBody(event);
      client = await createYdbClient({
        connectionString: process.env.YDB_CONNECTION_STRING,
        token: getContextIamToken(context)
      });
      const auth = createAuthService(client.sql);
      const principal = await auth.resolveAccessToken(getBearerToken(event));
      const store = new YdbRtdbStore(client.sql);
      const requestedOrgId = typeof body.orgId === "string" ? body.orgId : undefined;
      const orgId = await resolvePhotoOrgScope(principal, store, requestedOrgId);
      const signerServiceAccountId = requireSignerServiceAccountId();
      const bucket = requireBucketName();
      const iamToken = getContextIamToken(context);

      if (path === "/v1/files/upload-policy") {
        if (typeof body.productId !== "string" ||
            typeof body.contentType !== "string") {
          return response(400, { error: "product_id_and_content_type_required" }, cors.headers);
        }
        const post = await createStockPhotoUploadPost({
          iamToken,
          signerServiceAccountId,
          bucket,
          orgId,
          productId: body.productId,
          contentType: body.contentType
        });
        return response(200, {
          objectKey: post.key,
          url: post.url,
          fields: post.fields,
          method: post.method,
          maxBytes: post.maxBytes,
          expiresIn: post.expiresIn,
          credentialExpiresAt: post.credentialExpiresAt
        }, cors.headers);
      }

      if (path === "/v1/files/delete-url") {
        if (typeof body.key !== "string") {
          return response(400, { error: "photo_key_required" }, cors.headers);
        }
        await assertPhotoKeyProductScope(store, body.key, orgId);
        const deletion = await createStockPhotoDeleteUrl({
          iamToken,
          signerServiceAccountId,
          bucket,
          orgId,
          key: body.key
        });
        return response(200, deletion, cors.headers);
      }

      if (!Array.isArray(body.keys) || body.keys.length < 1 || body.keys.length > 5 ||
          body.keys.some((key) => typeof key !== "string")) {
        return response(400, { error: "one_to_five_photo_keys_required" }, cors.headers);
      }
      for (const key of body.keys) {
        await assertPhotoKeyProductScope(store, key, orgId);
      }
      const signed = await createStockPhotoDownloadUrls({
        iamToken,
        signerServiceAccountId,
        bucket,
        orgId,
        keys: body.keys
      });
      return response(200, signed, cors.headers);
    } catch (error) {
      if (error instanceof AuthenticationError) {
        return response(401, { error: "unauthorized" }, cors.headers);
      }
      if (error instanceof FileScopeError) {
        return response(403, { error: "file_scope_forbidden" }, cors.headers);
      }
      if (Number.isInteger(error?.statusCode) &&
          error.statusCode >= 400 && error.statusCode < 500) {
        return response(error.statusCode, { error: "invalid_request" }, cors.headers);
      }
      if (error instanceof TypeError || error instanceof RangeError) {
        return response(400, { error: "invalid_file_request" }, cors.headers);
      }
      return response(503, { error: "file_service_unavailable" }, cors.headers);
    } finally {
      client?.close();
    }
  }

  if (path.startsWith("/v1/auth/")) {
    if (!isAuthEnabled()) {
      return response(503, { error: "authentication_not_enabled" }, cors.headers);
    }

    let client;
    try {
      const body = parseRequestBody(event);
      client = await createYdbClient({
        connectionString: process.env.YDB_CONNECTION_STRING,
        token: getContextIamToken(context)
      });
      const auth = createAuthService(client.sql);

      if (method === "POST" && path === "/v1/auth/login") {
        if (typeof body.username !== "string" || typeof body.password !== "string") {
          return response(400, { error: "username_and_password_required" }, cors.headers);
        }
        const session = await auth.login(body.username, body.password);
        return response(200, session, cors.headers);
      }

      if (method === "POST" && path === "/v1/auth/refresh") {
        if (typeof body.refreshToken !== "string") {
          return response(400, { error: "refresh_token_required" }, cors.headers);
        }
        const session = await auth.refresh(body.refreshToken);
        return response(200, session, cors.headers);
      }

      if (method === "POST" && path === "/v1/auth/logout") {
        const principal = await auth.resolveAccessToken(getBearerToken(event));
        await auth.logout(principal);
        return response(200, { ok: true }, cors.headers);
      }

      if (method === "GET" && path === "/v1/auth/me") {
        const principal = await auth.resolveAccessToken(getBearerToken(event));
        return response(200, {
          user: principal.user,
          session: {
            org: principal.org,
            store: principal.store,
            role: principal.role,
            isSuperAdmin: principal.isSuperAdmin
          }
        }, cors.headers);
      }

      return response(404, { error: "not_found" }, cors.headers);
    } catch (error) {
      if (error instanceof AuthenticationError) {
        return response(401, { error: "unauthorized" }, cors.headers);
      }
      if (Number.isInteger(error?.statusCode) &&
          error.statusCode >= 400 && error.statusCode < 500) {
        return response(error.statusCode, { error: "invalid_request" }, cors.headers);
      }
      return response(503, { error: "service_unavailable" }, cors.headers);
    } finally {
      client?.close();
    }
  }

  return response(404, { error: "not_found" }, cors.headers);
}
