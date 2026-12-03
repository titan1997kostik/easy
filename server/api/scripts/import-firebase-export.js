'use strict';

require('dotenv').config();

const fs = require('node:fs');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const {
  sanitizeFirebaseExport,
  findMissingRoots,
  findMissingOptionalRoots,
  summarizeFirebaseExport,
  toStagingEntries
} = require('./lib/firebase-export');

function parseArgs(args) {
  const write = args.includes('--write');
  const allowMissingRoots = args.includes('--allow-missing-roots');
  const file = args.find((arg) => !arg.startsWith('--'));
  if (!file) throw new Error('Укажите путь к свежему Firebase JSON export.');
  return { file, write, allowMissingRoots };
}

function poolOptions() {
  const ssl = process.env.DATABASE_SSL === 'true'
    ? {
        ca: process.env.DATABASE_SSL_CA_B64
          ? Buffer.from(process.env.DATABASE_SSL_CA_B64, 'base64').toString('utf8')
          : undefined,
        rejectUnauthorized: true
      }
    : false;

  if (process.env.NODE_ENV === 'production' && !ssl) {
    throw new Error('DATABASE_SSL=true обязателен для production.');
  }
  if (!process.env.DATABASE_URL) throw new Error('Не задан DATABASE_URL.');
  return {
    connectionString: process.env.DATABASE_URL,
    ssl,
    max: 2,
    connectionTimeoutMillis: 10000
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const raw = fs.readFileSync(args.file);
  const rawHash = crypto.createHash('sha256').update(raw).digest('hex');
  const jsonText = raw.toString('utf8').replace(/^\uFEFF/, '');
  const source = JSON.parse(jsonText);
  const { sanitized, removedPasswordFields, removedTransientRoots } = sanitizeFirebaseExport(source);
  const missingRoots = findMissingRoots(sanitized);
  const missingOptionalRoots = findMissingOptionalRoots(sanitized);
  const rootSummary = summarizeFirebaseExport(sanitized);

  const report = {
    mode: args.write ? 'write-to-staging' : 'dry-run',
    sourceSha256: rawHash,
    rootCount: Object.keys(sanitized).length,
    missingRequiredRoots: missingRoots,
    missingOptionalRoots,
    removedTransientRoots,
    removedPasswordFields,
    roots: rootSummary
  };

  if (missingRoots.length && !args.allowMissingRoots) {
    console.log(JSON.stringify(report, null, 2));
    throw new Error(
      'Экспорт неполный: отсутствуют обязательные корни. Обновите export или явно передайте --allow-missing-roots после проверки.'
    );
  }

  if (!args.write) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  const pool = new Pool(poolOptions());
  const client = await pool.connect();
  const batchId = crypto.randomUUID();

  try {
    await client.query('BEGIN');

    const duplicate = await client.query(
      'SELECT id FROM firebase_import_batches WHERE source_export_sha256 = $1 AND status = $2 LIMIT 1',
      [rawHash, 'completed']
    );
    if (duplicate.rowCount) {
      throw new Error('Этот файл уже был успешно загружен в staging. Повторная запись остановлена.');
    }

    await client.query(
      'INSERT INTO firebase_import_batches(id, source_export_sha256, status, summary) ' +
      'VALUES ($1, $2, $3, $4::jsonb)',
      [batchId, rawHash, 'running', JSON.stringify({
        rootCount: Object.keys(sanitized).length,
        missingRoots,
        missingOptionalRoots,
        removedTransientRoots,
        removedPasswordFields
      })]
    );

    let stagedRows = 0;
    for (const [root, value] of Object.entries(sanitized)) {
      const entries = toStagingEntries(value);

      for (const [sourceKey, record] of entries) {
        const payload = JSON.stringify(record);
        const payloadHash = crypto.createHash('sha256').update(payload).digest('hex');
        await client.query(
          'INSERT INTO firebase_import_rows(batch_id, source_root, source_key, payload, source_payload_sha256) ' +
          'VALUES ($1, $2, $3, $4::jsonb, $5)',
          [batchId, root, String(sourceKey), payload, payloadHash]
        );
        stagedRows += 1;
      }
    }

    await client.query(
      "UPDATE firebase_import_batches SET status = 'completed', completed_at = NOW() WHERE id = $1",
      [batchId]
    );
    await client.query('COMMIT');

    console.log(JSON.stringify({
      ...report,
      batchId,
      stagedRoots: Object.keys(sanitized).length,
      stagedRows,
      passwordsCopied: 0,
      status: 'completed'
    }, null, 2));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  // Do not print source records, usernames, passwords or database connection strings.
  console.error('Firebase import stopped:', error.message);
  process.exitCode = 1;
});
