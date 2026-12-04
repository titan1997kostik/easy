import test from "node:test";
import assert from "node:assert/strict";
import { handleCleanRequest } from "../src/clean/handler.js";

test("clean API health does not require database credentials", async () => {
  const result = await handleCleanRequest({ httpMethod: "GET", path: "/health/live" });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(JSON.parse(result.body), {
    ok: true,
    service: "easy2-clean-backend"
  });
});

test("clean auth stays closed until the new API is explicitly enabled", async () => {
  const previous = process.env.EASY_CLEAN_API_ENABLED;
  delete process.env.EASY_CLEAN_API_ENABLED;
  try {
    const result = await handleCleanRequest({
      httpMethod: "POST",
      path: "/api/v1/auth/login",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "owner", password: "example" })
    });
    assert.equal(result.statusCode, 503);
    assert.deepEqual(JSON.parse(result.body), { error: "clean_api_not_enabled" });
  } finally {
    if (previous === undefined) delete process.env.EASY_CLEAN_API_ENABLED;
    else process.env.EASY_CLEAN_API_ENABLED = previous;
  }
});

test("clean API rejects unexpected browser origins", async () => {
  const result = await handleCleanRequest({
    httpMethod: "POST",
    path: "/api/v1/auth/login",
    headers: { Origin: "https://untrusted.example" },
    body: "{}"
  });
  assert.equal(result.statusCode, 403);
  assert.deepEqual(JSON.parse(result.body), { error: "origin_not_allowed" });
});

test("unknown clean API routes fail closed", async () => {
  const result = await handleCleanRequest({
    httpMethod: "GET",
    path: "/api/v1/legacy"
  });
  assert.equal(result.statusCode, 503);
});
