import { createYdbClient } from "./ydb.js";
import { ensureYdbSchema, YDB_SCHEMA_VERSION } from "./schema.js";

const client = await createYdbClient();
try {
  await ensureYdbSchema(client.sql);
  process.stdout.write(`Easy YDB schema ${YDB_SCHEMA_VERSION} applied.\n`);
} finally {
  client.close();
}
