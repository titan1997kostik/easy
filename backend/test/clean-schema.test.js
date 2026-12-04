import test from "node:test";
import assert from "node:assert/strict";
import {
  CLEAN_YDB_SCHEMA_VERSION,
  CLEAN_YDB_TABLES,
  ensureCleanYdbSchema
} from "../src/clean/schema.js";

test("clean schema contains explicit domain tables and no Firebase root tables", async () => {
  const statements = [];
  const sql = async (strings) => {
    statements.push(strings.join(" ").replace(/\s+/gu, " ").trim());
    return [[]];
  };

  await ensureCleanYdbSchema(sql);
  const all = statements.join("\n");

  assert.equal(CLEAN_YDB_SCHEMA_VERSION, "001");
  assert.equal(statements.length, CLEAN_YDB_TABLES.length);
  for (const table of CLEAN_YDB_TABLES) {
    assert.ok(all.includes(`CREATE TABLE IF NOT EXISTS ${table}`), `missing ${table}`);
  }
  assert.ok(all.includes("app_sales"));
  assert.ok(all.includes("app_sale_items"));
  assert.ok(all.includes("app_stock_balances"));
  assert.ok(all.includes("app_expenses"));
  assert.ok(all.includes("app_payroll_entries"));
  assert.ok(all.includes("app_returns"));
  assert.ok(all.includes("app_store_shifts"));
  assert.ok(all.includes("app_recurring_expenses"));
  assert.ok(!all.includes("easy_entities"));
  assert.ok(!all.includes("firebase"));
});

test("clean financial columns use integer kopecks and stock uses integer quantities", async () => {
  const statements = [];
  const sql = async (strings) => {
    statements.push(strings.join(" "));
    return [[]];
  };
  await ensureCleanYdbSchema(sql);
  const all = statements.join("\n");
  assert.match(all, /price_kopecks Int64 NOT NULL/u);
  assert.match(all, /total_kopecks Int64 NOT NULL/u);
  assert.match(all, /quantity Int64 NOT NULL/u);
});
