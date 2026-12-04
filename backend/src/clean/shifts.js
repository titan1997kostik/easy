import { createHash, randomUUID } from "node:crypto";

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/u;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const MAX_AMOUNT_KOPECKS = 9_000_000_000_000;

export class CleanShiftsError extends Error {
  constructor(message, statusCode = 400, code = "invalid_shift_request") {
    super(message);
    this.name = "CleanShiftsError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function requireMember(principal) {
  if (!principal || !["admin", "seller"].includes(principal.role)) {
    throw new CleanShiftsError("A signed-in organization member is required.", 403, "forbidden");
  }
}

function normalizeId(value, label) {
  const id = String(value || "");
  if (!ID_RE.test(id)) throw new CleanShiftsError(`${label} is invalid.`);
  return id;
}

function requireText(value, label, maxLength, { optional = false } = {}) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text && optional) return "";
  if (!text || text.length > maxLength) {
    throw new CleanShiftsError(`${label} is required and must not exceed ${maxLength} characters.`);
  }
  return text;
}

function normalizeAmount(value, label) {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_AMOUNT_KOPECKS) {
    throw new CleanShiftsError(`${label} must be a non-negative integer number of kopecks.`);
  }
  return amount;
}

async function resolveOrganization(sql, orgId) {
  const [rows] = await sql`SELECT org_id, currency, is_active
    FROM app_organizations WHERE org_id = ${orgId};`;
  const organization = rows?.[0];
  if (!organization || organization.is_active !== true) {
    throw new CleanShiftsError("Organization is unavailable.", 403, "organization_unavailable");
  }
  return organization;
}

async function resolveStore(sql, principal, requestedStoreId) {
  const orgId = normalizeId(principal.org, "Organization");
  let storeId;
  if (principal.role === "seller") {
    storeId = normalizeId(principal.store, "Store");
    if (requestedStoreId && String(requestedStoreId) !== storeId) {
      throw new CleanShiftsError("You cannot access another store.", 403, "forbidden");
    }
  } else if (principal.store !== "all" && principal.isSuperAdmin !== true) {
    storeId = normalizeId(principal.store, "Store");
    if (requestedStoreId && String(requestedStoreId) !== storeId) {
      throw new CleanShiftsError("You cannot access another store.", 403, "forbidden");
    }
  } else {
    storeId = normalizeId(requestedStoreId, "Store");
  }

  const [rows] = await sql`SELECT store_id, is_active
    FROM app_stores WHERE org_id = ${orgId} AND store_id = ${storeId};`;
  if (!rows?.[0] || rows[0].is_active !== true) {
    throw new CleanShiftsError("Store is unavailable.", 404, "store_not_found");
  }
  return { orgId, storeId };
}

function normalizeOpenInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new CleanShiftsError("Shift opening body must be an object.");
  }
  const shiftId = String(input.shiftId || "");
  if (!UUID_RE.test(shiftId)) {
    throw new CleanShiftsError("A UUID shiftId is required for safe retry.");
  }
  const openingCashKopecks = normalizeAmount(input.openingCashKopecks, "Opening cash");
  const note = requireText(input.note || "", "Note", 500, { optional: true });
  const requestHash = createHash("sha256")
    .update(JSON.stringify({ openingCashKopecks, note }))
    .digest("hex");
  return { shiftId, openingCashKopecks, note, requestHash };
}

function normalizeCloseInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new CleanShiftsError("Shift closing body must be an object.");
  }
  const shiftId = String(input.shiftId || "");
  if (!UUID_RE.test(shiftId)) {
    throw new CleanShiftsError("A UUID shiftId is required.");
  }
  const closingCashKopecks = normalizeAmount(input.closingCashKopecks, "Closing cash");
  const note = requireText(input.note || "", "Note", 500, { optional: true });
  const requestHash = createHash("sha256")
    .update(JSON.stringify({ closingCashKopecks, note }))
    .digest("hex");
  return { shiftId, closingCashKopecks, note, requestHash };
}

function mapShift(row) {
  return {
    id: String(row.shift_id),
    storeId: String(row.store_id),
    status: String(row.status),
    openedBy: String(row.opened_by),
    closedBy: String(row.closed_by || ""),
    openingCashKopecks: Number(row.opening_cash_kopecks),
    openingExpectedCashKopecks: Number(row.opening_expected_cash_kopecks),
    openingVarianceKopecks: Number(row.opening_variance_kopecks),
    closingCashKopecks: Number(row.closing_cash_kopecks),
    expectedCashKopecks: Number(row.expected_cash_kopecks),
    varianceKopecks: Number(row.variance_kopecks),
    openedAt: row.opened_at,
    closedAt: row.closed_at || null,
    note: String(row.note || "")
  };
}

