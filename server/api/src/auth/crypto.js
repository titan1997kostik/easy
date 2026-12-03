'use strict';

const crypto = require('node:crypto');

function createOpaqueToken(bytes = 32) {
  if (!Number.isInteger(bytes) || bytes < 32 || bytes > 128) {
    throw new RangeError('Token size must be between 32 and 128 bytes');
  }
  return crypto.randomBytes(bytes).toString('base64url');
}

function hashOpaqueToken(token) {
  if (typeof token !== 'string' || token.length < 32) return null;
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function hashIdentifier(value, secret) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('AUTH_HASH_SECRET must be at least 32 characters');
  }
  return crypto.createHmac('sha256', secret)
    .update(String(value || '').trim().toLowerCase(), 'utf8')
    .digest('hex');
}

module.exports = { createOpaqueToken, hashOpaqueToken, hashIdentifier };
