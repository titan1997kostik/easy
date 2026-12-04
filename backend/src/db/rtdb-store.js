import { createHash } from "node:crypto";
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

function isEmptyContainer(value) {
  return (isRecord(value) && Object.keys(value).length === 0) ||
    (Array.isArray(value) && value.length === 0);
}

function normalizeFirebaseValue(value) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    const result = value.map((item) => normalizeFirebaseValue(item));
    return result.length ? result : null;
  }
  if (isRecord(value)) {
    const result = {};
    for (const [key, child] of Object.entries(value)) {
      const normalized = normalizeFirebaseValue(child);
      if (normalized !== null) result[key] = normalized;
    }
    return Object.keys(result).length ? result : null;
  }
  return value;
}

function writeAt(value, segments, nextValue) {
  const normalizedNext = normalizeFirebaseValue(nextValue);
  if (segments.length === 0) return clone(normalizedNext);
  const result = isRecord(value) || Array.isArray(value) ? clone(value) : {};
  const ancestors = [];
  let cursor = result;
  for (let index = 0; index < segments.length - 1; index += 1) {
    const key = segments[index];
    if (!cursor[key] || typeof cursor[key] !== "object") cursor[key] = {};
    ancestors.push({ parent: cursor, key });
    cursor = cursor[key];
  }
  const leaf = segments.at(-1);
  if (normalizedNext === null || isEmptyContainer(normalizedNext)) delete cursor[leaf];
  else cursor[leaf] = clone(normalizedNext);

  for (let index = ancestors.length - 1; index >= 0; index -= 1) {
    const { parent, key } = ancestors[index];
    if (isEmptyContainer(parent[key])) delete parent[key];
    else break;
  }
  return isEmptyContainer(result) ? null : result;
}

function normalizeUpdatePaths(paths) {
  const normalized = paths.map((path) => {
    const value = normalizeFirebasePath(path);
    if (!value) throw new TypeError("Update keys must not be empty.");
    return value.split("/");
  });
  for (let first = 0; first < normalized.length; first += 1) {
    for (let second = first + 1; second < normalized.length; second += 1) {
      const left = normalized[first];
      const right = normalized[second];
      const shortest = Math.min(left.length, right.length);
      let overlaps = true;
      for (let index = 0; index < shortest; index += 1) {
        if (left[index] !== right[index]) {
          overlaps = false;
          break;
        }
      }
      if (overlaps) throw new TypeError("Update paths must not overlap.");
    }
  }
  return normalized;
}

function applyUpdate(value, patch) {
  if (!isRecord(patch)) throw new TypeError("Firebase update value must be an object.");
  const entries = Object.entries(patch);
  const paths = normalizeUpdatePaths(entries.map(([key]) => key));
  let result = normalizeFirebaseValue(value);
  for (let index = 0; index < entries.length; index += 1) {
    result = writeAt(result, paths[index], entries[index][1]);
  }
  return result;
}

function canonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.keys(value).sort().map((key) =>
      `${JSON.stringify(key)}:${canonicalJson(value[key])}`
    );
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

export class IdempotencyConflictError extends Error {
  constructor() {
    super("Idempotency key was already used with a different request.");
    this.name = "IdempotencyConflictError";
    this.statusCode = 409;
  }
}

