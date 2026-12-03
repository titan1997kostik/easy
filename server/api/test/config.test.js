'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../src/config');

function withEnv(overrides, callback) {
  const snapshot = { ...process.env };
  try {
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    return callback();
  } finally {
    for (const key of Object.keys(process.env)) {
      if (!(key in snapshot)) delete process.env[key];
    }
    Object.assign(process.env, snapshot);
  }
}

test('loadConfig requires DATABASE_URL', () => {
  withEnv({
    DATABASE_URL: undefined,
    APP_ORIGINS: 'https://example.test',
    AUTH_HASH_SECRET: '0123456789abcdef0123456789abcdef',
    NODE_ENV: 'test'
  }, () => {
    assert.throws(() => loadConfig(), /DATABASE_URL/);
  });
});

test('loadConfig rejects production without TLS verification enabled', () => {
  withEnv({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://localhost/easy',
    APP_ORIGINS: 'https://example.test',
    AUTH_HASH_SECRET: '0123456789abcdef0123456789abcdef',
    DATABASE_SSL: undefined
  }, () => {
    assert.throws(() => loadConfig(), /DATABASE_SSL=true/);
  });
});
