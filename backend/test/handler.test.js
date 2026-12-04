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
