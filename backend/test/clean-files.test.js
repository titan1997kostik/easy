import test from "node:test";
import assert from "node:assert/strict";
import { createCleanFilesService, CleanFilesError } from "../src/clean/files.js";

const PHOTO_KEY = "stock-products/org-a/product-a/123e4567-e89b-42d3-a456-426614174000.jpg";

function makeDb() {
  let state = {
    organizations: new Map([["org-a", { org_id: "org-a", is_active: true }]]),
    stores: new Map([["org-a|store-a", {
      org_id: "org-a", store_id: "store-a", is_active: true
    }]]),
    products: new Map([["org-a|product-a", {
      org_id: "org-a", product_id: "product-a", is_active: true, photo_key: null
    }]]),
    audits: []
  };

  function bind(getState, onCommit = null) {
    const sql = async (strings, ...values) => {
      const current = getState();
      const query = strings.join(" ").replace(/\s+/gu, " ").trim();
      if (query.includes("FROM app_organizations")) {
        const row = current.organizations.get(String(values[0]));
        return [row ? [{ ...row }] : []];
      }
      if (query.includes("FROM app_stores")) {
        const row = current.stores.get(`${values[0]}|${values[1]}`);
        return [row ? [{ ...row }] : []];
      }
      if (query.includes("FROM app_products")) {
        const row = current.products.get(`${values[0]}|${values[1]}`);
        return [row ? [{ ...row }] : []];
      }
      if (query.startsWith("UPDATE app_products SET photo_key")) {
        const [photoKey, orgId, productId] = values;
        const row = current.products.get(`${orgId}|${productId}`);
        if (!row) return [[]];
        row.photo_key = photoKey;
        return [[]];
      }
      if (query.startsWith("UPSERT INTO app_audit_events")) {
        current.audits.push({
          org_id: values[0],
          event_id: values[1],
          actor_user_id: values[2],
          entity_type: "product",
          entity_id: values[3],
          action: "photo_linked",
          details_json: values[4]
        });
        return [[]];
      }
      throw new Error("Unexpected fake YDB statement: " + query);
    };
    sql.begin = async (_options, callback) => {
      const draft = {
        organizations: new Map([...getState().organizations].map(([k,v])=>[k,{...v}])),
        stores: new Map([...getState().stores].map(([k,v])=>[k,{...v}])),
        products: new Map([...getState().products].map(([k,v])=>[k,{...v}])),
        audits: getState().audits.map((v)=>({...v}))
      };
      const result = await callback(bind(() => draft));
      onCommit?.(draft);
      return result;
    };
    return sql;
  }

  return {
    get state() { return state; },
    sql: bind(() => state, (draft) => { state = draft; })
  };
}

const admin = {
  sub: "admin-a", role: "admin", org: "org-a",
  store: "all", isSuperAdmin: true
};
const seller = {
  sub: "seller-a", role: "seller", org: "org-a",
  store: "store-a", isSuperAdmin: false
};
const config = {
  iamToken: "t1.runtime-token-for-testing",
  signerServiceAccountId: "aje-storage-signer",
  bucket: "easy-assets"
};

test("admin upload policy is scoped to the existing clean product and org", async () => {
  const db = makeDb();
  let args;
  const service = createCleanFilesService(db.sql, {
    ...config,
    uploadPost: async (options) => {
      args = options;
      return {
        key: PHOTO_KEY,
        url: "https://storage.yandexcloud.net/easy-assets",
        fields: { key: PHOTO_KEY, Policy: "signed" },
        maxBytes: 8 * 1024 * 1024,
        expiresIn: 300
      };
    }
  });
  const result = await service.createUploadPolicy(admin, {
    productId: "product-a",
    contentType: "image/jpeg"
  });
  assert.equal(result.objectKey, PHOTO_KEY);
  assert.equal(result.method, "POST");
  assert.equal(args.orgId, "org-a");
  assert.equal(args.productId, "product-a");
  assert.equal(args.signerServiceAccountId, "aje-storage-signer");
});

test("seller cannot create product photo uploads and other org products are not visible", async () => {
  const db = makeDb();
  const service = createCleanFilesService(db.sql, {
    ...config,
    uploadPost: async () => { throw new Error("must not be called"); }
  });
  await assert.rejects(
    service.createUploadPolicy(seller, {
      productId: "product-a", contentType: "image/jpeg"
    }),
    (error) => error instanceof CleanFilesError && error.statusCode === 403
  );
  await assert.rejects(
    service.createUploadPolicy(admin, {
      productId: "product-b", contentType: "image/jpeg"
    }),
    (error) => error instanceof CleanFilesError && error.statusCode === 404
  );
});

test("download URL creation validates every key against org and existing product", async () => {
  const db = makeDb();
  let args;
  const service = createCleanFilesService(db.sql, {
    ...config,
    downloadUrls: async (options) => {
      args = options;
      return { urls: { [PHOTO_KEY]: "https://signed.example/photo" }, expiresIn: 180 };
    }
  });
  const result = await service.createDownloadUrls(seller, { keys: [PHOTO_KEY] });
  assert.equal(result.urls[PHOTO_KEY], "https://signed.example/photo");
  assert.deepEqual(args.keys, [PHOTO_KEY]);

  await assert.rejects(
    service.createDownloadUrls(seller, {
      keys: ["stock-products/org-b/product-a/123e4567-e89b-42d3-a456-426614174000.jpg"]
    }),
    CleanFilesError
  );
  await assert.rejects(
    service.createDownloadUrls(seller, { keys: ["stock-products/org-a/product-b/123e4567-e89b-42d3-a456-426614174000.jpg"] }),
    (error) => error instanceof CleanFilesError && error.statusCode === 404
  );
});

test("photo linking verifies the uploaded object and updates only the matching product", async () => {
  const db = makeDb();
  let verified;
  const service = createCleanFilesService(db.sql, {
    ...config,
    headObject: async (options) => {
      verified = options;
      return {
        key: options.key,
        contentType: "image/jpeg",
        contentLength: 12345,
        etag: "\"abc\""
      };
    }
  });
  const result = await service.linkProductPhoto(admin, {
    productId: "product-a",
    key: PHOTO_KEY
  });
  assert.equal(verified.key, PHOTO_KEY);
  assert.equal(db.state.products.get("org-a|product-a").photo_key, PHOTO_KEY);
  assert.equal(db.state.audits.at(-1).action, "photo_linked");
  assert.equal(result.contentLength, 12345);
});

test("rejects linking a photo key from another org or product", async () => {
  const db = makeDb();
  const service = createCleanFilesService(db.sql, {
    ...config,
    headObject: async () => { throw new Error("must not be called"); }
  });
  await assert.rejects(
    service.linkProductPhoto(admin, {
      productId: "product-a",
      key: "stock-products/org-b/product-a/123e4567-e89b-42d3-a456-426614174000.jpg"
    }),
    CleanFilesError
  );
  await assert.rejects(
    service.linkProductPhoto(admin, {
      productId: "product-a",
      key: "stock-products/org-a/product-b/123e4567-e89b-42d3-a456-426614174000.jpg"
    }),
    (error) => error instanceof CleanFilesError && error.statusCode === 403
  );
});

test("rejects oversized download key batches", async () => {
  const db = makeDb();
  const service = createCleanFilesService(db.sql, { ...config });
  await assert.rejects(
    service.createDownloadUrls(seller, { keys: Array.from({length:6}, () => PHOTO_KEY) }),
    CleanFilesError
  );
});
