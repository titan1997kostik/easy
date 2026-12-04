import { randomBytes } from "node:crypto";

const PUSH_CHARS = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
const RANDOM_LENGTH = 12;
const TIME_LENGTH = 8;
const MAX_PUSH_TIME = (2 ** 48) - 1;

export class PushIdGenerator {
  #lastPushTime = -1;
  #lastRandomChars = new Array(RANDOM_LENGTH).fill(0);
  #now;
  #randomBytes;

  constructor({ now = Date.now, randomBytesFn = randomBytes } = {}) {
    this.#now = now;
    this.#randomBytes = randomBytesFn;
  }

  next() {
    const now = Number(this.#now());
    if (!Number.isSafeInteger(now) || now < 0 || now > MAX_PUSH_TIME) {
      throw new RangeError("Push ID timestamp is out of range.");
    }

    const duplicateTime = now === this.#lastPushTime;
    this.#lastPushTime = now;

    let time = now;
    const timeChars = new Array(TIME_LENGTH);
    for (let i = TIME_LENGTH - 1; i >= 0; i -= 1) {
      timeChars[i] = PUSH_CHARS[time % 64];
      time = Math.floor(time / 64);
    }

    if (!duplicateTime) {
      const bytes = this.#randomBytes(RANDOM_LENGTH);
      if (!Buffer.isBuffer(bytes) || bytes.length < RANDOM_LENGTH) {
        throw new TypeError("randomBytesFn must return at least 12 bytes.");
      }
      this.#lastRandomChars = Array.from(bytes.subarray(0, RANDOM_LENGTH), (byte) => byte & 63);
    } else {
      let i = RANDOM_LENGTH - 1;
      while (i >= 0 && this.#lastRandomChars[i] === 63) {
        this.#lastRandomChars[i] = 0;
        i -= 1;
      }
      if (i < 0) {
        throw new Error("Push ID random suffix overflow; retry with a later timestamp.");
      }
      this.#lastRandomChars[i] += 1;
    }

    return timeChars.join("") +
      this.#lastRandomChars.map((value) => PUSH_CHARS[value]).join("");
  }
}

const defaultGenerator = new PushIdGenerator();

export function createPushId() {
  return defaultGenerator.next();
}
