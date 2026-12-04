import { randomBytes, randomUUID } from "node:crypto";
import { S3Client, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { buildStockPhotoKey, validateStockPhotoKey } from "./file-scope.js";

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
export const MAX_PHOTO_BATCH = 5;
const MAX_POLICY_CHARS = 2048;
export const PRESIGNED_UPLOAD_TTL_SECONDS = 300;
export const PRESIGNED_READ_TTL_SECONDS = 180;
const IAM_EPHEMERAL_KEY_ENDPOINT =
  "https://iam.api.cloud.yandex.net/iam/aws-compatibility/v1/ephemeralAccessKeys";
const OBJECT_STORAGE_ENDPOINT = "https://storage.yandexcloud.net";
const ALLOWED_MIME_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"]
]);

function requireNonEmpty(value, name) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(`${name} is required.`);
  }
  return value.trim();
}

function validateBucket(bucket) {
  const value = requireNonEmpty(bucket, "ASSETS_BUCKET_NAME");
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u.test(value)) {
    throw new TypeError("Object Storage bucket name is invalid.");
  }
  return value;
}

export function buildEphemeralStoragePolicy({ bucket, keys, action }) {
  const safeBucket = validateBucket(bucket);
  if (!Array.isArray(keys) || keys.length < 1 || keys.length > MAX_PHOTO_BATCH) {
    throw new RangeError(`A photo policy must contain between 1 and ${MAX_PHOTO_BATCH} object keys.`);
  }
  const allowedActions = new Set(["s3:GetObject", "s3:PutObject"]);
  if (!allowedActions.has(action)) throw new TypeError("Object Storage action is not allowed.");
  const resources = [...new Set(keys.map((key) => {
    if (typeof key !== "string" || key.length > 256) {
      throw new TypeError("Object Storage key is invalid.");
    }
    const parts = key.split("/");
    if (parts.length !== 4 || parts[0] !== "stock-products" ||
        parts.slice(1, 3).some((part) => !/^[A-Za-z0-9_-]{1,64}$/u.test(part)) ||
        !/^[0-9a-f-]{36}\.(jpg|png|webp)$/iu.test(parts[3])) {
      throw new TypeError("Object Storage key is outside the photo namespace.");
    }
    return `arn:aws:s3:::${safeBucket}/${key}`;
  }))];
  const policy = JSON.stringify({
    Version: "2012-10-17",
    Statement: [{
      Sid: "EasyScopedObjectAccess",
      Effect: "Allow",
      Action: [action],
      Resource: resources
    }]
  });
  if (policy.length > MAX_POLICY_CHARS) {
    throw new RangeError("The scoped Object Storage policy exceeds the Yandex IAM 2048-character limit.");
  }
  return policy;
}

export async function issueEphemeralStorageCredentials({
  iamToken,
  subjectId,
  bucket,
  keys,
  action,
  fetchImpl = fetch
}) {
  const token = requireNonEmpty(iamToken, "Yandex Cloud IAM token");
  const subject = requireNonEmpty(subjectId, "OBJECT_STORAGE_SIGNER_SERVICE_ACCOUNT_ID");
  if (subject.length > 50) throw new TypeError("Signer service account ID is invalid.");

  const policy = buildEphemeralStoragePolicy({ bucket, keys, action });
  const sessionName = `easy-${action.split(":")[1].toLowerCase()}-${randomBytes(8).toString("hex")}`;
  const response = await fetchImpl(IAM_EPHEMERAL_KEY_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      subjectId: subject,
      sessionName,
      policy,
      duration: "900s"
    }),
    signal: AbortSignal.timeout(15_000)
  });

  if (!response.ok) {
    throw new Error("Yandex IAM could not issue a temporary Object Storage credential.");
  }

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("Yandex IAM returned an invalid temporary credential response.");
  }

  if (typeof result.accessKeyId !== "string" || typeof result.secret !== "string" ||
      typeof result.sessionToken !== "string" || typeof result.expiresAt !== "string") {
    throw new Error("Yandex IAM returned incomplete temporary Object Storage credentials.");
  }

  return {
    accessKeyId: result.accessKeyId,
    secretAccessKey: result.secret,
    sessionToken: result.sessionToken,
    expiresAt: result.expiresAt
  };
}

function createS3Client(credentials) {
  return new S3Client({
    region: "ru-central1",
    endpoint: OBJECT_STORAGE_ENDPOINT,
    forcePathStyle: true,
    credentials: {
      accessKeyId: credentials.accessKeyId,
      secretAccessKey: credentials.secretAccessKey,
      sessionToken: credentials.sessionToken
    },
    maxAttempts: 2
  });
}

function requireAllowedMime(contentType) {
  const value = String(contentType || "").toLowerCase();
  const extension = ALLOWED_MIME_TYPES.get(value);
  if (!extension) throw new TypeError("Only JPEG, PNG and WebP photos are accepted.");
  return { contentType: value, extension };
}

