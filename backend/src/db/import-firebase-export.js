import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createYdbClient } from "./ydb.js";
import { ensureYdbSchema } from "./schema.js";
import { hashLegacyPassword, normalizeUsername } from "../lib/password.js";
import { splitFirebasePath } from "../lib/firebase-path.js";

const MAX_ENTITY_BYTES = 512 * 1024;
const BATCH_SIZE = 50;

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) =>
      `${JSON.stringify(key)}:${canonicalJson(value[key])}`
    ).join(",")}}`;
  }
  return JSON.stringify(value);
}

function safeJson(value) {
  const json = JSON.stringify(value);
  if (typeof json !== "string" || Buffer.byteLength(json, "utf8") > MAX_ENTITY_BYTES) {
    throw new RangeError("An imported Firebase entity exceeds the 512 KiB limit.");
  }
  return json;
}

function sanitizeUserProfile(user, userId) {
  const profile = { ...user, id: String(userId) };
  delete profile.password;
  delete profile.passwordUpdatedAt;
  delete profile.passwordUpdatedBy;
  return profile;
}

function legacyAuthRecord(user, userId) {
  if (!user || typeof user !== "object" || Array.isArray(user)) return null;
  if (user.isSuperAdmin === true || String(userId).startsWith("super_")) return null;

  let username = "";
  try {
    if (typeof user.username === "string" && user.username.trim()) {
      username = normalizeUsername(user.username);
    }
  } catch {
    return null;
  }
  const password = typeof user.password === "string" ? user.password : "";
  const role = String(user.role || "");
  if (!username || password.length < 4 || password.length > 1024 ||
      !["admin", "seller"].includes(role)) return null;

  const storeIds = role === "seller" && user.store != null && user.store !== ""
    ? [String(user.store)]
    : [];
  return {
    userId: String(userId),
    username,
    legacyPassword: password,
    role,
    orgId: String(user.org || "mine"),
    storeIds,
    isDisabled: user.disabled === true || user.isDisabled === true,
    profile: sanitizeUserProfile(user, userId)
  };
}

export function createImportPlan(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new TypeError("Firebase export must be a JSON object of root values.");
  }

  const entities = [];
  const authUsers = [];
  const rootCounts = Object.create(null);
  let usersWithoutMigratablePassword = 0;

  for (const [root, rootValue] of Object.entries(data)) {
    if (root.startsWith(".") || root === "__proto__") continue;
    splitFirebasePath(root);

    if (rootValue === null || typeof rootValue !== "object") {
      const payload = safeJson(rootValue);
      entities.push({ root, scopeKey: "", payload });
      rootCounts[root] = 1;
      continue;
    }

    const children = Object.entries(rootValue);
    rootCounts[root] = 0;
    for (const [scopeKey, rawValue] of children) {
      splitFirebasePath(`${root}/${scopeKey}`);
      if (rawValue === null || typeof rawValue === "undefined") continue;

      let value = rawValue;
      if (root === "users_data" && value && typeof value === "object" && !Array.isArray(value)) {
        const auth = legacyAuthRecord(value, scopeKey);
        if (auth) authUsers.push(auth);
        else if (typeof value.password === "string" && value.password.length > 0) {
          usersWithoutMigratablePassword += 1;
        }
        value = sanitizeUserProfile(value, scopeKey);
      }

      const payload = safeJson(value);
      entities.push({ root, scopeKey, payload });
      rootCounts[root] += 1;
    }
  }

  const seen = new Set();
  for (const user of authUsers) {
    if (seen.has(user.username)) {
      throw new Error("The live export contains duplicate normalized usernames; resolve them before import.");
    }
    seen.add(user.username);
  }

  return { entities, authUsers, rootCounts, usersWithoutMigratablePassword };
}

async function upsertEntityBatch(sql, batch) {
  await sql.begin({ idempotent: true }, async (tx) => {
    for (const entity of batch) {
      await tx`UPSERT INTO easy_entities
        (root, scope_key, payload, revision, updated_at)
        VALUES (${entity.root}, ${entity.scopeKey}, ${entity.payload},
          1, CurrentUtcTimestamp());`;
    }
  });
}

async function upsertAuthBatch(sql, batch) {
  const hashedUsers = [];
  for (const user of batch) {
    hashedUsers.push({
      ...user,
      passwordHash: await hashLegacyPassword(user.legacyPassword)
    });
  }
  await sql.begin({ idempotent: true }, async (tx) => {
    for (const user of hashedUsers) {
      await tx`UPSERT INTO easy_auth_users
        (username, user_id, password_hash, role, is_super_admin, org_id,
         store_ids_json, profile_json, is_disabled, updated_at)
        VALUES (${user.username}, ${user.userId}, ${user.passwordHash},
          ${user.role}, false, ${user.orgId}, ${JSON.stringify(user.storeIds)},
          ${JSON.stringify(user.profile)}, ${user.isDisabled},
          CurrentUtcTimestamp());`;
    }
  });
}

export async function importFirebaseExport({
  filePath,
  apply = false,
  confirm = false
}) {
  if (!filePath) throw new TypeError("Pass --input <private-export.json>.");
  const sourceBytes = await readFile(filePath);
  const sourceSha256 = createHash("sha256").update(sourceBytes).digest("hex");
  const data = JSON.parse(sourceBytes.toString("utf8"));
  const plan = createImportPlan(data);

  const summary = {
    sourceSha256,
    rootCount: Object.keys(plan.rootCounts).length,
    entityCount: plan.entities.length,
    authUserCount: plan.authUsers.length,
    usersWithoutMigratablePassword: plan.usersWithoutMigratablePassword,
    rootCounts: plan.rootCounts
  };

  if (!apply) return { applied: false, summary };
  if (!confirm || process.env.EASY_IMPORT_CONFIRM !== "I_HAVE_VERIFIED_THIS_LIVE_EXPORT") {
    throw new Error("Import refused. Re-run with --apply and EASY_IMPORT_CONFIRM=I_HAVE_VERIFIED_THIS_LIVE_EXPORT after validating the private live export.");
  }

  const client = await createYdbClient();
  try {
    await ensureYdbSchema(client.sql);

    const [existing] = await client.sql`SELECT run_id, status
      FROM easy_import_runs WHERE run_id = ${sourceSha256};`;
    if (existing?.[0]?.status === "completed") {
      return { applied: false, alreadyImported: true, summary };
    }

    if (!existing?.length) {
      const [otherRuns] = await client.sql`SELECT run_id, status
        FROM easy_import_runs LIMIT 1;`;
      const [existingEntities] = await client.sql`SELECT root
        FROM easy_entities LIMIT 1;`;
      const [existingUsers] = await client.sql`SELECT username
        FROM easy_auth_users LIMIT 1;`;
      if (otherRuns?.length || existingEntities?.length || existingUsers?.length) {
        throw new Error("Import target is not empty. Refusing to overwrite existing YDB data.");
      }
      await client.sql`UPSERT INTO easy_import_runs
        (run_id, source_sha256, entity_count, auth_user_count, status,
         started_at, completed_at)
        VALUES (${sourceSha256}, ${sourceSha256}, ${BigInt(plan.entities.length)},
          ${BigInt(plan.authUsers.length)}, "running",
          CurrentUtcTimestamp(), NULL);`;
    }

    for (let offset = 0; offset < plan.entities.length; offset += BATCH_SIZE) {
      await upsertEntityBatch(client.sql, plan.entities.slice(offset, offset + BATCH_SIZE));
    }
    for (let offset = 0; offset < plan.authUsers.length; offset += BATCH_SIZE) {
      await upsertAuthBatch(client.sql, plan.authUsers.slice(offset, offset + BATCH_SIZE));
    }

    await client.sql`UPDATE easy_import_runs
      SET status = "completed", completed_at = CurrentUtcTimestamp()
      WHERE run_id = ${sourceSha256};`;

    return { applied: true, summary };
  } finally {
    client.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const inputIndex = args.indexOf("--input");
  const filePath = inputIndex >= 0 ? args[inputIndex + 1] : "";
  const apply = args.includes("--apply");
  try {
    const result = await importFirebaseExport({
      filePath,
      apply,
      confirm: apply
    });
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } catch (error) {
    process.stderr.write(`Import failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