function formatEventId(sequence) {
  return BigInt(sequence).toString().padStart(20, "0");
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

async function selectLastScopeRevision(executor, root, scopeKey) {
  const [rows] = await executor`SELECT revision
    FROM easy_change_events
    WHERE root = ${root} AND scope_key = ${scopeKey}
    ORDER BY event_id DESC
    LIMIT 1;`;
  return Number(rows?.[0]?.revision ?? 0);
}

async function getScopeRevision(executor, root, scopeKey, row = null) {
  return row ? Number(row.revision) || 0 :
    selectLastScopeRevision(executor, root, scopeKey);
}

async function allocateEventId(executor, root) {
  const [rows] = await executor`SELECT next_event_id
    FROM easy_root_state WHERE root = ${root};`;
  const next = BigInt(rows?.[0]?.next_event_id ?? 0) + 1n;
  await executor`UPSERT INTO easy_root_state (root, next_event_id)
    VALUES (${root}, ${next});`;
  return formatEventId(next);
}

async function appendChange(executor, { root, scopeKey, path, type, revision }) {
  const eventId = await allocateEventId(executor, root);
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

  async getVersioned(inputPath) {
    const { root, segments } = splitFirebasePath(inputPath);
    if (segments.length === 0) {
      throw new TypeError("Versioned reads require a child entity path.");
    }
    const row = await selectScope(this.#sql, root, segments[0]);
    const revision = await getScopeRevision(this.#sql, root, segments[0], row);
    const value = row
      ? readAt(parsePayload(row.payload), segments.slice(1))
      : undefined;
    return {
      value: value === undefined ? null : clone(value),
      revision
    };
  }

  async compareAndSet(inputPath, expectedRevision, value, {
    userId,
    idempotencyKey
  } = {}) {
    const { root, segments } = splitFirebasePath(inputPath);
    if (segments.length === 0) {
      throw new TypeError("Compare-and-set requires a child entity path.");
    }
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
      throw new RangeError("Expected revision must be a non-negative safe integer.");
    }
    if (typeof userId !== "string" || !userId || userId.length > 128) {
      throw new TypeError("A valid authenticated user ID is required for compare-and-set.");
    }
    if (typeof idempotencyKey !== "string" ||
        !/^[A-Za-z0-9._:-]{8,128}$/u.test(idempotencyKey)) {
      throw new TypeError("A stable idempotency key is required for compare-and-set.");
    }

    const normalizedValue = normalizeFirebaseValue(value);
    const requestHash = createHash("sha256").update(canonicalJson({
      path: normalizeFirebasePath(inputPath),
      expectedRevision,
      value: normalizedValue
    })).digest("hex");

    return this.#sql.begin({ idempotent: true }, async (tx) => {
      const [priorRows] = await tx`SELECT request_hash, response_json
        FROM easy_idempotency
        WHERE user_id = ${userId} AND idempotency_key = ${idempotencyKey};`;
      const prior = priorRows?.[0];
      if (prior) {
        if (String(prior.request_hash) !== requestHash) {
          throw new IdempotencyConflictError();
        }
        return JSON.parse(prior.response_json);
      }

      const scopeKey = segments[0];
      const row = await selectScope(tx, root, scopeKey);
      const currentRevision = await getScopeRevision(tx, root, scopeKey, row);
      const currentPayload = row ? parsePayload(row.payload) : {};
      const currentValue = readAt(currentPayload, segments.slice(1));

      let result;
      if (currentRevision !== expectedRevision) {
        result = {
          committed: false,
          value: currentValue === undefined ? null : clone(currentValue),
          revision: currentRevision
        };
      } else {
        const nextPayload = writeAt(currentPayload, segments.slice(1), normalizedValue);
        const revision = currentRevision + 1;
        if (nextPayload === null || nextPayload === undefined) {
          await tx`DELETE FROM easy_entities
            WHERE root = ${root} AND scope_key = ${scopeKey};`;
        } else {
          const json = serializePayload(nextPayload);
          await tx`UPSERT INTO easy_entities
            (root, scope_key, payload, revision, updated_at)
            VALUES (${root}, ${scopeKey}, ${json}, ${revision},
              CurrentUtcTimestamp());`;
        }

        await appendChange(tx, {
          root,
          scopeKey,
          path: inputPath,
          type: nextPayload === null || nextPayload === undefined ? "remove" : "set",
          revision
        });

        const nextValue = readAt(nextPayload, segments.slice(1));
        result = {
          committed: true,
          value: nextValue === undefined ? null : clone(nextValue),
          revision
        };
      }

      const responseJson = JSON.stringify(result);
      await tx`UPSERT INTO easy_idempotency
        (user_id, idempotency_key, request_hash, response_json, created_at)
        VALUES (${userId}, ${idempotencyKey}, ${requestHash},
          ${responseJson}, CurrentUtcTimestamp());`;
      return result;
    });
  }

  async get(inputPath) {
    const { root, segments } = splitFirebasePath(inputPath);
    if (segments.length === 0) {
      const [rows] = await this.#sql`SELECT scope_key, payload
        FROM easy_entities WHERE root = ${root};`;
      const rootRow = (rows ?? []).find((row) => row.scope_key === ROOT_SCOPE);
      if (!rows?.length) return null;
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
    value = normalizeFirebaseValue(value);
    if (value === null || value === undefined) return this.remove(inputPath);

    if (segments.length === 0) {
      const entries = isRecord(value) ? Object.entries(value) : null;
      if (entries) {
        for (const [scopeKey] of entries) {
          const path = normalizeFirebasePath(`${root}/${scopeKey}`);
          if (path.split("/").length !== 2) {
            throw new TypeError("Firebase root child keys must be a single path segment.");
          }
        }
        if (entries.length === 0) return this.remove(root);
      }

      await this.#sql.begin({ idempotent: true }, async (tx) => {
        const [existingRows] = await tx`SELECT scope_key, revision
          FROM easy_entities WHERE root = ${root};`;
        const existing = new Map((existingRows ?? []).map((row) => [
          String(row.scope_key), Number(row.revision) || 0
        ]));
        const nextScopes = new Set(entries
          ? entries.map(([scopeKey]) => scopeKey)
          : [ROOT_SCOPE]);

        await tx`DELETE FROM easy_entities WHERE root = ${root};`;

        for (const [scopeKey, revision] of existing) {
          if (!nextScopes.has(scopeKey)) {
            await appendChange(tx, {
              root,
              scopeKey,
              path: scopeKey ? `${root}/${scopeKey}` : root,
              type: "remove",
              revision: revision + 1
            });
          }
        }

        if (entries) {
          for (const [scopeKey, payload] of entries) {
            const json = serializePayload(payload);
            const currentRevision = existing.has(scopeKey)
              ? existing.get(scopeKey)
              : await selectLastScopeRevision(tx, root, scopeKey);
            const revision = currentRevision + 1;
            await tx`UPSERT INTO easy_entities
              (root, scope_key, payload, revision, updated_at)
              VALUES (${root}, ${scopeKey}, ${json}, ${revision}, CurrentUtcTimestamp());`;
            await appendChange(tx, {
              root, scopeKey, path: `${root}/${scopeKey}`, type: "set", revision
            });
          }
        } else {
          const json = serializePayload(value);
          const currentRevision = existing.has(ROOT_SCOPE)
            ? existing.get(ROOT_SCOPE)
            : await selectLastScopeRevision(tx, root, ROOT_SCOPE);
          const revision = currentRevision + 1;
          await tx`UPSERT INTO easy_entities
            (root, scope_key, payload, revision, updated_at)
            VALUES (${root}, ${ROOT_SCOPE}, ${json}, ${revision}, CurrentUtcTimestamp());`;
          await appendChange(tx, {
            root, scopeKey: ROOT_SCOPE, path: root, type: "set", revision
          });
        }
      });
      return;
    }

    await this.#mutateScope(root, segments[0], (current) =>
      writeAt(current, segments.slice(1), value), inputPath, "set");
  }
  async update(inputPath, patch) {
    if (!isRecord(patch)) throw new TypeError("Firebase update value must be an object.");
    const { root, segments } = splitFirebasePath(inputPath);
    const entries = Object.entries(patch);
    const paths = normalizeUpdatePaths(entries.map(([key]) => key));
    if (segments.length === 0) {
      const grouped = new Map();
      for (let index = 0; index < entries.length; index += 1) {
        const parts = paths[index].slice();
        const scopeKey = parts.shift();
        if (!grouped.has(scopeKey)) grouped.set(scopeKey, []);
        grouped.get(scopeKey).push({ path: parts, value: entries[index][1] });
      }

      await this.#sql.begin({ idempotent: true }, async (tx) => {
        for (const [scopeKey, operations] of grouped) {
          const row = await selectScope(tx, root, scopeKey);
          let next = row ? parsePayload(row.payload) : {};
          for (const operation of operations) {
            next = writeAt(next, operation.path, operation.value);
          }
          const revision = (await getScopeRevision(tx, root, scopeKey, row)) + 1;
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
            type: next === null || next === undefined ? "remove" : "update",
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
      await this.#sql.begin({ idempotent: true }, async (tx) => {
        const [existingRows] = await tx`SELECT scope_key, revision
          FROM easy_entities WHERE root = ${root};`;
        await tx`DELETE FROM easy_entities WHERE root = ${root};`;
        if (existingRows?.length) {
          for (const row of existingRows) {
            const scopeKey = String(row.scope_key);
            await appendChange(tx, {
              root,
              scopeKey,
              path: scopeKey ? `${root}/${scopeKey}` : root,
              type: "remove",
              revision: Number(row.revision) + 1
            });
          }
        } else {
          await appendChange(tx, {
            root, scopeKey: ROOT_SCOPE, path: root, type: "remove", revision: 0
          });
        }
      });
      return;
    }

    if (segments.length === 1) {
      await this.#sql.begin({ idempotent: true }, async (tx) => {
        const row = await selectScope(tx, root, segments[0]);
        const revision = (await getScopeRevision(tx, root, segments[0], row)) + 1;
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
    await this.#sql.begin({ idempotent: true }, async (tx) => {
      const row = await selectScope(tx, root, scopeKey);
      const current = row ? parsePayload(row.payload) : {};
      const next = mutate(current);
      const revision = (await getScopeRevision(tx, root, scopeKey, row)) + 1;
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

export const rtdbJson = Object.freeze({
  readAt,
  writeAt,
  applyUpdate,
  formatEventId
});
