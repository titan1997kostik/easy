const ORG_ID_RE = /^[A-Za-z0-9_-]{1,64}$/u;
const PRODUCT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/u;
const PHOTO_KEY_RE = /^stock-products\/([A-Za-z0-9_-]{1,64})\/([A-Za-z0-9_-]{1,64})\/([0-9a-f-]{36})\.(jpg|png|webp)$/iu;

export class FileScopeError extends Error {
  constructor(message = "File access is not allowed.") {
    super(message);
    this.name = "FileScopeError";
    this.statusCode = 403;
  }
}

export function normalizeOrgId(value) {
  if (typeof value !== "string" || !ORG_ID_RE.test(value)) {
    throw new FileScopeError("Organization or store scope is invalid.");
  }
  return value;
}

export function normalizeProductId(value) {
  if (typeof value !== "string" || !PRODUCT_ID_RE.test(value)) {
    throw new FileScopeError("Product ID is invalid.");
  }
  return value;
}

export function buildStockPhotoKey({ orgId, productId, objectId, extension }) {
  const org = normalizeOrgId(orgId);
  const product = normalizeProductId(productId);
  if (typeof objectId !== "string" ||
      !/^[0-9a-f-]{36}$/iu.test(objectId) ||
      !["jpg", "png", "webp"].includes(String(extension).toLowerCase())) {
    throw new TypeError("Stock photo object identity is invalid.");
  }
  return `stock-products/${org}/${product}/${objectId}.${String(extension).toLowerCase()}`;
}

export function validateStockPhotoKey(key, expectedOrgId) {
  const orgId = normalizeOrgId(expectedOrgId);
  if (typeof key !== "string" || key.length > 512) {
    throw new FileScopeError("Photo key is invalid.");
  }
  const match = PHOTO_KEY_RE.exec(key);
  if (!match || match[1] !== orgId) {
    throw new FileScopeError("Photo key is outside the authorized organization.");
  }
  return { orgId, productId: match[2], objectId: match[3], extension: match[4].toLowerCase(), key };
}

export async function assertPhotoKeyProductScope(dataStore, key, expectedOrgId) {
  const parsed = validateStockPhotoKey(key, expectedOrgId);
  const product = await dataStore.get(`stock_products_data/${parsed.productId}`);
  if (!product || typeof product !== "object" ||
      String(product.org || "mine") !== parsed.orgId) {
    throw new FileScopeError("Photo does not belong to an accessible stock product.");
  }
  return parsed;
}

export async function resolvePhotoOrgScope(principal, dataStore, requestedOrgId) {
  if (!principal || !["admin", "seller"].includes(principal.role)) {
    throw new FileScopeError();
  }

  let orgId;
  if (principal.isSuperAdmin === true) {
    orgId = normalizeOrgId(String(requestedOrgId || principal.org || ""));
  } else if (principal.role === "seller") {
    const storeId = normalizeOrgId(String(principal.store || ""));
    const storeName = await dataStore.get(`stores_data/${storeId}`);
    if (storeName === null || storeName === undefined) {
      throw new FileScopeError("Seller store does not exist.");
    }
    const storeOrg = await dataStore.get(`store_orgs_data/${storeId}`);
    orgId = normalizeOrgId(String(storeOrg || "mine"));
    if (requestedOrgId != null && String(requestedOrgId) !== orgId) {
      throw new FileScopeError("You cannot access another organization.");
    }
  } else {
    orgId = normalizeOrgId(String(principal.org || "mine"));
    if (requestedOrgId != null && String(requestedOrgId) !== orgId) {
      throw new FileScopeError("You cannot access another organization.");
    }
  }

  if (orgId !== "mine") {
    const organization = await dataStore.get(`orgs_data/${orgId}`);
    if (organization === null || organization === undefined) {
      throw new FileScopeError("Organization does not exist.");
    }
  }

  return orgId;
}