async function findShift(sql, orgId, storeId, shiftId) {
  const [rows] = await sql`SELECT shift_id, store_id, status, opened_by, closed_by,
    opening_cash_kopecks, opening_expected_cash_kopecks, opening_variance_kopecks,
    closing_cash_kopecks, expected_cash_kopecks, variance_kopecks,
    opening_request_hash, closing_request_hash, opened_at, closed_at, note
    FROM app_store_shifts
    WHERE org_id = ${orgId} AND store_id = ${storeId} AND shift_id = ${shiftId};`;
  return rows?.[0] || null;
}

async function findActive(sql, orgId, storeId) {
  const [rows] = await sql`SELECT shift_id, revision FROM app_active_shifts
    WHERE org_id = ${orgId} AND store_id = ${storeId};`;
  return rows?.[0] || null;
}

async function readCashTotal(sql, orgId, storeId) {
  const [rows] = await sql`SELECT SUM(amount_kopecks) AS cash_total_kopecks
    FROM app_cash_entries WHERE org_id = ${orgId} AND store_id = ${storeId};`;
  const value = rows?.[0]?.cash_total_kopecks;
  return value == null ? 0 : Number(value);
}

async function readShiftMovements(sql, orgId, storeId, openedAt, closedAt = null) {
  const [rows] = closedAt
    ? await sql`SELECT entry_type, SUM(amount_kopecks) AS amount_kopecks
        FROM app_cash_entries
        WHERE org_id = ${orgId} AND store_id = ${storeId}
          AND created_at >= ${openedAt} AND created_at <= ${closedAt}
        GROUP BY entry_type;`
    : await sql`SELECT entry_type, SUM(amount_kopecks) AS amount_kopecks
        FROM app_cash_entries
        WHERE org_id = ${orgId} AND store_id = ${storeId}
          AND created_at >= ${openedAt}
          AND created_at <= CurrentUtcTimestamp()
        GROUP BY entry_type;`;
  return (rows || []).map((row) => ({
    entryType: String(row.entry_type),
    amountKopecks: Number(row.amount_kopecks || 0)
  }));
}

