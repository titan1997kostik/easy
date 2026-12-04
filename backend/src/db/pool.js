import { readFileSync } from "node:fs";
import { Pool } from "pg";

export function createPool(env = process.env) {
  const connectionString = String(env.DATABASE_URL || "").trim();
  if (!connectionString) {
    throw new Error("DATABASE_URL is required.");
  }

  const max = Number(env.PG_POOL_MAX || 10);
  if (!Number.isInteger(max) || max < 1 || max > 50) {
    throw new RangeError("PG_POOL_MAX must be an integer between 1 and 50.");
  }

  let ssl = false;
  const caFile = String(env.PGSSL_CA_FILE || "").trim();
  if (caFile) {
    ssl = {
      ca: readFileSync(caFile, "utf8"),
      rejectUnauthorized: true
    };
  } else if (env.NODE_ENV === "production") {
    throw new Error("PGSSL_CA_FILE is required in production; TLS certificate verification must stay enabled.");
  }

  return new Pool({
    connectionString,
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: "easy-v2-backend",
    ssl
  });
}
