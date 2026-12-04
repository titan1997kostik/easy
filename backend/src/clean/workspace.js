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
      const [matches] = await sql`SELECT product_id FROM app_product_skus
        WHERE org_id = ${orgId} AND sku = ${sku};`;
      if (matches?.length) {
        throw new CleanWorkspaceError("This SKU already exists.", 409, "sku_conflict");
      }
    }

    const productId = randomUUID();
    await sql.begin({ idempotent: true }, async (tx) => {
      if (sku) {
        await tx`INSERT INTO app_product_skus
          (org_id, sku, product_id, created_at)
          VALUES (${orgId}, ${sku}, ${productId}, CurrentUtcTimestamp());`;
      }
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

  async function listStock(principal, { storeId } = {}) {
    requireMember(principal);
    const orgId = normalizeOrgId(principal.org);
    await getOrganization(sql, orgId);
    const store = await getStore(sql, principal, storeId || principal.store);
    const [productRows] = await sql`SELECT product_id, sku, name, category, unit
      FROM app_products WHERE org_id = ${orgId} LIMIT ${MAX_PAGE_SIZE};`;
    const [balanceRows] = await sql`SELECT product_id, quantity
      FROM app_stock_balances WHERE org_id = ${orgId} AND store_id = ${store.store_id};`;
    const balances = new Map((balanceRows || []).map((row) => [
      String(row.product_id), Number(row.quantity)
    ]));
    return (productRows || []).map((product) => ({
      productId: String(product.product_id),
      sku: String(product.sku || ""),
      name: String(product.name),
      category: String(product.category || ""),
      unit: String(product.unit || "шт"),
      quantity: balances.get(String(product.product_id)) || 0
    })).sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }

  async function createStockMovement(principal, input) {
    requireAdmin(principal);
    const orgId = normalizeOrgId(principal.org);
    await getOrganization(sql, orgId);
    const store = await getStore(sql, principal, input?.storeId);
    const productId = normalizeStoreId(input?.productId);
    const quantityDelta = Number(input?.quantityDelta);
    if (!Number.isSafeInteger(quantityDelta) || quantityDelta === 0 ||
        Math.abs(quantityDelta) > 1_000_000) {
      throw new CleanWorkspaceError("Quantity change must be a non-zero integer between -1,000,000 and 1,000,000.");
    }
    const reason = requireText(input?.reason, "Reason", 240);
    const movementId = requireText(input?.idempotencyKey, "Idempotency key", 64);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(movementId)) {
      throw new CleanWorkspaceError("Idempotency key must be a UUID.");
    }

    const [products] = await sql`SELECT product_id, is_active
      FROM app_products WHERE org_id = ${orgId} AND product_id = ${productId};`;
    if (!products?.[0] || products[0].is_active !== true) {
      throw new CleanWorkspaceError("Product is unavailable in this organization.", 404, "product_not_found");
    }

    const request = {
      productId,
      quantityDelta,
      reason,
      storeId: String(store.store_id)
    };

    const existingMovement = async (executor) => {
      const [rows] = await executor`SELECT product_id, quantity_delta, quantity_after, reason
        FROM app_stock_movements
        WHERE org_id = ${orgId} AND store_id = ${store.store_id}
          AND movement_id = ${movementId};`;
      return rows?.[0] || null;
    };

    const verifyReplay = (row) => {
      if (String(row.product_id) !== request.productId ||
          Number(row.quantity_delta) !== request.quantityDelta ||
          String(row.reason) !== request.reason) {
        throw new CleanWorkspaceError("Idempotency key was already used for a different stock operation.", 409, "idempotency_conflict");
      }
      return {
        movementId,
        storeId: String(store.store_id),
        productId,
        quantityDelta,
        quantityAfter: Number(row.quantity_after),
        replayed: true
      };
    };

    const previous = await existingMovement(sql);
    if (previous) return verifyReplay(previous);

    try {
      return await sql.begin({ idempotent: true }, async (tx) => {
        const replay = await existingMovement(tx);
        if (replay) return verifyReplay(replay);

        const [balances] = await tx`SELECT quantity FROM app_stock_balances
          WHERE org_id = ${orgId} AND store_id = ${store.store_id}
            AND product_id = ${productId};`;
        const before = Number(balances?.[0]?.quantity || 0);
        const after = before + quantityDelta;
        if (!Number.isSafeInteger(after) || after < 0 || after > 9_000_000_000) {
          throw new CleanWorkspaceError("The resulting stock balance cannot be negative or exceed the allowed limit.");
        }

        await tx`INSERT INTO app_stock_movements
          (org_id, store_id, movement_id, product_id, related_store_id,
           movement_type, quantity_delta, quantity_after, reason,
           actor_user_id, created_at)
          VALUES (${orgId}, ${store.store_id}, ${movementId}, ${productId},
            "", "adjustment", ${quantityDelta}, ${after}, ${reason},
            ${principal.sub}, CurrentUtcTimestamp());`;
        await tx`UPSERT INTO app_stock_balances
          (org_id, store_id, product_id, quantity, updated_at)
          VALUES (${orgId}, ${store.store_id}, ${productId}, ${after},
            CurrentUtcTimestamp());`;
        await appendAudit(tx, {
          orgId,
          actorUserId: principal.sub,
          entityType: "stock",
          entityId: movementId,
          action: "adjustment",
          details: { ...request, quantityBefore: before, quantityAfter: after }
        });

        return {
          movementId,
          storeId: String(store.store_id),
          productId,
          quantityDelta,
          quantityAfter: after,
          replayed: false
        };
      });
    } catch (error) {
      if (error instanceof CleanWorkspaceError) throw error;
      const replayAfterConflict = await existingMovement(sql);
      if (replayAfterConflict) return verifyReplay(replayAfterConflict);
      throw error;
    }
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
      await tx`INSERT INTO app_users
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
    listStock,
    createStockMovement,
    listUsers,
    createUser
  });
}