export function createCleanShiftsService(sql) {
  if (typeof sql !== "function" || typeof sql.begin !== "function") {
    throw new TypeError("A YDB SQL client is required.");
  }

  async function listShifts(principal, { storeId, limit = 50 } = {}) {
    requireMember(principal);
    const scope = await resolveStore(sql, principal, storeId);
    const boundedLimit = Math.max(1, Math.min(100, Number(limit) || 50));
    const [rows] = principal.role === "seller"
      ? await sql`SELECT shift_id, store_id, status, opened_by, closed_by,
          opening_cash_kopecks, opening_expected_cash_kopecks, opening_variance_kopecks,
          closing_cash_kopecks, expected_cash_kopecks, variance_kopecks,
          opened_at, closed_at, note
          FROM app_store_shifts
          WHERE org_id = ${scope.orgId} AND store_id = ${scope.storeId}
            AND opened_by = ${principal.sub}
          ORDER BY opened_at DESC LIMIT ${boundedLimit};`
      : await sql`SELECT shift_id, store_id, status, opened_by, closed_by,
          opening_cash_kopecks, opening_expected_cash_kopecks, opening_variance_kopecks,
          closing_cash_kopecks, expected_cash_kopecks, variance_kopecks,
          opened_at, closed_at, note
          FROM app_store_shifts
          WHERE org_id = ${scope.orgId} AND store_id = ${scope.storeId}
          ORDER BY opened_at DESC LIMIT ${boundedLimit};`;
    return (rows || []).map(mapShift);
  }

  async function getShiftReport(principal, { storeId, shiftId } = {}) {
    requireMember(principal);
    const scope = await resolveStore(sql, principal, storeId);
    const id = String(shiftId || "");
    if (!UUID_RE.test(id)) throw new CleanShiftsError("A UUID shiftId is required.");
    const row = await findShift(sql, scope.orgId, scope.storeId, id);
    if (!row) throw new CleanShiftsError("Shift was not found in this store.", 404, "shift_not_found");
    if (principal.role === "seller" && String(row.opened_by) !== String(principal.sub)) {
      throw new CleanShiftsError("You can view only your own shifts.", 403, "forbidden");
    }

    const cashMovements = await readShiftMovements(sql, scope.orgId, scope.storeId, row.opened_at, row.closed_at);
    const movementsTotal = cashMovements.reduce((sum, item) => sum + item.amountKopecks, 0);
    const expectedCashKopecks = String(row.status) === "closed"
      ? Number(row.expected_cash_kopecks)
      : Number(row.opening_cash_kopecks) + movementsTotal;

    return {
      ...mapShift(row),
      expectedCashKopecks,
      cashMovements,
      cashMovementTotalKopecks: movementsTotal
    };
  }

  async function openShift(principal, input) {
    requireMember(principal);
    const scope = await resolveStore(sql, principal, input?.storeId);
    const organization = await resolveOrganization(sql, scope.orgId);
    const shift = normalizeOpenInput(input);

    const replayOrConflict = async (row) => {
      if (String(row.opening_request_hash) !== shift.requestHash) {
        throw new CleanShiftsError(
          "Shift ID was already used for another opening request.",
          409,
          "idempotency_conflict"
        );
      }
      if (String(row.status) !== "open") {
        throw new CleanShiftsError("This shift has already been closed.", 409, "shift_already_closed");
      }
      const active = await findActive(sql, scope.orgId, scope.storeId);
      if (!active || String(active.shift_id) !== shift.shiftId) {
        throw new CleanShiftsError("This shift is no longer active.", 409, "shift_not_active");
      }
      return { ...mapShift(row), currency: String(organization.currency), replayed: true };
    };

    const previous = await findShift(sql, scope.orgId, scope.storeId, shift.shiftId);
    if (previous) return replayOrConflict(previous);

    try {
      const result = await sql.begin({ idempotent: true }, async (tx) => {
        const existing = await findShift(tx, scope.orgId, scope.storeId, shift.shiftId);
        if (existing) return replayOrConflict(existing);

        const active = await findActive(tx, scope.orgId, scope.storeId);
        if (active) {
          throw new CleanShiftsError("A shift is already open for this store.", 409, "active_shift_exists");
        }

        const expectedCashKopecks = await readCashTotal(tx, scope.orgId, scope.storeId);
        const openingVarianceKopecks = shift.openingCashKopecks - expectedCashKopecks;

        await tx`INSERT INTO app_store_shifts
          (org_id, store_id, shift_id, status, opened_by, closed_by,
           opening_cash_kopecks, opening_expected_cash_kopecks, opening_variance_kopecks,
           closing_cash_kopecks, expected_cash_kopecks, variance_kopecks,
           opening_request_hash, closing_request_hash, opened_at, closed_at, note)
          VALUES (${scope.orgId}, ${scope.storeId}, ${shift.shiftId}, "open",
            ${principal.sub}, "", ${shift.openingCashKopecks},
            ${expectedCashKopecks}, ${openingVarianceKopecks},
            0, 0, 0, ${shift.requestHash}, "", CurrentUtcTimestamp(), NULL,
            ${shift.note});`;

        await tx`INSERT INTO app_active_shifts
          (org_id, store_id, shift_id, revision)
          VALUES (${scope.orgId}, ${scope.storeId}, ${shift.shiftId}, 1);`;

        await tx`UPSERT INTO app_audit_events
          (org_id, event_id, actor_user_id, entity_type, entity_id,
           action, details_json, created_at)
          VALUES (${scope.orgId}, ${randomUUID()}, ${principal.sub}, "store_shift",
            ${shift.shiftId}, "opened", ${JSON.stringify({
              storeId: scope.storeId,
              openingCashKopecks: shift.openingCashKopecks,
              expectedCashKopecks,
              varianceKopecks: openingVarianceKopecks
            })}, CurrentUtcTimestamp());`;

        return {
          shiftId: shift.shiftId,
          storeId: scope.storeId,
          status: "open",
          openingCashKopecks: shift.openingCashKopecks,
          openingExpectedCashKopecks: expectedCashKopecks,
          openingVarianceKopecks,
          currency: String(organization.currency),
          replayed: false
        };
      });
      return result;
    } catch (error) {
      if (error instanceof CleanShiftsError) throw error;
      const [active] = await sql`SELECT shift_id FROM app_active_shifts
        WHERE org_id = ${scope.orgId} AND store_id = ${scope.storeId};`;
      const activeShiftId = active?.[0]?.shift_id;
      if (String(activeShiftId || "") === shift.shiftId) {
        const committed = await findShift(sql, scope.orgId, scope.storeId, shift.shiftId);
        if (committed) return replayOrConflict(committed);
      }
      throw error;
    }
  }

  async function closeShift(principal, input) {
    requireMember(principal);
    const scope = await resolveStore(sql, principal, input?.storeId);
    const organization = await resolveOrganization(sql, scope.orgId);
    const close = normalizeCloseInput(input);

    const ensureCanClose = (row) => {
      if (principal.role === "seller" && String(row.opened_by) !== String(principal.sub)) {
        throw new CleanShiftsError("Only the employee who opened this shift can close it.", 403, "forbidden");
      }
    };
    const replayClosed = (row) => {
      ensureCanClose(row);
      if (String(row.status) !== "closed") return null;
      if (String(row.closing_request_hash) !== close.requestHash) {
        throw new CleanShiftsError(
          "Shift was already closed with different cash values.",
          409,
          "idempotency_conflict"
        );
      }
      return {
        shiftId: close.shiftId,
        storeId: scope.storeId,
        status: "closed",
        closingCashKopecks: Number(row.closing_cash_kopecks),
        expectedCashKopecks: Number(row.expected_cash_kopecks),
        varianceKopecks: Number(row.variance_kopecks),
        currency: String(organization.currency),
        replayed: true
      };
    };

    const previous = await findShift(sql, scope.orgId, scope.storeId, close.shiftId);
    if (!previous) throw new CleanShiftsError("Shift was not found in this store.", 404, "shift_not_found");
    const previousReplay = replayClosed(previous);
    if (previousReplay) return previousReplay;

    let result;
    try {
      result = await sql.begin({ idempotent: true }, async (tx) => {
        const row = await findShift(tx, scope.orgId, scope.storeId, close.shiftId);
        if (!row) throw new CleanShiftsError("Shift was not found in this store.", 404, "shift_not_found");
        const replay = replayClosed(row);
        if (replay) return replay;
        ensureCanClose(row);

        const active = await findActive(tx, scope.orgId, scope.storeId);
        if (!active || String(active.shift_id) !== close.shiftId || String(row.status) !== "open") {
          throw new CleanShiftsError("This shift is no longer active.", 409, "shift_not_active");
        }

        const [movementRows] = await tx`SELECT SUM(amount_kopecks) AS cash_movement_total_kopecks
          FROM app_cash_entries
          WHERE org_id = ${scope.orgId} AND store_id = ${scope.storeId}
            AND created_at >= ${row.opened_at}
            AND created_at <= CurrentUtcTimestamp();`;
        const movementValue = movementRows?.[0]?.cash_movement_total_kopecks;
        const movementTotal = movementValue == null ? 0 : Number(movementValue);
        const expectedCashKopecks = Number(row.opening_cash_kopecks) + movementTotal;
        const varianceKopecks = close.closingCashKopecks - expectedCashKopecks;
        const adminOverride = principal.role === "admin" &&
          String(row.opened_by) !== String(principal.sub);

        await tx`UPDATE app_store_shifts SET
          status = "closed",
          closed_by = ${principal.sub},
          closing_cash_kopecks = ${close.closingCashKopecks},
          expected_cash_kopecks = ${expectedCashKopecks},
          variance_kopecks = ${varianceKopecks},
          closing_request_hash = ${close.requestHash},
          note = ${close.note || String(row.note || "")},
          closed_at = CurrentUtcTimestamp()
          WHERE org_id = ${scope.orgId} AND store_id = ${scope.storeId}
            AND shift_id = ${close.shiftId};`;

        await tx`DELETE FROM app_active_shifts
          WHERE org_id = ${scope.orgId} AND store_id = ${scope.storeId}
            AND shift_id = ${close.shiftId};`;

        await tx`UPSERT INTO app_audit_events
          (org_id, event_id, actor_user_id, entity_type, entity_id,
           action, details_json, created_at)
          VALUES (${scope.orgId}, ${randomUUID()}, ${principal.sub}, "store_shift",
            ${close.shiftId}, "closed", ${JSON.stringify({
              storeId: scope.storeId,
              openingCashKopecks: Number(row.opening_cash_kopecks),
              closingCashKopecks: close.closingCashKopecks,
              expectedCashKopecks,
              varianceKopecks,
              adminOverride
            })}, CurrentUtcTimestamp());`;

        return {
          shiftId: close.shiftId,
          storeId: scope.storeId,
          status: "closed",
          openingCashKopecks: Number(row.opening_cash_kopecks),
          closingCashKopecks: close.closingCashKopecks,
          expectedCashKopecks,
          varianceKopecks,
          currency: String(organization.currency),
          replayed: false
        };
      });
    } catch (error) {
      if (error instanceof CleanShiftsError) throw error;
      const committed = await findShift(sql, scope.orgId, scope.storeId, close.shiftId);
      if (committed) {
        const replay = replayClosed(committed);
        if (replay) return replay;
      }
      throw error;
    }
    return result;
  }

  return Object.freeze({ listShifts, getShiftReport, openShift, closeShift });
}
