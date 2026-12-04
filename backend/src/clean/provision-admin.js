import { randomUUID } from "node:crypto";
import { hashPassword, normalizeUsername } from "../lib/password.js";
import { createYdbClient } from "../db/ydb.js";
import { ensureCleanYdbSchema } from "./schema.js";

const usernameInput = process.env.EASY_CLEAN_ADMIN_USERNAME || "";
const password = process.env.EASY_CLEAN_ADMIN_PASSWORD || "";
const apply = process.argv.includes("--apply");
const confirmation = process.env.EASY_CLEAN_BOOTSTRAP_CONFIRM || "";

if (!usernameInput || !password) {
  throw new Error("Set EASY_CLEAN_ADMIN_USERNAME and EASY_CLEAN_ADMIN_PASSWORD in the current shell.");
}
if (password.length < 12 || password.length > 1024 || /^\s+$/u.test(password)) {
  throw new RangeError("The new administrator password must contain at least 12 non-whitespace characters.");
}
if (apply && confirmation !== "CREATE_CLEAN_EASY_ADMIN") {
  throw new Error("Set EASY_CLEAN_BOOTSTRAP_CONFIRM=CREATE_CLEAN_EASY_ADMIN before --apply.");
}

const username = normalizeUsername(usernameInput);
const userId = randomUUID();
const organization = {
  orgId: "default",
  name: "Моя организация"
};

if (!apply) {
  process.stdout.write(JSON.stringify({
    applied: false,
    username,
    userId,
    organization,
    note: "Dry run only. No cloud records were written. Use --apply after reviewing."
  }, null, 2) + "\n");
  process.exit(0);
}

const client = await createYdbClient();
try {
  await ensureCleanYdbSchema(client.sql);
  const [users] = await client.sql`SELECT username FROM app_users LIMIT 1;`;
  if (users?.length) {
    throw new Error("The clean app already has a user. Refusing to create a second bootstrap administrator.");
  }

  const passwordHash = await hashPassword(password);
  await client.sql.begin({ idempotent: true }, async (tx) => {
    await tx`UPSERT INTO app_organizations
      (org_id, name, currency, is_active, created_at, updated_at)
      VALUES ("default", ${organization.name}, "RUB", true,
        CurrentUtcTimestamp(), CurrentUtcTimestamp());`;
    await tx`UPSERT INTO app_stores
      (org_id, store_id, name, address, is_active, created_at, updated_at)
      VALUES ("default", "main-store", "Основной магазин", "", true,
        CurrentUtcTimestamp(), CurrentUtcTimestamp());`;
    await tx`UPSERT INTO app_users
      (username, user_id, password_hash, display_name, role, is_super_admin,
       org_id, store_id, is_disabled, created_at, updated_at)
      VALUES (${username}, ${userId}, ${passwordHash}, ${usernameInput.trim()},
        "admin", true, "default", "all", false,
        CurrentUtcTimestamp(), CurrentUtcTimestamp());`;
  });

  process.stdout.write(JSON.stringify({
    applied: true,
    username,
    userId,
    organization,
    note: "New clean administrator created. Remove all bootstrap secrets from the shell."
  }, null, 2) + "\n");
} finally {
  client.close();
}
