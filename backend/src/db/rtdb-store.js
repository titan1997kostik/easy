import { randomBytes } from "node:crypto";
import { normalizeFirebasePath, splitFirebasePath } from "../lib/firebase-path.js";
import { PushIdGenerator } from "../lib/push-id.js";

const MAX_ENTITY_BYTES = 512 * 1024;
const ROOT_SCOPE = "";

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function readAt(value, segments) {
  let cursor = value;
  for (const segment of segments) {
    if (cursor === null || typeof cursor !== "object" ||
        !Object.prototype.hasOwnProperty.call(cursor, segment)) return undefined;
    cursor = cursor[segment];
  }
  return cursor;
}

function writeAt(value, segments, nextValue) {
  if (segments.length === 0) return clone(nextValue);
  const result = isRecord(value) || Array.isArray(value) ? clone(value) : {};
  let cursor = result;
  for (let index = 0; index < segments.length - 1; index += 1) {
    const key = segments[index];
    if (!isRecord(cursor[key]) && !Array.isArray(cursor[key])) cursor[key] = {};
    cursor = cursor[key];
  }
  const leaf = segments.at(-1);
  if (nextValue === null || nextValue === undefined) delete cursor[leaf];
  else cursor[leaf] = clone(nextValue);
  return result;
}

function applyUpdate(value, patch) {
  if (!isRecord(patch)) throw new TypeError("Firebase update value must be an object.");
  let result = isRecord(value) ? clone(value) : {};
  for (const [key, next] of Object.entries(patch)) {
    const relativePath = normalizeFirebasePath(key);
    if (!relativePath) throw new TypeError("Update keys must not be empty.");
    result = writeAt(result, relativePath.split("/"), next);
  }
  return result;
}

let lastEventTime = -1;
let lastEventSuffix = 0n;

function makeEventId() {
  const now = Date.now();
  if (now > lastEventTime) {
    lastEventTime = now;
    lastEventSuffix = BigInt(`0x${randomBytes(8).toString("hex")}`);
  } else {
    lastEventSuffix += 1n;
    if (lastEventSuffix > 0xffffffffffffffffn) {
      lastEventTime += 1;
      lastEventSuffix = 0n;
    }
  }
  return String(lastEventTime).padStart(13, "0") +
    lastEventSuffix.toString(16).padStart(16, "0");
}

function serializePayload(value) {
  const json = JSON.stringify(value);
  if (typeof json !== "string" || Buffer.byteLength(json, "utf8") > MAX_ENTITY_BYTES) {
    throw new RangeError("A single Firebase entity exceeds the 512 KiB compatibility limit.");
  }
  return json;
}

function parsePayload(value) {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error("Stored YDB entity contains invalid JSON.");
  }
}

async function selectScope(executor, root, scopeKey) {
  const [rows] = await executor`SELECT payload, revision
    FROM easy_entities WHERE root = ${root} AND scope_key = ${scopeKey};`;
  return rows?.[0] ?? null;
}

async function appendChange(executor, { root, scopeKey, path, type, revision }) {
  const eventId = makeEventId();
  await executor`UPSERT INTO easy_change_events
    (root, scope_key, event_id, path, change_type, revision, created_at)
    VALUES (${root}, ${scopeKey}, ${eventId}, ${path}, ${type},
      ${revision}, CurrentUtcTimestamp());`;
  await executor`UPSERT INTO easy_root_change_events
    (root, event_id, scope_key, path, change_type, revision, created_at)
    VALUES (${root}, ${eventId}, ${scopeKey}, ${path}, ${type},
      ${revision}, CurrentUtcTimestamp());`;
}

export class YdbRtdbStore {
  #sql;
  #pushIds;

  constructor(sql, { pushIdGenerator = new PushIdGenerator() } = {}) {
    if (typeof sql !== "function") throw new TypeError("A YDB query client is required.");
    this.#sql = sql;
    this.#pushIds = pushIdGenerator;
  }

