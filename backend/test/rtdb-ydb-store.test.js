import test from "node:test";
import assert from "node:assert/strict";
import { YdbRtdbStore } from "../src/db/rtdb-store.js";

function cloneState(state) {
  return {
    entities: new Map([...state.entities].map(([key, value]) => [key, { ...value }])),
    rootState: new Map(state.rootState),
    scopeEvents: new Map([...state.scopeEvents].map(([key, rows]) => [key, rows.map((row) => ({ ...row }))])),
    rootEvents: new Map([...state.rootEvents].map(([key, rows]) => [key, rows.map((row) => ({ ...row }))])),
    idempotency: new Map(state.idempotency)
  };
}

function createFakeYdb() {
  const context = {
    state: {
      entities: new Map(),
      rootState: new Map(),
      scopeEvents: new Map(),
      rootEvents: new Map(),
      idempotency: new Map()
    },
    transactionCount: 0
  };

  function bind(getState, onCommit = null) {
    const sql = async (strings, ...values) => {
      const state = getState();
      const query = strings.join(" ").replace(/\s+/gu, " ").trim();

      if (query.includes("SELECT next_event_id FROM easy_root_state")) {
        const value = state.rootState.get(values[0]);
        return [value === undefined ? [] : [{ next_event_id: value }]];
      }
      if (query.includes("SELECT request_hash, response_json FROM easy_idempotency")) {
        const receipt = state.idempotency.get(JSON.stringify(values));
        return [receipt ? [{ ...receipt }] : []];
      }
      if (query.includes("SELECT revision FROM easy_change_events")) {
        const [root, scopeKey] = values;
        const rows = state.scopeEvents.get(JSON.stringify([root, scopeKey])) || [];
        const last = rows.slice().sort((a, b) =>
          b.event_id.localeCompare(a.event_id)
        )[0];
        return [last ? [{ revision: last.revision }] : []];
      }
      if (query.includes("SELECT payload, revision FROM easy_entities")) {
        const row = state.entities.get(JSON.stringify([values[0], values[1]]));
        return [row ? [{ ...row }] : []];
      }
      if (query.includes("SELECT scope_key, revision FROM easy_entities")) {
        const root = values[0];
        return [Array.from(state.entities.values())
          .filter((row) => row.root === root)
          .map((row) => ({ scope_key: row.scope_key, revision: row.revision }))];
      }
      if (query.includes("SELECT scope_key, payload FROM easy_entities")) {
        const root = values[0];
        return [Array.from(state.entities.values())
          .filter((row) => row.root === root)
          .map((row) => ({ scope_key: row.scope_key, payload: row.payload }))];
      }
      if (query.includes("SELECT event_id, scope_key, path")) {
        const [root, cursor, limit] = values;
        const rows = (state.rootEvents.get(root) || [])
          .filter((row) => row.event_id > cursor)
          .sort((a, b) => a.event_id.localeCompare(b.event_id))
          .slice(0, Number(limit));
        return [rows.map((row) => ({ ...row }))];
      }
      if (query.includes("SELECT event_id, path, change_type")) {
        const [root, scopeKey, cursor, limit] = values;
        const rows = (state.scopeEvents.get(JSON.stringify([root, scopeKey])) || [])
          .filter((row) => row.event_id > cursor)
          .sort((a, b) => a.event_id.localeCompare(b.event_id))
          .slice(0, Number(limit));
        return [rows.map((row) => ({ ...row }))];
      }
      if (query.startsWith("UPSERT INTO easy_idempotency")) {
        const [userId, idempotencyKey, requestHash, responseJson] = values;
        state.idempotency.set(JSON.stringify([userId, idempotencyKey]), {
          request_hash: requestHash,
          response_json: responseJson
        });
        return [[]];
      }
      if (query.startsWith("UPSERT INTO easy_root_state")) {
        state.rootState.set(values[0], BigInt(values[1]));
        return [[]];
      }
      if (query.startsWith("UPSERT INTO easy_entities")) {
        const [root, scopeKey, payload, revision] = values;
        state.entities.set(JSON.stringify([root, scopeKey]), {
          root, scope_key: scopeKey, payload, revision
        });
        return [[]];
      }
      if (query.startsWith("UPSERT INTO easy_change_events")) {
        const [root, scopeKey, eventId, path, changeType, revision] = values;
        const key = JSON.stringify([root, scopeKey]);
        const rows = state.scopeEvents.get(key) || [];
        rows.push({
          root, scope_key: scopeKey, event_id: eventId,
          path, change_type: changeType, revision
        });
        state.scopeEvents.set(key, rows);
        return [[]];
      }
      if (query.startsWith("UPSERT INTO easy_root_change_events")) {
        const [root, eventId, scopeKey, path, changeType, revision] = values;
        const rows = state.rootEvents.get(root) || [];
        rows.push({
          root, event_id: eventId, scope_key: scopeKey,
          path, change_type: changeType, revision
        });
        state.rootEvents.set(root, rows);
        return [[]];
      }
      if (query.startsWith("DELETE FROM easy_entities WHERE root =") &&
          query.includes("AND scope_key =")) {
        state.entities.delete(JSON.stringify([values[0], values[1]]));
        return [[]];
      }
      if (query.startsWith("DELETE FROM easy_entities WHERE root =")) {
        for (const [key, row] of state.entities) {
          if (row.root === values[0]) state.entities.delete(key);
        }
        return [[]];
      }
      throw new Error("Unexpected fake YDB statement: " + query);
    };

    sql.begin = async (optionsOrCallback, maybeCallback) => {
      const callback = typeof optionsOrCallback === "function"
        ? optionsOrCallback
        : maybeCallback;
      if (typeof callback !== "function") {
        throw new TypeError("A YDB transaction callback is required.");
      }
      const draft = cloneState(getState());
      const tx = bind(() => draft);
      const result = await callback(tx);
      if (onCommit) onCommit(draft);
      return result;
    };
    return sql;
  }

  const sql = bind(
    () => context.state,
    (draft) => {
      context.state = draft;
      context.transactionCount += 1;
    }
  );
  return { sql, context };
}

