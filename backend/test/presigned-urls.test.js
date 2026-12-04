import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_PHOTO_BYTES,
  PRESIGNED_READ_TTL_SECONDS,
  PRESIGNED_UPLOAD_TTL_SECONDS,
  buildEphemeralStoragePolicy,
  issueEphemeralStorageCredentials,
  createStockPhotoUploadPost,
  createStockPhotoDownloadUrls,
  createStockPhotoDeleteUrl
} from "../src/storage/presigned-urls.js";

const key = "stock-products/org-a/product-1/123e4567-e89b-12d3-a456-426614174000.jpg";
const credentials = {
  accessKeyId: "abc12345678901234567",
  secretAccessKey: "YC12345678901234567890123456789012345678901",
  sessionToken: "s1.temporary-session-token-for-testing",
  expiresAt: "2026-12-04T10:00:00Z"
};

function fakeResponse(payload, ok = true) {
  return {
    ok,
    json: async () => payload
  };
}

test("builds an ephemeral policy for only the requested object and action", () => {
  const policy = JSON.parse(buildEphemeralStoragePolicy({
    bucket: "easy-assets",
    keys: [key],
    action: "s3:PutObject"
  }));
  assert.deepEqual(policy.Statement[0].Action, ["s3:PutObject"]);
  assert.deepEqual(policy.Statement[0].Resource, [
    `arn:aws:s3:::easy-assets/${key}`
  ]);
  assert.equal(policy.Statement[0].Effect, "Allow");
});

test("rejects wildcard, unsafe and oversized object policies", () => {
  assert.throws(() => buildEphemeralStoragePolicy({
    bucket: "easy-assets", keys: ["*"], action: "s3:GetObject"
  }));
  assert.throws(() => buildEphemeralStoragePolicy({
    bucket: "easy-assets", keys: ["../private"], action: "s3:GetObject"
  }));
  assert.throws(() => buildEphemeralStoragePolicy({
    bucket: "easy-assets", keys: Array.from({length:51},(_,i)=>`file-${i}`),
    action: "s3:GetObject"
  }));
});

test("requests a short-lived Yandex ephemeral access key with exact policy", async () => {
  let called;
  const result = await issueEphemeralStorageCredentials({
    iamToken: "t1.test-iam-token-value-long-enough",
    subjectId: "aje-signing-service-account",
    bucket: "easy-assets",
    keys: [key],
    action: "s3:GetObject",
    fetchImpl: async (url, options) => {
      called = {url,options};
      return fakeResponse({
        accessKeyId: credentials.accessKeyId,
        secret: credentials.secretAccessKey,
        sessionToken: credentials.sessionToken,
        expiresAt: credentials.expiresAt
      });
    }
  });

  assert.equal(called.options.method, "POST");
  assert.equal(called.options.headers.Authorization,
    "Bearer t1.test-iam-token-value-long-enough");
  const body = JSON.parse(called.options.body);
  assert.equal(body.subjectId, "aje-signing-service-account");
  assert.equal(body.duration, "900s");
  assert.deepEqual(JSON.parse(body.policy).Statement[0].Resource,
    [`arn:aws:s3:::easy-assets/${key}`]);
  assert.equal(result.sessionToken, credentials.sessionToken);
});

test("creates a short-lived POST policy for upload with a strict 8 MiB maximum", async () => {
  let postArgs;
  let policyArgs;
  const result = await createStockPhotoUploadPost({
    iamToken: "t1.test-iam-token-value-long-enough",
    signerServiceAccountId: "aje-file-signer",
    bucket: "easy-assets",
    orgId: "org-a",
    productId: "product-1",
    contentType: "image/jpeg",
    objectId: "123e4567-e89b-12d3-a456-426614174000",
    fetchImpl: async (_url, options) => {
      policyArgs = JSON.parse(options.body).policy;
      return fakeResponse({
        accessKeyId: credentials.accessKeyId,
        secret: credentials.secretAccessKey,
        sessionToken: credentials.sessionToken,
        expiresAt: credentials.expiresAt
      });
    },
    s3ClientFactory: () => ({destroy(){}}),
    presignPost: async (_client, args) => {
      postArgs = args;
      return { url: "https://storage.yandexcloud.net/easy-assets", fields: {key: args.Key, policy:"signed"} };
    }
  });

  assert.equal(result.key, key);
  assert.equal(result.method, "POST");
  assert.equal(result.maxBytes, MAX_PHOTO_BYTES);
  assert.equal(result.expiresIn, PRESIGNED_UPLOAD_TTL_SECONDS);
  assert.equal(postArgs.Key, key);
  assert.deepEqual(postArgs.Conditions.at(-1),
    ["content-length-range", 1, 8 * 1024 * 1024]);
  assert.equal(postArgs.Conditions[0].key, key);
  assert.deepEqual(JSON.parse(policyArgs).Statement[0].Action, ["s3:PutObject"]);
});

