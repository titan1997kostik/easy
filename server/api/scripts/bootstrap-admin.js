'use strict';

require('dotenv').config();

const crypto = require('node:crypto');
const { loadConfig } = require('../src/config');
const { createPool } = require('../src/db/pool');
const { hashPassword } = require('../src/auth/passwords');

function required(name) {
  const value = String(process.env[name] || '').trim();
  if (!value) throw new Error('Missing required one-time bootstrap variable: ' + name);
  return value;
}

function requiredSecret(name) {
  const value = String(process.env[name] || '');
  if (!value) throw new Error('Missing required one-time bootstrap variable: ' + name);
  return value;
}

async function main() {
  const username = required('BOOTSTRAP_ADMIN_USERNAME');
  const displayName = required('BOOTSTRAP_ADMIN_NAME');
  const password = requiredSecret('BOOTSTRAP_ADMIN_PASSWORD');
  const organizationId = String(process.env.BOOTSTRAP_ADMIN_ORG_ID || 'mine').trim();
  const adminId = String(process.env.BOOTSTRAP_ADMIN_ID || ('super_' + crypto.randomUUID())).trim();

  if (username.length > 100 || displayName.length > 120 || organizationId.length > 100) {
    throw new Error('Bootstrap fields exceed allowed length.');
  }

  const passwordHash = await hashPassword(password, username);
  const config = loadConfig();
  const pool = createPool(config);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const existingAdmin = await client.query(
      'SELECT 1 FROM users WHERE is_super_admin = TRUE LIMIT 1'
    );
    if (existingAdmin.rowCount) {
      throw new Error('A super-admin already exists; bootstrap is disabled.');
    }

    await client.query(
      'INSERT INTO organizations(id, name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING',
      [organizationId, 'Основная организация']
    );

    await client.query(
      'INSERT INTO users(' +
        'id, username, display_name, role, organization_id, is_super_admin, is_active, ' +
        'password_hash, password_reset_required, created_at_ms, updated_at_ms' +
      ') VALUES ($1, $2, $3, $4, $5, TRUE, TRUE, $6, FALSE, $7, $7)',
      [adminId, username, displayName, 'admin', organizationId, passwordHash, Date.now()]
    );

    await client.query('COMMIT');
    console.log('Initial super-admin created. User ID:', adminId);
    console.log('Remove BOOTSTRAP_ADMIN_PASSWORD and other bootstrap variables from the execution environment.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
    process.env.BOOTSTRAP_ADMIN_PASSWORD = '';
  }
}

main().catch((error) => {
  // Do not print secrets or database connection strings.
  console.error('Initial admin bootstrap failed:', error.message);
  process.exitCode = 1;
});
