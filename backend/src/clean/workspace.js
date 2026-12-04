import { randomUUID } from "node:crypto";
import { hashPassword, normalizeUsername } from "../lib/password.js";

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/u;
const MAX_PAGE_SIZE = 300;

export class CleanWorkspaceError extends Error {
  constructor(message, statusCode = 400, code = "invalid_request") {
    super(message);
    this.name = "CleanWorkspaceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function requireText(value, name, maxLength, { optional = false } = {}) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text && optional) return "";
  if (!text || text.length > maxLength) {
    throw new CleanWorkspaceError(`${name} is required and must not exceed ${maxLength} characters.`);
  }
  return text;
}

function requireAdmin(principal) {
  if (!principal || principal.role !== "admin") {
    throw new CleanWorkspaceError("Administrator permission is required.", 403, "forbidden");
  }
}

function requireMember(principal) {
  if (!principal || !["admin", "seller"].includes(principal.role)) {
    throw new CleanWorkspaceError("A signed-in organization member is required.", 403, "forbidden");
  }
}

function normalizeOrgId(value) {
  const id = String(value || "");
  if (!ID_RE.test(id)) throw new CleanWorkspaceError("Organization scope is invalid.", 403, "forbidden");
  return id;
}

function normalizeStoreId(value) {
  const id = String(value || "");
  if (!ID_RE.test(id)) throw new CleanWorkspaceError("Store scope is invalid.", 400, "invalid_store");
  return id;
}

async function getOrganization(sql, orgId) {
  const [rows] = await sql`SELECT org_id, name, currency, is_active
    FROM app_organizations WHERE org_id = ${orgId};`;
  const organization = rows?.[0];
  if (!organization || organization.is_active !== true) {
    throw new CleanWorkspaceError("Organization is unavailable.", 403, "organization_unavailable");
  }
  return organization;
}

async function getStore(sql, principal, requestedStoreId) {
  const orgId = normalizeOrgId(principal.org);
  let storeId;
  if (principal.role === "seller") {
    storeId = normalizeStoreId(principal.store);
    if (requestedStoreId && String(requestedStoreId) !== storeId) {
      throw new CleanWorkspaceError("You cannot access another store.", 403, "forbidden");
    }
  } else if (principal.store !== "all" && principal.isSuperAdmin !== true) {
    storeId = normalizeStoreId(principal.store);
    if (requestedStoreId && String(requestedStoreId) !== storeId) {
      throw new CleanWorkspaceError("You cannot access another store.", 403, "forbidden");
    }
  } else {
    storeId = normalizeStoreId(requestedStoreId);
  }

  const [rows] = await sql`SELECT store_id, name, address, is_active
    FROM app_stores WHERE org_id = ${orgId} AND store_id = ${storeId};`;
  const store = rows?.[0];
  if (!store || store.is_active !== true) {
    throw new CleanWorkspaceError("Store is unavailable.", 404, "store_not_found");
  }
  return store;
}

async function appendAudit(sql, {
  orgId, actorUserId, entityType, entityId, action, details
}) {
  await sql`UPSERT INTO app_audit_events
    (org_id, event_id, actor_user_id, entity_type, entity_id,
     action, details_json, created_at)
    VALUES (${orgId}, ${randomUUID()}, ${actorUserId}, ${entityType},
      ${entityId}, ${action}, ${JSON.stringify(details || {})},
      CurrentUtcTimestamp());`;
}

export function createCleanWorkspaceService(sql) {
  if (typeof sql !== "function" || typeof sql.begin !== "function") {
    throw new TypeError("A YDB SQL client is required.");
  }

  async function getWorkspace(principal) {
    requireMember(principal);
    const orgId = normalizeOrgId(principal.org);
    const organization = await getOrganization(sql, orgId);
    const [storeRows] = await sql`SELECT store_id, name, address, is_active
      FROM app_stores WHERE org_id = ${orgId};`;

    let stores = (storeRows || []).filter((store) => store.is_active === true);
    if (principal.role === "seller" ||
        (principal.role === "admin" && principal.store !== "all" && principal.isSuperAdmin !== true)) {
      stores = stores.filter((store) => String(store.store_id) === String(principal.store));
    }

    return {
      organization: {
        id: String(organization.org_id),
        name: String(organization.name),
        currency: String(organization.currency)
      },
      stores: stores.map((store) => ({
        id: String(store.store_id),
        name: String(store.name),
        address: String(store.address || "")
      })),
      canManage: principal.role === "admin"
    };
  }

  async function createStore(principal, input) {
    requireAdmin(principal);
    const orgId = normalizeOrgId(principal.org);
    if (principal.store !== "all" && principal.isSuperAdmin !== true) {
      throw new CleanWorkspaceError("This administrator cannot create stores.", 403, "forbidden");
    }
    await getOrganization(sql, orgId);
    const name = requireText(input?.name, "Store name", 100);
    const address = requireText(input?.address || "", "Address", 200, { optional: true });
    const storeId = randomUUID();

    await sql.begin({ idempotent: true }, async (tx) => {
      await tx`UPSERT INTO app_stores
        (org_id, store_id, name, address, is_active, created_at, updated_at)
        VALUES (${orgId}, ${storeId}, ${name}, ${address}, true,
          CurrentUtcTimestamp(), CurrentUtcTimestamp());`;
      await appendAudit(tx, {
        orgId,
        actorUserId: principal.sub,
        entityType: "store",
        entityId: storeId,
        action: "created",
        details: { name }
      });
    });

    return { id: storeId, name, address, isActive: true };
  }

  async function listProducts(principal, { storeId } = {}) {
    requireMember(principal);
    const orgId = normalizeOrgId(principal.org);
    await getOrganization(sql, orgId);
    if (storeId) await getStore(sql, principal, storeId);
    else if (principal.role === "seller") await getStore(sql, principal, principal.store);

    const [rows] = await sql`SELECT product_id, sku, name, description,
      category, unit, price_kopecks, photo_key, is_active
      FROM app_products WHERE org_id = ${orgId}
      ORDER BY name
      LIMIT ${MAX_PAGE_SIZE};`;

    return (rows || []).filter((row) => row.is_active === true).map((row) => ({
      id: String(row.product_id),
      sku: String(row.sku || ""),
      name: String(row.name),
      description: String(row.description || ""),
      category: String(row.category || ""),
      unit: String(row.unit || "шт"),
      priceKopecks: Number(row.price_kopecks),
      photoKey: row.photo_key == null ? null : String(row.photo_key)
    }));
  }

  async function createProduct(principal, input) {
    requireAdmin(principal);
    const orgId = normalizeOrgId(principal.org);
    await getOrganization(sql, orgId);

    const name = requireText(input?.name, "Product name", 160);
    const sku = requireText(input?.sku || "", "SKU", 64, { optional: true });
    const description = requireText(input?.description || "", "Description", 1000, { optional: true });
    const category = requireText(input?.category || "Без категории", "Category", 80);
    const unit = requireText(input?.unit || "шт", "Unit", 16);
    const priceKopecks = Number(input?.priceKopecks);
    if (!Number.isSafeInteger(priceKopecks) || priceKopecks < 0 || priceKopecks > 9_000_000_000_000) {
      throw new CleanWorkspaceError("Price must be a non-negative integer in kopecks.");
    }
    if (sku) {
      const [matches] = await sql`SELECT product_id FROM app_products
        WHERE org_id = ${orgId} AND sku = ${sku} LIMIT 1;`;
      if (matches?.length) {
        throw new CleanWorkspaceError("This SKU already exists.", 409, "sku_conflict");
      }
    }

    const productId = randomUUID();
    await sql.begin({ idempotent: true }, async (tx) => {
      await tx`UPSERT INTO app_products
        (org_id, product_id, sku, name, description, category, unit,
         price_kopecks, photo_key, is_active, created_by, created_at, updated_at)
        VALUES (${orgId}, ${productId}, ${sku}, ${name}, ${description},
          ${category}, ${unit}, ${priceKopecks}, NULL, true,
          ${principal.sub}, CurrentUtcTimestamp(), CurrentUtcTimestamp());`;
      await appendAudit(tx, {
        orgId,
        actorUserId: principal.sub,
        entityType: "product",
        entityId: productId,
        action: "created",
        details: { name, sku, category, priceKopecks }
      });
    });

    return {
      id: productId, sku, name, description, category, unit, priceKopecks, photoKey: null
    };
  }

  async function listUsers(principal) {
    requireAdmin(principal);
    const orgId = normalizeOrgId(principal.org);
    await getOrganization(sql, orgId);
    const [rows] = await sql`SELECT user_id, username, display_name, role,
      store_id, is_disabled, is_super_admin
      FROM app_users WHERE org_id = ${orgId} LIMIT ${MAX_PAGE_SIZE};`;
    return (rows || []).map((row) => ({
      id: String(row.user_id),
      username: String(row.username),
      displayName: String(row.display_name),
      role: String(row.role),
      storeId: String(row.store_id),
      isDisabled: row.is_disabled === true,
      isSuperAdmin: row.is_super_admin === true
    }));
  }

  async function createUser(principal, input) {
    requireAdmin(principal);
    const orgId = normalizeOrgId(principal.org);
    await getOrganization(sql, orgId);

    const usernameInput = requireText(input?.username, "Username", 128);
    let username;
    try {
      username = normalizeUsername(usernameInput);
    } catch {
      throw new CleanWorkspaceError("Username is invalid.");
    }
    const password = requireText(input?.password, "Password", 1024);
    if (password.length < 12) {
      throw new CleanWorkspaceError("New passwords must contain at least 12 characters.");
    }
    const displayName = requireText(input?.displayName, "Display name", 100);
    const role = input?.role === "admin" ? "admin" : "seller";
    if (role === "admin" && principal.isSuperAdmin !== true) {
      throw new CleanWorkspaceError("Only the main administrator can create another administrator.", 403, "forbidden");
    }

    let storeId = "all";
    if (role === "seller") {
      storeId = normalizeStoreId(input?.storeId);
      await getStore(sql, { ...principal, role: "admin", store: "all" }, storeId);
    }

    const [matches] = await sql`SELECT username FROM app_users WHERE username = ${username};`;
    if (matches?.length) {
      throw new CleanWorkspaceError("This username already exists.", 409, "username_conflict");
    }
    const passwordHash = await hashPassword(password);
    const userId = randomUUID();

    await sql.begin({ idempotent: true }, async (tx) => {
      await tx`UPSERT INTO app_users
        (username, user_id, password_hash, display_name, role, is_super_admin,
         org_id, store_id, is_disabled, created_at, updated_at)
        VALUES (${username}, ${userId}, ${passwordHash}, ${displayName},
          ${role}, false, ${orgId}, ${storeId}, false,
          CurrentUtcTimestamp(), CurrentUtcTimestamp());`;
      await appendAudit(tx, {
        orgId,
        actorUserId: principal.sub,
        entityType: "user",
        entityId: userId,
        action: "created",
        details: { username, role, storeId }
      });
    });

    return { id: userId, username, displayName, role, storeId, isDisabled: false };
  }

  return Object.freeze({
    getWorkspace,
    createStore,
    listProducts,
    createProduct,
    listUsers,
    createUser
  });
}
