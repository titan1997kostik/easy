import { createYdbClient } from "../db/ydb.js";
import {
  CleanAuthenticationError,
  createCleanAuthService
} from "./auth.js";
import {
  CleanWorkspaceError,
  createCleanWorkspaceService
} from "./workspace.js";
import {
  CleanSalesError,
  createCleanSalesService
} from "./sales.js";
import {
  CleanFinanceError,
  createCleanFinanceService
} from "./finance.js";
import {
  CleanFilesError,
  createCleanFilesService
} from "./files.js";
import {
  CleanShiftsError,
  createCleanShiftsService
} from "./shifts.js";

const ALLOWED_ORIGINS = new Set(
  (process.env.EASY_CLEAN_ALLOWED_ORIGINS ||
    "https://titan1997kostik.github.io,http://localhost:8080,http://127.0.0.1:8080")
    .split(",").map((origin) => origin.trim()).filter(Boolean)
);

const BASE_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Vary": "Origin"
};

function getMethod(event) {
  return String(event.httpMethod || event.requestContext?.http?.method || "GET")
    .toUpperCase();
}

function getPath(event) {
  const value = event.rawPath || event.path || event.url || "/";
  try {
    return new URL(value, "https://easy.invalid").pathname;
  } catch {
    return "/";
  }
}

function getHeader(event, name) {
  const headers = event?.headers || {};
  const key = Object.keys(headers).find((item) => item.toLowerCase() === name.toLowerCase());
  return key ? String(headers[key] || "") : "";
}