export async function createStockPhotoUploadPost({
  iamToken,
  signerServiceAccountId,
  bucket = process.env.ASSETS_BUCKET_NAME,
  orgId,
  productId,
  contentType,
  fetchImpl = fetch,
  presignPost = createPresignedPost,
  s3ClientFactory = createS3Client,
  objectId = randomUUID()
}) {
  const safeBucket = validateBucket(bucket);
  const mime = requireAllowedMime(contentType);
  const key = buildStockPhotoKey({
    orgId,
    productId,
    objectId,
    extension: mime.extension
  });
  const credentials = await issueEphemeralStorageCredentials({
    iamToken,
    subjectId: signerServiceAccountId,
    bucket: safeBucket,
    keys: [key],
    action: "s3:PutObject",
    fetchImpl
  });
  const s3 = s3ClientFactory(credentials);
  try {
    const post = await presignPost(s3, {
      Bucket: safeBucket,
      Key: key,
      Expires: PRESIGNED_UPLOAD_TTL_SECONDS,
      Fields: { "Content-Type": mime.contentType },
      Conditions: [
        { key },
        { "Content-Type": mime.contentType },
        ["content-length-range", 1, MAX_PHOTO_BYTES]
      ]
    });
    const hasSessionToken = Object.keys(post.fields || {}).some((field) =>
      field.toLowerCase() === "x-amz-security-token"
    );
    if (!hasSessionToken) {
      throw new Error("Yandex presigned POST is missing the ephemeral credential session token.");
    }
    return {
      key,
      url: post.url,
      fields: post.fields,
      method: "POST",
      maxBytes: MAX_PHOTO_BYTES,
      expiresIn: PRESIGNED_UPLOAD_TTL_SECONDS,
      credentialExpiresAt: credentials.expiresAt
    };
  } finally {
    s3.destroy();
  }
}

export async function createStockPhotoDownloadUrls({
  iamToken,
  signerServiceAccountId,
  bucket = process.env.ASSETS_BUCKET_NAME,
  orgId,
  keys,
  fetchImpl = fetch,
  signUrl = getSignedUrl,
  s3ClientFactory = createS3Client
}) {
  const safeBucket = validateBucket(bucket);
  if (!Array.isArray(keys) || keys.length < 1 || keys.length > MAX_PHOTO_BATCH) {
    throw new RangeError(`Request between 1 and ${MAX_PHOTO_BATCH} photo keys.`);
  }
  const validatedKeys = [...new Set(keys.map((key) =>
    validateStockPhotoKey(key, orgId).key
  ))];

  const credentials = await issueEphemeralStorageCredentials({
    iamToken,
    subjectId: signerServiceAccountId,
    bucket: safeBucket,
    keys: validatedKeys,
    action: "s3:GetObject",
    fetchImpl
  });
  const s3 = s3ClientFactory(credentials);
  try {
    const urls = {};
    for (const key of validatedKeys) {
      const command = new GetObjectCommand({ Bucket: safeBucket, Key: key });
      urls[key] = await signUrl(s3, command, {
        expiresIn: PRESIGNED_READ_TTL_SECONDS
      });
    }
    return {
      urls,
      expiresIn: PRESIGNED_READ_TTL_SECONDS,
      credentialExpiresAt: credentials.expiresAt
    };
  } finally {
    s3.destroy();
  }
}


export async function assertStockPhotoObjectExists({
  iamToken,
  signerServiceAccountId,
  bucket = process.env.ASSETS_BUCKET_NAME,
  orgId,
  key,
  fetchImpl = fetch,
  s3ClientFactory = createS3Client,
  headObject = (client, command) => client.send(command)
}) {
  const safeBucket = validateBucket(bucket);
  const parsed = validateStockPhotoKey(key, orgId);
  const credentials = await issueEphemeralStorageCredentials({
    iamToken,
    subjectId: signerServiceAccountId,
    bucket: safeBucket,
    keys: [parsed.key],
    action: "s3:GetObject",
    fetchImpl
  });
  const s3 = s3ClientFactory(credentials);
  try {
    const result = await headObject(
      s3,
      new HeadObjectCommand({ Bucket: safeBucket, Key: parsed.key })
    );
    const contentType = String(result?.ContentType || "").toLowerCase();
    const contentLength = Number(result?.ContentLength);
    const extension = ALLOWED_MIME_TYPES.get(contentType);
    if (!extension || extension !== parsed.extension ||
        !Number.isSafeInteger(contentLength) ||
        contentLength < 1 || contentLength > MAX_PHOTO_BYTES) {
      throw new TypeError("Uploaded photo does not match the allowed type or size.");
    }
    return {
      key: parsed.key,
      contentType,
      contentLength,
      etag: typeof result.ETag === "string" ? result.ETag : ""
    };
  } finally {
    s3.destroy();
  }
}

export function getPhotoExtensionForMime(contentType) {
  return requireAllowedMime(contentType).extension;
}
