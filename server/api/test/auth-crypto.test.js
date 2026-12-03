'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createOpaqueToken,
  hashOpaqueToken,
  hashIdentifier
} = require('../src/auth/crypto');

test('opaque tokens are random, URL-safe and hashable', () => {
  const first = createOpaqueToken(32);
  const second = createOpaqueToken(32);
  assert.match(first, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(first, second);
  assert.equal(hashOpaqueToken(first).length, 64);
  assert.notEqual(hashOpaqueToken(first), hashOpaqueToken(second));
});

test('token hashing rejects short or missing input', () => {
  assert.equal(hashOpaqueToken('short'), null);
  assert.equal(hashOpaqueToken(null), null);
});

test('identifier hashes are stable and secret-dependent', () => {
  const first = hashIdentifier('Admin', '0123456789abcdef0123456789abcdef');
  const same = hashIdentifier('admin', '0123456789abcdef0123456789abcdef');
  const different = hashIdentifier('admin', 'abcdef0123456789abcdef0123456789');
  assert.equal(first, same);
  assert.notEqual(first, different);
  assert.throws(() => hashIdentifier('admin', 'short'), /32 characters/);
});
