import { createYdbClient } from "./db/ydb.js";

const commonHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer"
};

function getRequestPath(event) {
  const rawPath = event?.rawPath || event?.path || event?.url || "/";
  try {
    return new URL(rawPath, "https://easy.invalid").pathname;
  } catch {
    return "/";
  }
}

function response(statusCode, body) {
  return {
    statusCode,
    headers: commonHeaders,
    isBase64Encoded: false,
    body: JSON.stringify(body)
  };
}

export async function handleRequest(event = {}, context = {}) {
  const method = String(
    event.httpMethod || event.requestContext?.http?.method || "GET"
  ).toUpperCase();
  const path = getRequestPath(event);

  if (method === "GET" && path === "/health/live") {
    return response(200, { ok: true, service: "easy-v2-backend" });
  }

  if (method === "GET" && path === "/health/ready") {
    let client;
    try {
      client = await createYdbClient({
        connectionString: process.env.YDB_CONNECTION_STRING,
        token: context.token || process.env.YDB_ACCESS_TOKEN_CREDENTIALS
      });
      const [rows] = await client.sql`SELECT 1 AS ready;`;
      const ready = Number(rows?.[0]?.ready) === 1;
      return response(ready ? 200 : 503, {
        ok: ready,
        database: ready ? "ready" : "unavailable"
      });
    } catch {
      return response(503, { ok: false, database: "unavailable" });
    } finally {
      client?.close();
    }
  }

  return response(404, { error: "not_found" });
}
