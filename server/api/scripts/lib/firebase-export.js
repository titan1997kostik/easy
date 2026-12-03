'use strict';

const REQUIRED_FIREBASE_ROOTS = Object.freeze([
  'users_data','orgs_data','stores_data','store_orgs_data','products_catalog_data',
  'stock_products_data','stock_balances_data','stock_movements_data','store_directions_data',
  'sales_data','expenses_data','breaks_data','store_shifts_data','store_shifts_history',
  'cash_adjustments_data','cash_collections_data','return_events_data','salary_expenses_data',
  'salary_ledger_data','salary_payments_data','recurring_expenses_data','tasks_data',
  'sale_purchase_costs_data','purchase_journal_data','audit_log_data','deleted_stores_data',
  'store_reset_data','deleted_sales_data','deleted_expenses_data','deleted_user_ids_data',
  'deleted_super_admins_data','sales_plans_data','system_settings','admin_personal_tasks_data'
]);

const OPTIONAL_FIREBASE_ROOTS = Object.freeze([
  'community_game_data',
  'community_messages_data',
  'purchase_suppliers_data',
  'store_category_stock_thresholds',
  'stock_move_queue_data'
]);

// These records are short-lived concurrency locks. Never copy them into the
// new system: every lock must be recreated empty at the cutover boundary.
const TRANSIENT_FIREBASE_ROOTS = Object.freeze([
  'return_operation_locks',
  'salary_operation_locks',
  'stock_sale_locks'
]);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeFirebaseExport(source) {
  if (!isObject(source)) throw new TypeError('Firebase export root must be a JSON object');
  const sanitized = JSON.parse(JSON.stringify(source));
  let removedPasswordFields = 0;
  const users = sanitized.users_data;

  if (isObject(users)) {
    for (const user of Object.values(users)) {
      if (!isObject(user)) continue;
      if (Object.prototype.hasOwnProperty.call(user, 'password')) {
        delete user.password;
        user.passwordResetRequired = true;
        removedPasswordFields += 1;
      }
    }
  }

  const removedTransientRoots = [];
  for (const root of TRANSIENT_FIREBASE_ROOTS) {
    if (Object.prototype.hasOwnProperty.call(sanitized, root)) {
      delete sanitized[root];
      removedTransientRoots.push(root);
    }
  }

  return { sanitized, removedPasswordFields, removedTransientRoots };
}

function findMissingRoots(source, requiredRoots = REQUIRED_FIREBASE_ROOTS) {
  return requiredRoots.filter((root) =>
    !Object.prototype.hasOwnProperty.call(source, root) ||
    source[root] === null ||
    source[root] === undefined
  );
}

function toStagingEntries(value) {
  if (isObject(value) || Array.isArray(value)) return Object.entries(value);
  return [['__root__', value]];
}

function findMissingOptionalRoots(source, optionalRoots = OPTIONAL_FIREBASE_ROOTS) {
  return optionalRoots.filter((root) =>
    !Object.prototype.hasOwnProperty.call(source, root) ||
    source[root] === null ||
    source[root] === undefined
  );
}

function summarizeFirebaseExport(source) {
  const summary = {};
  for (const [root, value] of Object.entries(source)) {
    summary[root] = {
      topLevelEntries: isObject(value) || Array.isArray(value) ? Object.keys(value).length : 0,
      valueType: Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value
    };
  }
  return summary;
}

module.exports = { REQUIRED_FIREBASE_ROOTS, OPTIONAL_FIREBASE_ROOTS, TRANSIENT_FIREBASE_ROOTS, sanitizeFirebaseExport, findMissingRoots, findMissingOptionalRoots, summarizeFirebaseExport, toStagingEntries };
