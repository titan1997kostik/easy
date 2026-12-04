import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPool } from "./pool.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(HERE, "../../migrations");

async function applyMigrations(pool) {
  await pool.query("CREATE SCHEMA IF NOT EXISTS easy2");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS easy2.schema_migrations (
      migration_id TEXT PRIMARY KEY,
      checksum_sha256 CHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const files = (await readdir(MIGRATIONS_DIR))
    .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/u.test(name))
    .sort();

  for (const file of files) {
    const sql = await readFile(join(MIGRATIONS_DIR, file), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      const existing = await client.query(
        "SELECT checksum_sha256 FROM easy2.schema_migrations WHERE migration_id = $1 FOR UPDATE",
        [file]
      );
      if (existing.rowCount > 0) {
        if (existing.rows[0].checksum_sha256 !== checksum) {
          throw new Error(`Applied migration ${file} has changed; create a new migration instead.`);
        }
        await client.query("COMMIT");
        continue;
      }

      await client.query(sql);
      await client.query(
        "INSERT INTO easy2.schema_migrations (migration_id, checksum_sha256) VALUES ($1, $2)",
        [file, checksum]
      );
      await client.query("COMMIT");
      process.stdout.write(`Applied ${file}\n`);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
}

const pool = createPool();
try {
  await applyMigrations(pool);
} catch (error) {
  process.stderr.write(`Migration failed: ${error.message}\n`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
