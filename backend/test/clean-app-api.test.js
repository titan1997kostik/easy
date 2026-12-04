import test from "node:test";
import assert from "node:assert/strict";
import { EasyApi, EasyApiError, cleanSessionKeys } from "../../clean-app/api.js";

class MemorySessionStorage {
  #values = new Map();
  getItem(key) { return this.#values.get(key) ?? null; }
  setItem(key, value) { this.#values.set(key, String(value)); }
  removeItem(key) { this.#values.delete(key); }
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

test("refuses to send credentials when the Yandex API base URL is not configured", async () => {
  const api = new EasyApi({
    baseUrl: "",
    storage: new MemorySessionStorage(),
    fetchImpl: async () => { throw new Error("network must not be called"); }
  });
  await assert.rejects(api.login("admin", "password"), (error) =>
    error instanceof EasyApiError && error.code === "api_not_configured"
  );
});

test("sends login to the clean API and stores tokens only in session storage", async () => {
  const storage = new MemorySessionStorage();
  let request;
  const api = new EasyApi({
    baseUrl: "https://api.example.test",
    storage,
    fetchImpl: async (url, options) => {
      request = { url: String(url), options };
      return jsonResponse({
        accessToken: "access-clean",
        refreshToken: "refresh-clean",
        user: { id: "u1", username: "owner", role: "admin" }
      });
    }
  });

  await api.login("Owner", "new-password");

  assert.equal(request.url, "https://api.example.test/api/v1/auth/login");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.credentials, "omit");
  assert.deepEqual(JSON.parse(request.options.body), {
    username: "Owner", password: "new-password"
  });
  assert.equal(storage.getItem(cleanSessionKeys.access), "access-clean");
  assert.equal(storage.getItem(cleanSessionKeys.refresh), "refresh-clean");
  assert.equal(api.hasSession, true);
});

test("attaches a Bearer token to the clean current-user endpoint", async () => {
  const storage = new MemorySessionStorage();
  storage.setItem(cleanSessionKeys.access, "access-clean");
  let request;
  const api = new EasyApi({
    baseUrl: "https://api.example.test",
    storage,
    fetchImpl: async (url, options) => {
      request = { url: String(url), options };
      return jsonResponse({
        user: { id: "u1", username: "owner" },
        session: { orgId: "default", storeId: "all", role: "admin" }
      });
    }
  });

  const result = await api.me();
  assert.equal(request.options.headers.Authorization, "Bearer access-clean");
  assert.equal(result.session.orgId, "default");
});

test("refreshes an expired access token once and retries the original request", async () => {
  const storage = new MemorySessionStorage();
  storage.setItem(cleanSessionKeys.access, "old-access");
  storage.setItem(cleanSessionKeys.refresh, "old-refresh");
  const calls = [];
  const api = new EasyApi({
    baseUrl: "https://api.example.test",
    storage,
    fetchImpl: async (url, options) => {
      const path = new URL(String(url)).pathname;
      calls.push({ path, options });
      if (path === "/api/v1/auth/me" && calls.filter((item) => item.path === path).length === 1) {
        return jsonResponse({ error: "unauthorized" }, 401);
      }
      if (path === "/api/v1/auth/refresh") {
        return jsonResponse({
          accessToken: "new-access",
          refreshToken: "new-refresh",
          user: { id: "u1" }
        });
      }
      if (path === "/api/v1/auth/me") {
        return jsonResponse({ user: { id: "u1" }, session: { role: "admin" } });
      }
      throw new Error("unexpected API route " + path);
    }
  });

  const result = await api.me();
  assert.equal(result.user.id, "u1");
  assert.deepEqual(calls.map((item) => item.path), [
    "/api/v1/auth/me",
    "/api/v1/auth/refresh",
    "/api/v1/auth/me"
  ]);
  assert.equal(calls[2].options.headers.Authorization, "Bearer new-access");
  assert.equal(storage.getItem(cleanSessionKeys.refresh), "new-refresh");
});

test("logout revokes the API session and clears browser tokens", async () => {
  const storage = new MemorySessionStorage();
  storage.setItem(cleanSessionKeys.access, "access-clean");
  storage.setItem(cleanSessionKeys.refresh, "refresh-clean");
  let request;
  const api = new EasyApi({
    baseUrl: "https://api.example.test",
    storage,
    fetchImpl: async (url, options) => {
      request = { url: String(url), options };
      return jsonResponse({ ok: true });
    }
  });

  await api.logout();

  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers.Authorization, "Bearer access-clean");
  assert.equal(storage.getItem(cleanSessionKeys.access), null);
  assert.equal(storage.getItem(cleanSessionKeys.refresh), null);
  assert.equal(api.hasSession, false);
});
