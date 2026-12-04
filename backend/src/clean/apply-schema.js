import { createYdbClient } from "../db/ydb.js";
import { CLEAN_YDB_SCHEMA_VERSION, ensureCleanYdbSchema } from "./schema.js";

const client = await createYdbClient();
try {
  await ensureCleanYdbSchema(client.sql);
  process.stdout.write(`Clean Easy 2.0 YDB schema ${CLEAN_YDB_SCHEMA_VERSION} applied. No legacy Firebase tables are required.\n`);
} finally {
  client.close();
}
