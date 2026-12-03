'use strict';

function required(name) {
  const value = String(process.env[name] || '').trim();
  if (!value) throw new Error('Missing required environment variable: ' + name);
  return value;
}

function loadConfig() {
  const isProduction = process.env.NODE_ENV === 'production';
  const databaseUrl = required('DATABASE_URL');
  const appOrigins = required('APP_ORIGINS').split(',').map((value) => value.trim()).filter(Boolean);
  if (isProduction && process.env.DATABASE_SSL !== 'true') {
    throw new Error('DATABASE_SSL=true is required in production');
  }

  return {
    port: Number(process.env.PORT || 8080),
    databaseUrl,
    databaseSsl: process.env.DATABASE_SSL === 'true',
    appOrigins,
    nodeEnv: process.env.NODE_ENV || 'development'
  };
}

module.exports = { loadConfig };