test("stores Firebase root children as separate YDB entities and reconstructs root reads", async () => {
  const fake = createFakeYdb();
  const store = new YdbRtdbStore(fake.sql);

  await store.set("sales_data", {
    sale_1: { total: 120, storeId: "store-a" },
    sale_2: { total: 250, storeId: "store-b" }
  });

  assert.deepEqual(await store.get("sales_data"), {
    sale_1: { total: 120, storeId: "store-a" },
    sale_2: { total: 250, storeId: "store-b" }
  });
  assert.deepEqual(await store.get("sales_data/sale_1"), {
    total: 120, storeId: "store-a"
  });
  assert.equal(fake.context.state.entities.size, 2);
});

test("root multi-location update is atomic and advances a sortable cursor", async () => {
  const fake = createFakeYdb();
  const store = new YdbRtdbStore(fake.sql);
  await store.set("sales_data", {
    sale_1: { total: 100 },
    sale_2: { total: 200 }
  });

  const transactionsBefore = fake.context.transactionCount;
  await store.update("sales_data", {
    "sale_1/total": 110,
    "sale_2/total": 210
  });

  assert.equal(fake.context.transactionCount, transactionsBefore + 1);
  assert.deepEqual(await store.get("sales_data"), {
    sale_1: { total: 110 },
    sale_2: { total: 210 }
  });

  const events = await store.changesSince("sales_data");
  const ids = events.map((row) => row.event_id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, [...ids].sort());
});

test("replacing a Firebase root emits removal events for missing child listeners", async () => {
  const fake = createFakeYdb();
  const store = new YdbRtdbStore(fake.sql);
  await store.set("sales_data", {
    keep: { total: 10 },
    remove: { total: 20 }
  });

  await store.set("sales_data", { keep: { total: 11 } });

  assert.deepEqual(await store.get("sales_data"), { keep: { total: 11 } });
  const childEvents = await store.changesSince("sales_data/remove");
  assert.equal(childEvents.at(-1).change_type, "remove");
  const rootEvents = await store.changesSince("sales_data");
  assert.ok(rootEvents.some((row) => row.scope_key === "remove" && row.change_type === "remove"));
});

