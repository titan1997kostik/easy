import { randomUUID } from "node:crypto";
import { createYdbClient } from "./ydb.js";
import { ensureYdbSchema } from "./schema.js";
import { hashPassword, normalizeUsername } from "../lib/password.js";

const usernameRaw = process.env.EASY_BOOTSTRAP_ADMIN_USERNAME || "";
const password = process.env.EASY_BOOTSTRAP_ADMIN_PASSWORD || "";
const apply = process.argv.includes("--apply");

if (!usernameRaw || !password) {
  throw new Error("Set EASY_BOOTSTRAP_ADMIN_USERNAME and EASY_BOOTSTRAP_ADMIN_PASSWORD in the current shell.");
}
if (process.env.EASY_BOOTSTRAP_CONFIRM !== "CREATE_INITIAL_EASY_SUPER_ADMIN") {
  throw new Error("Set EASY_BOOTSTRAP_CONFIRM=CREATE_INITIAL_EASY_SUPER_ADMIN for the explicit bootstrap confirmation.");
}
if (password.length < 12 || password.length > 1024 || /^\s+$/u.test(password)) {
  throw new RangeError("The initial super-admin password must contain at least 12 non-whitespace characters.");
}

const username = normalizeUsername(usernameRaw);
const userId = randomUUID();
const profile = {
  id: userId,
  username,
  name: usernameRaw.trim(),
  role: "admin",
  store: "all",
  org: "mine",
  isSuperAdmin: true,
  salaryBase: 0,
  salaryPerSale: 0,
  salaryCustomRates: [],
  deferredSalary: 0,
  salaryActionDone: false,
  salaryByPayment: {}
};

if (!apply) {
  process.stdout.write(JSON.stringify({
    applied: false,
    username,
    userId,
    note: "Dry run only. Re-run with --apply to create the initial super-admin."
  }, null, 2) + "\n");
  process.exit(0);
}

const client = await createYdbClient();
try {
  await ensureYdbSchema(client.sql);
  const [existingAdmins] = await client.sql`SELECT username
    FROM easy_auth_users WHERE is_super_admin = true LIMIT 1;`;
  if (existingAdmins?.length) {
    throw new Error("A super-admin account already exists. Refusing to create another bootstrap account.");
  }
  const [existingUsername] = await client.sql`SELECT username
    FROM easy_auth_users WHERE username = ${username};`;
  if (existingUsername?.length) {
    throw new Error("The selected username already exists. Choose a different username.");
  }

  const passwordHash = await hashPassword(password);
  await client.sql`UPSERT INTO easy_auth_users
    (username, user_id, password_hash, role, is_super_admin, org_id,
     store_ids_json, profile_json, is_disabled, updated_at)
    VALUES (${username}, ${userId}, ${passwordHash}, "admin", true,
      "mine", "[]", ${JSON.stringify(profile)}, false, CurrentUtcTimestamp());`;

  process.stdout.write(JSON.stringify({
    applied: true,
    username,
    userId,
    note: "Initial super-admin created. Remove the bootstrap environment variables from the shell."
  }, null, 2) + "\n");
} finally {
  client.close();
}