test("creates read URLs only for keys in the requested organization", async () => {
  let signed = [];
  const result = await createStockPhotoDownloadUrls({
    iamToken: "t1.test-iam-token-value-long-enough",
    signerServiceAccountId: "aje-file-signer",
    bucket: "easy-assets",
    orgId: "org-a",
    keys: [key],
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.deepEqual(JSON.parse(body.policy).Statement[0].Action, ["s3:GetObject"]);
      return fakeResponse({
        accessKeyId: credentials.accessKeyId,
        secret: credentials.secretAccessKey,
        sessionToken: credentials.sessionToken,
        expiresAt: credentials.expiresAt
      });
    },
    s3ClientFactory: () => ({destroy(){}}),
    signUrl: async (_client, command, options) => {
      signed.push({command,options});
      return "https://signed.example/photo";
    }
  });
  assert.equal(result.urls[key], "https://signed.example/photo");
  assert.equal(result.expiresIn, PRESIGNED_READ_TTL_SECONDS);
  assert.equal(signed[0].options.expiresIn, PRESIGNED_READ_TTL_SECONDS);
  await assert.rejects(createStockPhotoDownloadUrls({
    iamToken: "t1.test-iam-token-value-long-enough",
    signerServiceAccountId: "aje-file-signer",
    bucket: "easy-assets",
    orgId: "org-a",
    keys: ["stock-products/org-b/product/123e4567-e89b-12d3-a456-426614174000.jpg"],
    fetchImpl: async () => { throw new Error("must not be called"); }
  }));
});

test("creates a scoped delete URL", async () => {
  let policyAction;
  const result = await createStockPhotoDeleteUrl({
    iamToken: "t1.test-iam-token-value-long-enough",
    signerServiceAccountId: "aje-file-signer",
    bucket: "easy-assets",
    orgId: "org-a",
    key,
    fetchImpl: async (_url, options) => {
      policyAction = JSON.parse(JSON.parse(options.body).policy).Statement[0].Action[0];
      return fakeResponse({
        accessKeyId: credentials.accessKeyId,
        secret: credentials.secretAccessKey,
        sessionToken: credentials.sessionToken,
        expiresAt: credentials.expiresAt
      });
    },
    s3ClientFactory: () => ({destroy(){}}),
    signUrl: async () => "https://signed.example/delete"
  });
  assert.equal(policyAction, "s3:DeleteObject");
  assert.equal(result.method, "DELETE");
});

test("AWS SDK generates an actual private Yandex presigned POST form without network access", async () => {
  const result = await createStockPhotoUploadPost({
    iamToken: "t1.test-iam-token-value-long-enough",
    signerServiceAccountId: "aje-file-signer",
    bucket: "easy-assets",
    orgId: "org-a",
    productId: "product-1",
    contentType: "image/jpeg",
    objectId: "123e4567-e89b-12d3-a456-426614174000",
    fetchImpl: async () => fakeResponse({
      accessKeyId: credentials.accessKeyId,
      secret: credentials.secretAccessKey,
      sessionToken: credentials.sessionToken,
      expiresAt: credentials.expiresAt
    })
  });

  assert.match(result.url, /^https:\/\/storage\.yandexcloud\.net\//u);
  assert.equal(result.fields.key, key);
  assert.ok(result.fields["x-amz-security-token"]);
  assert.equal(result.maxBytes, 8 * 1024 * 1024);
});

test("AWS SDK generates an actual short-lived read URL using ephemeral credentials", async () => {
  const result = await createStockPhotoDownloadUrls({
    iamToken: "t1.test-iam-token-value-long-enough",
    signerServiceAccountId: "aje-file-signer",
    bucket: "easy-assets",
    orgId: "org-a",
    keys: [key],
    fetchImpl: async () => fakeResponse({
      accessKeyId: credentials.accessKeyId,
      secret: credentials.secretAccessKey,
      sessionToken: credentials.sessionToken,
      expiresAt: credentials.expiresAt
    })
  });

  const signed = new URL(result.urls[key]);
  assert.equal(signed.hostname, "storage.yandexcloud.net");
  assert.equal(signed.searchParams.get("X-Amz-Expires"), String(PRESIGNED_READ_TTL_SECONDS));
  assert.ok(signed.searchParams.has("X-Amz-Security-Token"));
});
