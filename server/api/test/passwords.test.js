'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  hashPassword,
  verifyPassword,
  validateNewPassword
} = require('../src/auth/passwords');

test('new passwords require at least 12 chars and must not include username', () => {
  assert.throws(() => validateNewPassword('short', 'admin'), /12 символов/);
  assert.throws(() => validateNewPassword('some-admin-secret-123', 'admin'), /не должен содержать логин/);
  assert.doesNotThrow(() => validateNewPassword('Correct-Horse-Battery-42', 'admin'));
});

test('passwords are hashed with Argon2id and verified safely', async () => {
  const hash = await hashPassword('Correct-Horse-Battery-42', 'admin');
  assert.match(hash, /^\\$argon2id\\$/);
  assert.equal(await verifyPassword(hash, 'Correct-Horse-Battery-42'), true);
  assert.equal(await verifyPassword(hash, 'not-the-password'), false);
  assert.equal(await verifyPassword('not-a-hash', 'Correct-Horse-Battery-42'), false);
});
