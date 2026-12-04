import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual
} from "node:crypto";

const KEY_LENGTH = 64;
const DEFAULT_COST = 32768;
const DEFAULT_BLOCK_SIZE = 8;
const DEFAULT_PARALLELIZATION = 1;
const MAX_PASSWORD_LENGTH = 1024;

function scryptAsync(password, salt, keyLength, options) {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export function normalizeUsername(value) {
  if (typeof value !== "string") {
    throw new TypeError("Username must be a string.");
  }
  const username = value.normalize("NFKC").trim().toLocaleLowerCase("und");
  if (!username || username.length > 100) {
    throw new RangeError("Username must contain between 1 and 100 characters.");
  }
  return username;
}

export async function hashPassword(password) {
  if (typeof password !== "string" || password.length < 8 || password.length > MAX_PASSWORD_LENGTH) {
    throw new RangeError("Password must contain between 8 and 1024 characters.");
  }

  const salt = randomBytes(32);
  const options = {
    N: DEFAULT_COST,
    r: DEFAULT_BLOCK_SIZE,
    p: DEFAULT_PARALLELIZATION,
    maxmem: 128 * 1024 * 1024
  };
  const derived = await scryptAsync(password, salt, KEY_LENGTH, options);

  return [
    "scrypt",
    DEFAULT_COST,
    DEFAULT_BLOCK_SIZE,
    DEFAULT_PARALLELIZATION,
    salt.toString("base64url"),
    derived.toString("base64url")
  ].join("$");
}

export async function verifyPassword(password, encodedHash) {
  if (typeof password !== "string" || password.length > MAX_PASSWORD_LENGTH ||
      typeof encodedHash !== "string") {
    return false;
  }

  const parts = encodedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const [, nRaw, rRaw, pRaw, saltRaw, keyRaw] = parts;
  const N = Number(nRaw);
  const r = Number(rRaw);
  const p = Number(pRaw);
  if (!Number.isInteger(N) || N < 16384 || N > 131072 || (N & (N - 1)) !== 0 ||
      !Number.isInteger(r) || r !== 8 ||
      !Number.isInteger(p) || p < 1 || p > 2) {
    return false;
  }

  let salt;
  let expected;
  try {
    salt = Buffer.from(saltRaw, "base64url");
    expected = Buffer.from(keyRaw, "base64url");
  } catch {
    return false;
  }
  if (salt.length < 16 || salt.length > 64 || expected.length !== KEY_LENGTH) return false;

  try {
    const actual = await scryptAsync(password, salt, expected.length, {
      N,
      r,
      p,
      maxmem: 256 * 1024 * 1024
    });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
