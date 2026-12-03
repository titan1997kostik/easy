'use strict';

const crypto = require('node:crypto');
const argon2 = require('argon2');

const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 200;

function validateNewPassword(password, username) {
  if (typeof password !== 'string') throw new TypeError('Пароль должен быть строкой.');
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error('Новый пароль должен содержать не менее 12 символов.');
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new Error('Новый пароль слишком длинный.');
  }
  if (username && password.toLowerCase().includes(String(username).toLowerCase())) {
    throw new Error('Пароль не должен содержать логин.');
  }
}

async function hashPassword(password, username) {
  validateNewPassword(password, username);
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
    hashLength: 32,
    salt: crypto.randomBytes(16)
  });
}

async function verifyPassword(hash, password) {
  if (typeof hash !== 'string' || !hash.startsWith('$argon2id$') ||
      typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) {
    return false;
  }
  try {
    return await argon2.verify(hash, password);
  } catch (_error) {
    return false;
  }
}

async function createDummyPasswordHash() {
  const randomSecret = crypto.randomBytes(32).toString('base64url');
  return argon2.hash(randomSecret, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
    hashLength: 32,
    salt: crypto.randomBytes(16)
  });
}

module.exports = {
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  validateNewPassword,
  hashPassword,
  verifyPassword,
  createDummyPasswordHash
};