function getCors(event) {
  const origin = getHeader(event, "origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) return { ok: false, headers: BASE_HEADERS };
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

function parseBody(event) {
  if (event.body == null || event.body === "") return {};
  if (typeof event.body === "object" && !Buffer.isBuffer(event.body)) return event.body;
  if (typeof event.body !== "string") throw Object.assign(new TypeError("JSON body required."), { statusCode: 400 });
  const bytes = event.isBase64Encoded
    ? Buffer.from(event.body, "base64")
    : Buffer.from(event.body, "utf8");
  if (bytes.length > 8 * 1024) {
    throw Object.assign(new RangeError("Request body is too large."), { statusCode: 413 });
  }
  try {
    const value = JSON.parse(bytes.toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new TypeError("JSON body must be an object.");
    }
    return value;
  } catch {
    throw Object.assign(new TypeError("Malformed JSON request body."), { statusCode: 400 });
  }
}

function bearerToken(event) {
  const match = /^Bearer\s+(.+)$/iu.exec(getHeader(event, "authorization"));
  return match ? match[1].trim() : "";
}

function contextIamToken(context = {}) {
  if (typeof context.token === "string") return context.token;
  if (typeof context.token?.access_token === "string") return context.token.access_token;
  return process.env.YDB_ACCESS_TOKEN_CREDENTIALS || "";
}

function isEnabled() {
  return process.env.EASY_CLEAN_API_ENABLED === "true" &&
    typeof process.env.EASY_ACCESS_TOKEN_SECRET === "string" &&
    Buffer.byteLength(process.env.EASY_ACCESS_TOKEN_SECRET, "utf8") >= 32;
}

export async function handleCleanRequest(event = {}, context = {}) {
  const method = getMethod(event);
  const path = getPath(event);
  const cors = getCors(event);
  if (!cors.ok) return response(403, { error: "origin_not_allowed" });
  if (method === "OPTIONS") return response(204, null, cors.headers);

  if (method === "GET" && path === "/health/live") {
    return response(200, { ok: true, service: "easy2-clean-backend" }, cors.headers);
  }

  if (method === "GET" && path === "/health/ready") {
    let client;
    try {
      client = await createYdbClient({
        connectionString: process.env.YDB_CONNECTION_STRING,
        token: contextIamToken(context)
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

  if (path.startsWith("/api/v1/") && !isEnabled()) {
    return response(503, { error: "clean_api_not_enabled" }, cors.headers);
  }

  const authRoutes = new Set([
    "POST /api/v1/auth/login",
    "POST /api/v1/auth/refresh",
    "POST /api/v1/auth/logout",
    "GET /api/v1/auth/me"
  ]);
  const workspaceRoutes = new Set([
    "GET /api/v1/workspace",
    "POST /api/v1/stores",
    "GET /api/v1/products",
    "POST /api/v1/products",
    "GET /api/v1/stock",
    "POST /api/v1/stock/movements",
    "GET /api/v1/sales",
    "POST /api/v1/sales",
    "POST /api/v1/sales/returns",
    "POST /api/v1/sales/returns/cancel",
    "GET /api/v1/finance",
    "POST /api/v1/expenses",
    "GET /api/v1/shifts",
    "GET /api/v1/shifts/report",
    "POST /api/v1/shifts/open",
    "POST /api/v1/shifts/close",
    "GET /api/v1/users",
    "POST /api/v1/users",
    "POST /api/v1/files/upload-policy",
    "POST /api/v1/files/download-urls",
    "POST /api/v1/products/photo"
  ]);
  const route = `${method} ${path}`;
  if (!authRoutes.has(route) && !workspaceRoutes.has(route)) {
    return response(404, { error: "not_found" }, cors.headers);
  }
  if (!["POST", "GET"].includes(method)) {
    return response(405, { error: "method_not_allowed" }, cors.headers);
  }

  let client;
  try {
    const body = method === "POST" ? parseBody(event) : {};
    client = await createYdbClient({
      connectionString: process.env.YDB_CONNECTION_STRING,
      token: contextIamToken(context)
    });
    const auth = createCleanAuthService(client.sql);

    if (method === "POST" && path === "/api/v1/auth/login") {
      if (typeof body.username !== "string" || typeof body.password !== "string") {
        return response(400, { error: "username_and_password_required" }, cors.headers);
      }
      return response(200, await auth.login(body.username, body.password), cors.headers);
    }

    if (method === "POST" && path === "/api/v1/auth/refresh") {
      if (typeof body.refreshToken !== "string") {
        return response(400, { error: "refresh_token_required" }, cors.headers);
      }
      return response(200, await auth.refresh(body.refreshToken), cors.headers);
    }

    if (method === "POST" && path === "/api/v1/auth/logout") {
      const principal = await auth.resolveAccessToken(bearerToken(event));
      await auth.logout(principal);
      return response(200, { ok: true }, cors.headers);
    }

    if (method === "GET" && path === "/api/v1/auth/me") {
      const principal = await auth.resolveAccessToken(bearerToken(event));
      return response(200, {
        user: principal.user,
        session: {
          orgId: principal.org,
          storeId: principal.store,
          role: principal.role,
          isSuperAdmin: principal.isSuperAdmin
        }
      }, cors.headers);
    }

    if (path.startsWith("/api/v1/auth/")) {
      return response(404, { error: "not_found" }, cors.headers);
    }

    const principal = await auth.resolveAccessToken(bearerToken(event));
    const workspace = createCleanWorkspaceService(client.sql);
    if (method === "GET" && path === "/api/v1/workspace") {
      return response(200, await workspace.getWorkspace(principal), cors.headers);
    }
    if (method === "POST" && path === "/api/v1/stores") {
      return response(201, await workspace.createStore(principal, body), cors.headers);
    }
    if (method === "GET" && path === "/api/v1/products") {
      const storeId = event.queryStringParameters?.storeId;
      return response(200, { products: await workspace.listProducts(principal, { storeId }) }, cors.headers);
    }
    if (method === "POST" && path === "/api/v1/products") {
      return response(201, await workspace.createProduct(principal, body), cors.headers);
    }
    if (method === "GET" && path === "/api/v1/stock") {
      const storeId = event.queryStringParameters?.storeId;
      return response(200, {
        items: await workspace.listStock(principal, { storeId })
      }, cors.headers);
    }
    if (method === "POST" && path === "/api/v1/stock/movements") {
      return response(201, await workspace.createStockMovement(principal, body), cors.headers);
    }
    if (method === "GET" && path === "/api/v1/sales") {
      const storeId = event.queryStringParameters?.storeId;
      const sales = createCleanSalesService(client.sql);
      return response(200, {
        sales: await sales.listSales(principal, { storeId })
      }, cors.headers);
    }
    if (method === "POST" && path === "/api/v1/sales") {
      const sales = createCleanSalesService(client.sql);
      return response(201, await sales.createSale(principal, body), cors.headers);
    }
    if (method === "POST" && path === "/api/v1/sales/returns") {
      const sales = createCleanSalesService(client.sql);
      return response(201, await sales.createReturn(principal, body), cors.headers);
    }
    if (method === "POST" && path === "/api/v1/sales/returns/cancel") {
      const sales = createCleanSalesService(client.sql);
      return response(200, await sales.cancelReturn(principal, body), cors.headers);
    }
    if (method === "GET" && path === "/api/v1/finance") {
      const storeId = event.queryStringParameters?.storeId;
      const finance = createCleanFinanceService(client.sql);
      return response(200, await finance.getSummary(principal, { storeId }), cors.headers);
    }
    if (method === "POST" && path === "/api/v1/expenses") {
      const finance = createCleanFinanceService(client.sql);
      return response(201, await finance.createExpense(principal, body), cors.headers);
    }

    const shifts = createCleanShiftsService(client.sql);
    if (method === "GET" && path === "/api/v1/shifts") {
      const storeId = event.queryStringParameters?.storeId;
      const limit = event.queryStringParameters?.limit;
      return response(200, {
        shifts: await shifts.listShifts(principal, { storeId, limit })
      }, cors.headers);
    }
    if (method === "GET" && path === "/api/v1/shifts/report") {
      const storeId = event.queryStringParameters?.storeId;
      const shiftId = event.queryStringParameters?.shiftId;
      return response(200, await shifts.getShiftReport(principal, { storeId, shiftId }), cors.headers);
    }
    if (method === "POST" && path === "/api/v1/shifts/open") {
      return response(201, await shifts.openShift(principal, body), cors.headers);
    }
    if (method === "POST" && path === "/api/v1/shifts/close") {
      return response(200, await shifts.closeShift(principal, body), cors.headers);
    }
    const files = createCleanFilesService(client.sql, {
      iamToken: contextIamToken(context),
      signerServiceAccountId: process.env.OBJECT_STORAGE_SIGNER_SERVICE_ACCOUNT_ID || "",
      bucket: process.env.ASSETS_BUCKET_NAME || ""
    });
    if (method === "POST" && path === "/api/v1/files/upload-policy") {
      return response(200, await files.createUploadPolicy(principal, body), cors.headers);
    }
    if (method === "POST" && path === "/api/v1/files/download-urls") {
      return response(200, await files.createDownloadUrls(principal, body), cors.headers);
    }
    if (method === "POST" && path === "/api/v1/products/photo") {
      return response(200, await files.linkProductPhoto(principal, body), cors.headers);
    }
    if (method === "GET" && path === "/api/v1/users") {
      return response(200, { users: await workspace.listUsers(principal) }, cors.headers);
    }
    if (method === "POST" && path === "/api/v1/users") {
      return response(201, await workspace.createUser(principal, body), cors.headers);
    }

    return response(404, { error: "not_found" }, cors.headers);
  } catch (error) {
    if (error instanceof CleanWorkspaceError ||
        error instanceof CleanSalesError ||
        error instanceof CleanFinanceError ||
        error instanceof CleanFilesError ||
        error instanceof CleanShiftsError) {
      return response(error.statusCode, { error: error.code }, cors.headers);
    }
    if (error instanceof CleanAuthenticationError) {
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
