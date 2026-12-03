'use strict';

require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const { loadConfig } = require('../src/config');
const { createPool } = require('../src/db/pool');

async function main() {
  const config = loadConfig();
  const pool = createPool(config);
  const migrationsDir = path.join(__dirname, '..', 'migrations');

  try {
    await pool.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (' +
      'version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())'
    );

    const files = fs.readdirSync(migrationsDir)
      .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/i.test(name))
      .sort();

    for (const file of files) {
      const already = await pool.query('SELECT 1 FROM schema_migrations WHERE version = $1', [file]);
      if (already.rowCount) continue;

      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations(version) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log('Applied migration:', file);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Database migration failed:', error.message);
  process.exitCode = 1;
});
