import { randomUUID } from "node:crypto";
import {
  FileScopeError,
  validateStockPhotoKey
} from "../storage/file-scope.js";
import {
  assertStockPhotoObjectExists,
  createStockPhotoDownloadUrls,
  createStockPhotoUploadPost
} from "../storage/presigned-urls.js";

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/u;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export class CleanFilesError extends Error {
  constructor(message, statusCode = 400, code = "invalid_file_request") {
    super(message);
    this.name = "CleanFilesError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function requireMember(principal) {
  if (!principal || !["admin", "seller"].includes(principal.role)) {
    throw new CleanFilesError("A signed-in organization member is required.", 403, "forbidden");
  }
}

function requireAdmin(principal) {
  if (!principal || principal.role !== "admin") {
    throw new CleanFilesError("Administrator permission is required.", 403, "forbidden");
  }
}

function normalizeId(value, label) {
  const id = String(value || "");
  if (!ID_RE.test(id)) throw new CleanFilesError(`${label} is invalid.`);
  return id;
}

// Keep storage-scope validation inside the clean API's public error contract.
function parsePhotoKey(key, orgId) {
  try {
    return validateStockPhotoKey(key, orgId);
  } catch (error) {
    if (error instanceof FileScopeError) {
      throw new CleanFilesError(
        error.message,
        error.statusCode || 403,
        "forbidden"
      );
    }
    throw error;
  }
}

async function resolveOrganization(sql, orgId) {
  const [rows] = await sql`SELECT org_id, is_active
    FROM app_organizations WHERE org_id = ${orgId};`;
  const org = rows?.[0];
  if (!org || org.is_active !== true) {
    throw new CleanFilesError("Organization is unavailable.", 403, "organization_unavailable");
  }
}

async function resolvePrincipalScope(sql, principal) {
  requireMember(principal);
  const orgId = normalizeId(principal.org, "Organization");
  await resolveOrganization(sql, orgId);

  if (principal.role === "seller" ||
      (principal.role === "admin" && principal.store !== "all" && principal.isSuperAdmin !== true)) {
    const storeId = normalizeId(principal.store, "Store");
    const [stores] = await sql`SELECT store_id, is_active
      FROM app_stores WHERE org_id = ${orgId} AND store_id = ${storeId};`;
    if (!stores?.[0] || stores[0].is_active !== true) {
      throw new CleanFilesError("Store is unavailable.", 403, "store_unavailable");
    }
  }

  return orgId;
}

async function requireProduct(sql, orgId, productId) {
  const id = normalizeId(productId, "Product");
  const [rows] = await sql`SELECT product_id, is_active
    FROM app_products WHERE org_id = ${orgId} AND product_id = ${id};`;
  const product = rows?.[0];
  if (!product || product.is_active !== true) {
    throw new CleanFilesError("Product is unavailable in this organization.", 404, "product_not_found");
  }
  return id;
}

function requireStorageConfiguration({
  iamToken,
  signerServiceAccountId,
  bucket
}) {
  if (typeof iamToken !== "string" || !iamToken.trim()) {
    throw new Error("Yandex Cloud runtime IAM token is unavailable.");
  }
  if (typeof signerServiceAccountId !== "string" || !signerServiceAccountId.trim()) {
    throw new Error("Object Storage signer service account is not configured.");
  }
  if (typeof bucket !== "string" || !bucket.trim()) {
    throw new Error("Object Storage bucket is not configured.");
  }
}

export function createCleanFilesService(sql, {
  iamToken = "",
  signerServiceAccountId = process.env.OBJECT_STORAGE_SIGNER_SERVICE_ACCOUNT_ID || "",
  bucket = process.env.ASSETS_BUCKET_NAME || "",
  uploadPost = createStockPhotoUploadPost,
  downloadUrls = createStockPhotoDownloadUrls,
  headObject = assertStockPhotoObjectExists
} = {}) {
  if (typeof sql !== "function" || typeof sql.begin !== "function") {
    throw new TypeError("A YDB SQL client is required.");
  }

  async function createUploadPolicy(principal, input) {
    requireAdmin(principal);
    const orgId = await resolvePrincipalScope(sql, principal);
    const productId = await requireProduct(sql, orgId, input?.productId);
    if (typeof input?.contentType !== "string") {
      throw new CleanFilesError("A photo content type is required.");
    }
    requireStorageConfiguration({ iamToken, signerServiceAccountId, bucket });
    const policy = await uploadPost({
      iamToken,
      signerServiceAccountId,
      bucket,
      orgId,
      productId,
      contentType: input.contentType
    });
    return {
      objectKey: policy.key,
      url: policy.url,
      fields: policy.fields,
      method: "POST",
      maxBytes: policy.maxBytes,
      expiresIn: policy.expiresIn
    };
  }

  async function createDownloadUrls(principal, input) {
    const orgId = await resolvePrincipalScope(sql, principal);
    if (!Array.isArray(input?.keys) || input.keys.length < 1 || input.keys.length > 5 ||
        input.keys.some((key) => typeof key !== "string")) {
      throw new CleanFilesError("Request between 1 and 5 photo object keys.");
    }

    const keys = [...new Set(input.keys)];
    for (const key of keys) {
      const parsed = parsePhotoKey(key, orgId);
      await requireProduct(sql, orgId, parsed.productId);
    }

    requireStorageConfiguration({ iamToken, signerServiceAccountId, bucket });
    return downloadUrls({
      iamToken,
      signerServiceAccountId,
      bucket,
      orgId,
      keys
    });
  }

  async function linkProductPhoto(principal, input) {
    requireAdmin(principal);
    const orgId = await resolvePrincipalScope(sql, principal);
    const productId = await requireProduct(sql, orgId, input?.productId);
    if (typeof input?.key !== "string") {
      throw new CleanFilesError("A photo object key is required.");
    }
    const parsed = parsePhotoKey(input.key, orgId);
    if (parsed.productId !== productId) {
      throw new CleanFilesError("Photo object key does not belong to this product.", 403, "forbidden");
    }
    requireStorageConfiguration({ iamToken, signerServiceAccountId, bucket });

    let object;
    try {
      object = await headObject({
        iamToken,
        signerServiceAccountId,
        bucket,
        orgId,
        key: parsed.key
      });
    } catch {
      throw new CleanFilesError("Photo upload was not found or did not pass file validation.", 400, "photo_not_verified");
    }

    const auditId = randomUUID();
    await sql.begin({ idempotent: true }, async (tx) => {
      await tx`UPDATE app_products SET photo_key = ${parsed.key},
        updated_at = CurrentUtcTimestamp()
        WHERE org_id = ${orgId} AND product_id = ${productId};`;
      await tx`UPSERT INTO app_audit_events
        (org_id, event_id, actor_user_id, entity_type, entity_id,
         action, details_json, created_at)
        VALUES (${orgId}, ${auditId}, ${principal.sub}, "product",
          ${productId}, "photo_linked",
          ${JSON.stringify({
            key: parsed.key,
            contentType: object.contentType,
            contentLength: object.contentLength
          })}, CurrentUtcTimestamp());`;
    });

    return {
      productId,
      photoKey: parsed.key,
      contentType: object.contentType,
      contentLength: object.contentLength
    };
  }

  return Object.freeze({
    createUploadPolicy,
    createDownloadUrls,
    linkProductPhoto
  });
}
