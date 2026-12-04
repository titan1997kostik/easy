const DEFAULT_ENDPOINT = "https://storage.yandexcloud.net";
export const MAX_OBJECT_BYTES = 10 * 1024 * 1024;
const ALLOWED_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf"
]);

function validateScopePart(value, name) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/u.test(value)) {
    throw new TypeError(`${name} is invalid.`);
  }
  return value;
}

export function buildObjectKey({ orgId, storeId, filePath }) {
  const org = validateScopePart(orgId, "orgId");
  const store = validateScopePart(storeId, "storeId");
  if (typeof filePath !== "string" || !filePath || filePath.length > 700 ||
      filePath.startsWith("/") || filePath.includes("\\") ||
      filePath.split("/").some((part) => !part || part === "." || part === ".." ||
        !/^[A-Za-z0-9._-]{1,128}$/u.test(part))) {
    throw new TypeError("filePath is invalid.");
  }
  return `orgs/${org}/stores/${store}/${filePath}`;
}

function assertToken(token) {
  if (typeof token !== "string" || token.length < 20) {
    throw new Error("Yandex Cloud IAM token is unavailable.");
  }
}

function assertBucket(bucket) {
  if (typeof bucket !== "string" ||
      !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u.test(bucket)) {
    throw new TypeError("Object Storage bucket name is invalid.");
  }
}

async function requestObject({ token, bucket, key, method, body, contentType, endpoint }) {
  assertToken(token);
  assertBucket(bucket);
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`${endpoint}/${bucket}/${encodedKey}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(contentType ? { "Content-Type": contentType } : {})
    },
    body,
    signal: AbortSignal.timeout(20_000)
  });
  if (!response.ok) {
    const error = new Error(`Yandex Object Storage returned HTTP ${response.status}.`);
    error.statusCode = response.status === 404 ? 404 : 502;
    throw error;
  }
  return response;
}

export async function putObject({
  token,
  bucket = process.env.ASSETS_BUCKET_NAME,
  orgId,
  storeId,
  filePath,
  body,
  contentType,
  endpoint = DEFAULT_ENDPOINT
}) {
  const key = buildObjectKey({ orgId, storeId, filePath });
  const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body ?? "");
  if (!bytes.length || bytes.length > MAX_OBJECT_BYTES) {
    throw new RangeError("Object size must be between 1 byte and 10 MiB.");
  }
  if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
    throw new TypeError("Content-Type is not allowed.");
  }
  const response = await requestObject({
    token, bucket, key, method: "PUT", body: bytes, contentType, endpoint
  });
  return { key, etag: response.headers.get("etag") };
}

export async function getObject({
  token,
  bucket = process.env.ASSETS_BUCKET_NAME,
  orgId,
  storeId,
  filePath,
  endpoint = DEFAULT_ENDPOINT
}) {
  const key = buildObjectKey({ orgId, storeId, filePath });
  const response = await requestObject({
    token, bucket, key, method: "GET", endpoint
  });
  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > MAX_OBJECT_BYTES) {
    throw new RangeError("Stored object exceeds the 10 MiB download limit.");
  }
  const body = Buffer.from(await response.arrayBuffer());
  if (body.length > MAX_OBJECT_BYTES) {
    throw new RangeError("Stored object exceeds the 10 MiB download limit.");
  }
  return {
    key,
    body,
    contentType: response.headers.get("content-type") || "application/octet-stream"
  };
}
