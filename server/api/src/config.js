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
  const authHashSecret = required('AUTH_HASH_SECRET');

  if (appOrigins.length === 0) throw new Error('APP_ORIGINS must contain at least one origin');
  if (authHashSecret.length < 32) throw new Error('AUTH_HASH_SECRET must be at least 32 characters');
  if (isProduction && process.env.DATABASE_SSL !== 'true') {
    throw new Error('DATABASE_SSL=true is required in production');
  }

  const cookieSecure = process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE === 'true'
    : isProduction;
  const cookieSameSite = String(process.env.COOKIE_SAME_SITE || 'lax').toLowerCase();
  if (!['lax', 'strict', 'none'].includes(cookieSameSite)) {
    throw new Error('COOKIE_SAME_SITE must be lax, strict or none');
  }
  if (cookieSameSite === 'none' && !cookieSecure) {
    throw new Error('COOKIE_SECURE=true is required when COOKIE_SAME_SITE=none');
  }
  if (isProduction && !cookieSecure) {
    throw new Error('COOKIE_SECURE=true is required in production');
  }

  const accessTokenTtlSeconds = Number(process.env.ACCESS_TOKEN_TTL_SECONDS || 900);
  const refreshTokenTtlDays = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30);
  const loginAttemptWindowMinutes = Number(process.env.LOGIN_ATTEMPT_WINDOW_MINUTES || 15);
  const loginAttemptLimit = Number(process.env.LOGIN_ATTEMPT_LIMIT || 12);

  if (!Number.isInteger(accessTokenTtlSeconds) || accessTokenTtlSeconds < 60 || accessTokenTtlSeconds > 3600) {
    throw new Error('ACCESS_TOKEN_TTL_SECONDS must be between 60 and 3600');
  }
  if (!Number.isInteger(refreshTokenTtlDays) || refreshTokenTtlDays < 1 || refreshTokenTtlDays > 90) {
    throw new Error('REFRESH_TOKEN_TTL_DAYS must be between 1 and 90');
  }
  if (!Number.isInteger(loginAttemptWindowMinutes) || loginAttemptWindowMinutes < 1 || loginAttemptWindowMinutes > 1440) {
    throw new Error('LOGIN_ATTEMPT_WINDOW_MINUTES must be between 1 and 1440');
  }
  if (!Number.isInteger(loginAttemptLimit) || loginAttemptLimit < 3 || loginAttemptLimit > 100) {
    throw new Error('LOGIN_ATTEMPT_LIMIT must be between 3 and 100');
  }

  return {
    port: Number(process.env.PORT || 8080),
    databaseUrl,
    databaseSsl: process.env.DATABASE_SSL === 'true',
    appOrigins,
    authHashSecret,
    cookieName: String(process.env.REFRESH_COOKIE_NAME || 'easy_refresh').trim(),
    cookieDomain: String(process.env.COOKIE_DOMAIN || '').trim() || undefined,
    cookieSameSite,
    cookieSecure,
    accessTokenTtlSeconds,
    refreshTokenTtlDays,
    loginAttemptWindowMinutes,
    loginAttemptLimit,
    nodeEnv: process.env.NODE_ENV || 'development'
  };
}

module.exports = { loadConfig };
