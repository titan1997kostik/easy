'use strict';

require('dotenv').config();

const { loadConfig } = require('./config');
const { createPool } = require('./db/pool');
const { buildApp } = require('./app');

async function main() {
  const config = loadConfig();
  const pool = createPool(config);
  const app = await buildApp({ pool, config });

  app.addHook('onClose', async () => {
    await pool.end();
  });

  try {
    await app.listen({ host: '0.0.0.0', port: config.port });
  } catch (error) {
    app.log.error(error);
    await pool.end();
    process.exitCode = 1;
  }
}

main().catch((error) => {
  // Do not log environment values or connection strings.
  console.error('EASY API failed to start:', error.message);
  process.exitCode = 1;
});