  async get(inputPath) {
    const { root, segments } = splitFirebasePath(inputPath);
    if (segments.length === 0) {
      const [rows] = await this.#sql`SELECT scope_key, payload
        FROM easy_entities WHERE root = ${root};`;
      const rootRow = (rows ?? []).find((row) => row.scope_key === ROOT_SCOPE);
      if (rootRow) return parsePayload(rootRow.payload);
      const result = {};
      for (const row of rows ?? []) result[row.scope_key] = parsePayload(row.payload);
      return result;
    }

    const row = await selectScope(this.#sql, root, segments[0]);
    if (!row) return null;
    const value = readAt(parsePayload(row.payload), segments.slice(1));
    return value === undefined ? null : clone(value);
  }

  async set(inputPath, value) {
    const { root, segments } = splitFirebasePath(inputPath);
    if (value === null || value === undefined) return this.remove(inputPath);

    if (segments.length === 0) {
      const entries = isRecord(value) ? Object.entries(value) : null;
      await this.#sql.begin(async (tx) => {
        await tx`DELETE FROM easy_entities WHERE root = ${root};`;
        if (entries) {
          for (const [scopeKey, payload] of entries) {
            const path = normalizeFirebasePath(`${root}/${scopeKey}`);
            if (path.split("/").length !== 2) {
              throw new TypeError("Firebase root child keys must be a single path segment.");
            }
            const json = serializePayload(payload);
            await tx`UPSERT INTO easy_entities
              (root, scope_key, payload, revision, updated_at)
              VALUES (${root}, ${scopeKey}, ${json}, 1, CurrentUtcTimestamp());`;
            await appendChange(tx, {
              root, scopeKey, path: `${root}/${scopeKey}`, type: "set", revision: 1
            });
          }
        } else {
          const json = serializePayload(value);
          await tx`UPSERT INTO easy_entities
            (root, scope_key, payload, revision, updated_at)
            VALUES (${root}, ${ROOT_SCOPE}, ${json}, 1, CurrentUtcTimestamp());`;
          await appendChange(tx, {
            root, scopeKey: ROOT_SCOPE, path: root, type: "set", revision: 1
          });
        }
        await appendChange(tx, {
          root,
          scopeKey: ROOT_SCOPE,
          path: root,
          type: "set",
          revision: 1
        });
      });
      return;
    }

    await this.#mutateScope(root, segments[0], (current) =>
      writeAt(current, segments.slice(1), value), inputPath, "set");
  }

  async update(inputPath, patch) {
    if (!isRecord(patch)) throw new TypeError("Firebase update value must be an object.");
    const { root, segments } = splitFirebasePath(inputPath);
    if (segments.length === 0) {
      const grouped = new Map();
      for (const [child, value] of Object.entries(patch)) {
        const relativePath = normalizeFirebasePath(child);
        if (!relativePath) throw new TypeError("Update keys must not be empty.");
        const parts = relativePath.split("/");
        const scopeKey = parts.shift();
        if (!grouped.has(scopeKey)) grouped.set(scopeKey, []);
        grouped.get(scopeKey).push({ path: parts, value });
      }

      await this.#sql.begin(async (tx) => {
        for (const [scopeKey, operations] of grouped) {
          const row = await selectScope(tx, root, scopeKey);
          let next = row ? parsePayload(row.payload) : {};
          for (const operation of operations) {
            next = writeAt(next, operation.path, operation.value);
          }
          const revision = row ? Number(row.revision) + 1 : 1;
          if (next === null || next === undefined) {
            await tx`DELETE FROM easy_entities
              WHERE root = ${root} AND scope_key = ${scopeKey};`;
          } else {
            const json = serializePayload(next);
            await tx`UPSERT INTO easy_entities
              (root, scope_key, payload, revision, updated_at)
              VALUES (${root}, ${scopeKey}, ${json}, ${revision},
                CurrentUtcTimestamp());`;
          }
          await appendChange(tx, {
            root,
            scopeKey,
            path: `${root}/${scopeKey}`,
            type: "update",
            revision
          });
        }
      });
      return;
    }
    await this.#mutateScope(root, segments[0],
      (current) => writeAt(current, segments.slice(1), applyUpdate(
        readAt(current, segments.slice(1)), patch
      )),
      inputPath, "update");
  }

  async remove(inputPath) {
    const { root, segments } = splitFirebasePath(inputPath);
    if (segments.length === 0) {
      await this.#sql.begin(async (tx) => {
        await tx`DELETE FROM easy_entities WHERE root = ${root};`;
        await appendChange(tx, {
          root, scopeKey: ROOT_SCOPE, path: root, type: "remove", revision: 0
        });
      });
      return;
    }

    if (segments.length === 1) {
      await this.#sql.begin(async (tx) => {
        const row = await selectScope(tx, root, segments[0]);
        const revision = row ? Number(row.revision) + 1 : 1;
        await tx`DELETE FROM easy_entities
          WHERE root = ${root} AND scope_key = ${segments[0]};`;
        await appendChange(tx, {
          root, scopeKey: segments[0], path: inputPath, type: "remove", revision
        });
      });
      return;
    }

    await this.#mutateScope(root, segments[0],
      (current) => writeAt(current, segments.slice(1), null), inputPath, "remove");
  }

  async push(inputPath, value) {
    const basePath = normalizeFirebasePath(inputPath);
    if (!basePath) throw new TypeError("A Firebase root is required for push().");
    const key = this.#pushIds.next();
    await this.set(`${basePath}/${key}`, value);
    return key;
  }

  async changesSince(inputPath, cursor = "", limit = 100) {
    const { root, segments } = splitFirebasePath(inputPath);
    const boundedLimit = Math.max(1, Math.min(500, Number(limit) || 100));
    if (segments.length === 0) {
      const [rows] = await this.#sql`SELECT event_id, scope_key, path,
        change_type, revision, created_at
        FROM easy_root_change_events
        WHERE root = ${root} AND event_id > ${String(cursor)}
        ORDER BY event_id
        LIMIT ${boundedLimit};`;
      return rows ?? [];
    }
    const scopeKey = segments[0];
    const [rows] = await this.#sql`SELECT event_id, path, change_type, revision, created_at
      FROM easy_change_events
      WHERE root = ${root} AND scope_key = ${scopeKey}
        AND event_id > ${String(cursor)}
      ORDER BY event_id
      LIMIT ${boundedLimit};`;
    return rows ?? [];
  }

  async #mutateScope(root, scopeKey, mutate, path, type) {
    await this.#sql.begin(async (tx) => {
      const row = await selectScope(tx, root, scopeKey);
      const current = row ? parsePayload(row.payload) : {};
      const next = mutate(current);
      const revision = row ? Number(row.revision) + 1 : 1;
      if (next === null || next === undefined) {
        await tx`DELETE FROM easy_entities
          WHERE root = ${root} AND scope_key = ${scopeKey};`;
      } else {
        const json = serializePayload(next);
        await tx`UPSERT INTO easy_entities
          (root, scope_key, payload, revision, updated_at)
          VALUES (${root}, ${scopeKey}, ${json}, ${revision},
            CurrentUtcTimestamp());`;
      }
      await appendChange(tx, { root, scopeKey, path, type, revision });
    });
  }
}

export const rtdbJson = Object.freeze({ readAt, writeAt, applyUpdate, makeEventId });
