import { createServer } from "node:http";
import { createPool } from "./db/pool.js";

const port = Number(process.env.PORT || 8080);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new RangeError("PORT must be a valid TCP port.");
}

const pool = createPool();

const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", "http://localhost");

  if (request.method === "GET" && url.pathname === "/health/live") {
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    response.end(JSON.stringify({ ok: true, service: "easy-v2-backend" }));
    return;
  }

  if (request.method === "GET" && url.pathname === "/health/ready") {
    try {
      await pool.query("SELECT 1");
      const schema = await pool.query("SELECT to_regclass('easy2.rtdb_roots') IS NOT NULL AS ready");
      const ready = schema.rows[0]?.ready === true;
      response.writeHead(ready ? 200 : 503, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      });
      response.end(JSON.stringify({ ok: ready, database: ready ? "ready" : "schema_missing" }));
    } catch {
      response.writeHead(503, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(JSON.stringify({ ok: false, database: "unavailable" }));
    }
    return;
  }

  response.writeHead(404, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify({ error: "not_found" }));
});

server.listen(port, "0.0.0.0", () => {
  process.stdout.write(`Easy 2.0 backend health service listening on port ${port}\n`);
});

async function shutdown(signal) {
  process.stdout.write(`Received ${signal}; shutting down.\n`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
