const statements = [
  (sql) => sql`CREATE TABLE IF NOT EXISTS app_organizations (
    org_id Utf8 NOT NULL,
    name Utf8 NOT NULL,
    currency Utf8 NOT NULL,
    is_active Bool NOT NULL,
    created_at Timestamp NOT NULL,
    updated_at Timestamp NOT NULL,
    PRIMARY KEY (org_id)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS app_stores (
    org_id Utf8 NOT NULL,
    store_id Utf8 NOT NULL,
    name Utf8 NOT NULL,
    address Utf8,
    is_active Bool NOT NULL,
    created_at Timestamp NOT NULL,
    updated_at Timestamp NOT NULL,
    PRIMARY KEY (org_id, store_id)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS app_users (
    username Utf8 NOT NULL,
    user_id Utf8 NOT NULL,
    password_hash Utf8 NOT NULL,
    display_name Utf8 NOT NULL,
    role Utf8 NOT NULL,
    is_super_admin Bool NOT NULL,
    org_id Utf8 NOT NULL,
    store_id Utf8 NOT NULL,
    is_disabled Bool NOT NULL,
    created_at Timestamp NOT NULL,
    updated_at Timestamp NOT NULL,
    PRIMARY KEY (username)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS app_auth_sessions (
    session_id Utf8 NOT NULL,
    user_id Utf8 NOT NULL,
    username Utf8 NOT NULL,
    refresh_hash Utf8 NOT NULL,
    expires_at Timestamp NOT NULL,
    revoked Bool NOT NULL,
    created_at Timestamp NOT NULL,
    PRIMARY KEY (session_id)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS app_products (
    org_id Utf8 NOT NULL,
    product_id Utf8 NOT NULL,
    sku Utf8 NOT NULL,
    name Utf8 NOT NULL,
    category Utf8 NOT NULL,
    unit Utf8 NOT NULL,
    price_kopecks Int64 NOT NULL,
    photo_key Utf8,
    is_active Bool NOT NULL,
    created_by Utf8 NOT NULL,
    created_at Timestamp NOT NULL,
    updated_at Timestamp NOT NULL,
    PRIMARY KEY (org_id, product_id)
  )
  WITH (AUTO_PARTITIONING_BY_SIZE = ENABLED, AUTO_PARTITIONING_PARTITION_SIZE_MB = 256);`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS app_stock_balances (
    org_id Utf8 NOT NULL,
    store_id Utf8 NOT NULL,
    product_id Utf8 NOT NULL,
    quantity Int64 NOT NULL,
    updated_at Timestamp NOT NULL,
    PRIMARY KEY (org_id, store_id, product_id)
  )
  WITH (AUTO_PARTITIONING_BY_SIZE = ENABLED, AUTO_PARTITIONING_PARTITION_SIZE_MB = 256);`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS app_stock_movements (
    org_id Utf8 NOT NULL,
    store_id Utf8 NOT NULL,
    movement_id Utf8 NOT NULL,
    product_id Utf8 NOT NULL,
    movement_type Utf8 NOT NULL,
    quantity_delta Int64 NOT NULL,
    reason Utf8 NOT NULL,
    actor_user_id Utf8 NOT NULL,
    created_at Timestamp NOT NULL,
    PRIMARY KEY (org_id, store_id, movement_id)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS app_sales (
    org_id Utf8 NOT NULL,
    store_id Utf8 NOT NULL,
    sale_id Utf8 NOT NULL,
    cashier_user_id Utf8 NOT NULL,
    status Utf8 NOT NULL,
    subtotal_kopecks Int64 NOT NULL,
    discount_kopecks Int64 NOT NULL,
    total_kopecks Int64 NOT NULL,
    currency Utf8 NOT NULL,
    created_at Timestamp NOT NULL,
    updated_at Timestamp NOT NULL,
    PRIMARY KEY (org_id, store_id, sale_id)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS app_sale_items (
    org_id Utf8 NOT NULL,
    store_id Utf8 NOT NULL,
    sale_id Utf8 NOT NULL,
    line_id Utf8 NOT NULL,
    product_id Utf8 NOT NULL,
    product_name_snapshot Utf8 NOT NULL,
    quantity Int64 NOT NULL,
    unit_price_kopecks Int64 NOT NULL,
    line_total_kopecks Int64 NOT NULL,
    PRIMARY KEY (org_id, store_id, sale_id, line_id)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS app_cash_entries (
    org_id Utf8 NOT NULL,
    store_id Utf8 NOT NULL,
    entry_id Utf8 NOT NULL,
    entry_type Utf8 NOT NULL,
    amount_kopecks Int64 NOT NULL,
    currency Utf8 NOT NULL,
    note Utf8 NOT NULL,
    actor_user_id Utf8 NOT NULL,
    created_at Timestamp NOT NULL,
    PRIMARY KEY (org_id, store_id, entry_id)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS app_expenses (
    org_id Utf8 NOT NULL,
    store_id Utf8 NOT NULL,
    expense_id Utf8 NOT NULL,
    category Utf8 NOT NULL,
    amount_kopecks Int64 NOT NULL,
    currency Utf8 NOT NULL,
    note Utf8 NOT NULL,
    expense_at Timestamp NOT NULL,
    actor_user_id Utf8 NOT NULL,
    created_at Timestamp NOT NULL,
    PRIMARY KEY (org_id, store_id, expense_id)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS app_payroll_entries (
    org_id Utf8 NOT NULL,
    store_id Utf8 NOT NULL,
    entry_id Utf8 NOT NULL,
    employee_user_id Utf8 NOT NULL,
    period_key Utf8 NOT NULL,
    entry_type Utf8 NOT NULL,
    amount_kopecks Int64 NOT NULL,
    note Utf8 NOT NULL,
    actor_user_id Utf8 NOT NULL,
    created_at Timestamp NOT NULL,
    PRIMARY KEY (org_id, store_id, entry_id)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS app_idempotency (
    user_id Utf8 NOT NULL,
    idempotency_key Utf8 NOT NULL,
    request_hash Utf8 NOT NULL,
    response_json Utf8 NOT NULL,
    created_at Timestamp NOT NULL,
    PRIMARY KEY (user_id, idempotency_key)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS app_audit_events (
    org_id Utf8 NOT NULL,
    event_id Utf8 NOT NULL,
    actor_user_id Utf8 NOT NULL,
    entity_type Utf8 NOT NULL,
    entity_id Utf8 NOT NULL,
    action Utf8 NOT NULL,
    details_json Utf8 NOT NULL,
    created_at Timestamp NOT NULL,
    PRIMARY KEY (org_id, event_id)
  );`
];

export async function ensureCleanYdbSchema(sql) {
  for (const execute of statements) await execute(sql);
}

export const CLEAN_YDB_SCHEMA_VERSION = "001";
export const CLEAN_YDB_TABLES = Object.freeze([
  "app_organizations",
  "app_stores",
  "app_users",
  "app_auth_sessions",
  "app_products",
  "app_stock_balances",
  "app_stock_movements",
  "app_sales",
  "app_sale_items",
  "app_cash_entries",
  "app_expenses",
  "app_payroll_entries",
  "app_idempotency",
  "app_audit_events"
]);
