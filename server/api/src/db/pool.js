'use strict';

const { Pool } = require('pg');

function createPool(config) {
  const ssl = config.databaseSsl
    ? {
        ca: process.env.DATABASE_SSL_CA_B64
          ? Buffer.from(process.env.DATABASE_SSL_CA_B64, 'base64').toString('utf8')
          : undefined,
        rejectUnauthorized: true
      }
    : false;

  return new Pool({
    connectionString: config.databaseUrl,
    ssl,
    max: Number(process.env.DB_POOL_MAX || 8),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    application_name: 'easy-yandex-api'
  });
}

module.exports = { createPool };
