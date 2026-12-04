import test from "node:test";
import assert from "node:assert/strict";
import { getContextIamToken, handleRequest } from "../src/handler.js";

test("liveness does not require database credentials", async () => {
  const result = await handleRequest({ httpMethod: "GET", path: "/health/live" });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(JSON.parse(result.body), {
    ok: true,
    service: "easy-v2-backend"
  });
});

test("unknown API paths remain closed before authentication and policy are implemented", async () => {
  const result = await handleRequest({ httpMethod: "GET", path: "/v1/data/sales_data" });
  assert.equal(result.statusCode, 404);
  assert.deepEqual(JSON.parse(result.body), { error: "not_found" });
});

test("extracts the IAM token from Yandex Cloud Functions context", () => {
  assert.equal(getContextIamToken({ token: { access_token: "t1.example-token-value" } }),
    "t1.example-token-value");
  assert.equal(getContextIamToken({ token: "t1.example-token-value" }),
    "t1.example-token-value");
});

test("Yandex photo API stays disabled until both feature gates are enabled", async () => {
  const previousAuth = process.env.EASY_PUBLIC_AUTH_ENABLED;
  const previousFiles = process.env.EASY_PUBLIC_FILES_ENABLED;
  delete process.env.EASY_PUBLIC_AUTH_ENABLED;
  delete process.env.EASY_PUBLIC_FILES_ENABLED;
  try {
    const result = await handleRequest({
      httpMethod: "POST",
      path: "/v1/files/upload-policy",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productId: "p1",
        contentType: "image/jpeg"
      })
    });
    assert.equal(result.statusCode, 503);
    assert.deepEqual(JSON.parse(result.body), { error: "file_api_not_enabled" });
  } finally {
    if (previousAuth === undefined) delete process.env.EASY_PUBLIC_AUTH_ENABLED;
    else process.env.EASY_PUBLIC_AUTH_ENABLED = previousAuth;
    if (previousFiles === undefined) delete process.env.EASY_PUBLIC_FILES_ENABLED;
    else process.env.EASY_PUBLIC_FILES_ENABLED = previousFiles;
  }
});

test("rejects requests from an origin outside the configured allowlist", async () => {
  const result = await handleRequest({
    httpMethod: "POST",
    path: "/v1/files/upload-policy",
    headers: { Origin: "https://not-authorized.example" },
    body: "{}"
  });
  assert.equal(result.statusCode, 403);
  assert.deepEqual(JSON.parse(result.body), { error: "origin_not_allowed" });
});