test("removing a Firebase root notifies listeners subscribed to each previous child", async () => {
  const fake = createFakeYdb();
  const store = new YdbRtdbStore(fake.sql);
  await store.set("stock_balances_data", {
    store_a: { product_1: 4 },
    store_b: { product_2: 9 }
  });

  await store.remove("stock_balances_data");

  assert.equal(await store.get("stock_balances_data"), null);
  assert.equal((await store.changesSince("stock_balances_data/store_a")).at(-1).change_type, "remove");
  assert.equal((await store.changesSince("stock_balances_data/store_b")).at(-1).change_type, "remove");
});

test("empty nodes collapse to null and child removal emits a remove event", async () => {
  const fake = createFakeYdb();
  const store = new YdbRtdbStore(fake.sql);
  await store.set("products_data/p1", { meta: { category: "tea" } });
  await store.remove("products_data/p1/meta/category");

  assert.equal(await store.get("products_data/p1"), null);
  assert.equal((await store.changesSince("products_data/p1")).at(-1).change_type, "remove");
});

test("failed root update rolls back all writes in the YDB transaction", async () => {
  const fake = createFakeYdb();
  const store = new YdbRtdbStore(fake.sql);
  await store.set("sales_data", { sale_1: { total: 100 } });

  await assert.rejects(store.update("sales_data", {
    "sale_1/total": 125,
    "sale_1/largeMemo": "x".repeat(520 * 1024)
  }), /512 KiB/u);

  assert.deepEqual(await store.get("sales_data/sale_1"), { total: 100 });
});

test("supports revision-checked updates and rejects stale compare-and-set attempts", async () => {
  const fake = createFakeYdb();
  const store = new YdbRtdbStore(fake.sql);
  await store.set("sales_data/sale_1", { total: 100 });

  const initial = await store.getVersioned("sales_data/sale_1/total");
  assert.deepEqual(initial, { value: 100, revision: 1 });

  const committed = await store.compareAndSet(
    "sales_data/sale_1/total",
    initial.revision,
    125,
    { userId: "user-1", idempotencyKey: "operation-0001" }
  );
  assert.deepEqual(committed, { committed: true, value: 125, revision: 2 });

  const repeated = await store.compareAndSet(
    "sales_data/sale_1/total",
    initial.revision,
    125,
    { userId: "user-1", idempotencyKey: "operation-0001" }
  );
  assert.deepEqual(repeated, committed);
  assert.equal(fake.context.state.rootEvents.get("sales_data").length,
    2);

  await assert.rejects(store.compareAndSet(
    "sales_data/sale_1/total",
    initial.revision,
    126,
    { userId: "user-1", idempotencyKey: "operation-0001" }
  ), /Idempotency key was already used/u);

  const stale = await store.compareAndSet(
    "sales_data/sale_1/total",
    initial.revision,
    150,
    { userId: "user-1", idempotencyKey: "operation-0002" }
  );
  assert.deepEqual(stale, { committed: false, value: 125, revision: 2 });
  const repeatedStale = await store.compareAndSet(
    "sales_data/sale_1/total",
    initial.revision,
    150,
    { userId: "user-1", idempotencyKey: "operation-0002" }
  );
  assert.deepEqual(repeatedStale, stale);
  assert.deepEqual(await store.get("sales_data/sale_1"), { total: 125 });
});

test("keeps entity revisions monotonic after delete and recreation", async () => {
  const fake = createFakeYdb();
  const store = new YdbRtdbStore(fake.sql);
  await store.set("sales_data", { sale_1: { total: 100 } });
  await store.remove("sales_data/sale_1");

  const afterDelete = await store.getVersioned("sales_data/sale_1");
  assert.deepEqual(afterDelete, { value: null, revision: 2 });

  await store.set("sales_data", { sale_1: { total: 110 } });
  const recreated = await store.getVersioned("sales_data/sale_1");
  assert.deepEqual(recreated, {
    value: { total: 110 },
    revision: 3
  });
});
