-- EASY PostgreSQL foundation schema.
-- TEXT IDs preserve Firebase keys. JSONB payloads are temporary compatibility
-- fields during migration. The importer MUST scrub users_data.password.
-- This file is an initial schema, not the final reviewed domain normalization.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at_ms BIGINT,
  updated_at_ms BIGINT
);

CREATE TABLE IF NOT EXISTS stores (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at_ms BIGINT,
  updated_at_ms BIGINT
);
CREATE INDEX IF NOT EXISTS stores_organization_idx ON stores(organization_id);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('admin', 'seller')),
  organization_id TEXT REFERENCES organizations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  store_id TEXT REFERENCES stores(id) ON UPDATE CASCADE ON DELETE SET NULL,
  is_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  password_hash TEXT,
  password_reset_required BOOLEAN NOT NULL DEFAULT TRUE,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at_ms BIGINT,
  updated_at_ms BIGINT,
  CONSTRAINT users_password_reset_guard CHECK (
    password_hash IS NOT NULL OR password_reset_required = TRUE
  )
);
CREATE INDEX IF NOT EXISTS users_store_idx ON users(store_id);
CREATE INDEX IF NOT EXISTS users_organization_idx ON users(organization_id);

CREATE TABLE IF NOT EXISTS catalog_products (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at_ms BIGINT,
  updated_at_ms BIGINT
);
CREATE INDEX IF NOT EXISTS catalog_products_org_idx ON catalog_products(organization_id);

CREATE TABLE IF NOT EXISTS stock_products (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  name TEXT NOT NULL DEFAULT '',
  article TEXT,
  photo_url TEXT,
  photo_key TEXT,
  photo_storage TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at_ms BIGINT,
  updated_at_ms BIGINT
);
CREATE INDEX IF NOT EXISTS stock_products_org_idx ON stock_products(organization_id);

CREATE TABLE IF NOT EXISTS stock_balances (
  store_id TEXT NOT NULL,
  product_id TEXT NOT NULL REFERENCES stock_products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  quantity NUMERIC(18, 3) NOT NULL DEFAULT 0,
  sizes JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at_ms BIGINT,
  PRIMARY KEY (store_id, product_id)
);
CREATE INDEX IF NOT EXISTS stock_balances_product_idx ON stock_balances(product_id);

CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  product_id TEXT,
  source_store_id TEXT,
  target_store_id TEXT,
  movement_type TEXT NOT NULL DEFAULT '',
  quantity NUMERIC(18, 3),
  occurred_at_ms BIGINT,
  actor_user_id TEXT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS stock_movements_product_time_idx ON stock_movements(product_id, occurred_at_ms DESC);
CREATE INDEX IF NOT EXISTS stock_movements_org_time_idx ON stock_movements(organization_id, occurred_at_ms DESC);

CREATE TABLE IF NOT EXISTS store_directions (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  source_store_id TEXT,
  target_store_id TEXT,
  status TEXT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at_ms BIGINT,
  updated_at_ms BIGINT
);

CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  store_id TEXT,
  seller_user_id TEXT,
  shift_id TEXT,
  amount NUMERIC(18, 2),
  currency_code TEXT,
  payment JSONB NOT NULL DEFAULT '{}'::jsonb,
  item_details JSONB NOT NULL DEFAULT '[]'::jsonb,
  returned BOOLEAN NOT NULL DEFAULT FALSE,
  occurred_at_ms BIGINT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at_ms BIGINT,
  updated_at_ms BIGINT
);
CREATE INDEX IF NOT EXISTS sales_org_time_idx ON sales(organization_id, occurred_at_ms DESC);
CREATE INDEX IF NOT EXISTS sales_store_time_idx ON sales(store_id, occurred_at_ms DESC);
CREATE INDEX IF NOT EXISTS sales_seller_time_idx ON sales(seller_user_id, occurred_at_ms DESC);

CREATE TABLE IF NOT EXISTS sale_purchase_costs (
  sale_id TEXT PRIMARY KEY,
  organization_id TEXT,
  store_id TEXT,
  purchase_cost NUMERIC(18, 2),
  sale_date TEXT,
  updated_at_ms BIGINT,
  updated_by TEXT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  store_id TEXT,
  amount NUMERIC(18, 2),
  reason TEXT,
  seller_user_id TEXT,
  occurred_at_ms BIGINT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS expenses_store_time_idx ON expenses(store_id, occurred_at_ms DESC);

CREATE TABLE IF NOT EXISTS recurring_expenses (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  store_id TEXT,
  title TEXT NOT NULL DEFAULT '',
  amount_monthly NUMERIC(18, 2),
  recurrence JSONB NOT NULL DEFAULT '{}'::jsonb,
  start_date TEXT,
  end_date TEXT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS break_events (
  id TEXT PRIMARY KEY,
  store_id TEXT,
  employee_user_id TEXT,
  start_time_ms BIGINT,
  end_time_ms BIGINT,
  duration_seconds INTEGER,
  is_overtime BOOLEAN NOT NULL DEFAULT FALSE,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS store_shifts (
  id TEXT PRIMARY KEY,
  store_id TEXT,
  user_id TEXT,
  started_at_ms BIGINT,
  ended_at_ms BIGINT,
  status TEXT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS store_shifts_store_start_idx ON store_shifts(store_id, started_at_ms DESC);

CREATE TABLE IF NOT EXISTS store_shift_history (
  id TEXT PRIMARY KEY,
  store_id TEXT,
  shift_date DATE,
  opened_at_ms BIGINT,
  closed_at_ms BIGINT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS cash_adjustments (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  store_id TEXT,
  amount NUMERIC(18, 2),
  adjustment_type TEXT,
  reason TEXT,
  actor_user_id TEXT,
  occurred_at_ms BIGINT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS cash_collections (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  store_id TEXT,
  amount NUMERIC(18, 2),
  collected_by_user_id TEXT,
  collected_at_ms BIGINT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS return_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  store_id TEXT,
  sale_id TEXT,
  product_id TEXT,
  amount NUMERIC(18, 2),
  event_type TEXT,
  actor_user_id TEXT,
  occurred_at_ms BIGINT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS return_events_sale_idx ON return_events(sale_id);

CREATE TABLE IF NOT EXISTS salary_expenses (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  store_id TEXT,
  user_id TEXT,
  amount NUMERIC(18, 2),
  status TEXT,
  payout_id TEXT,
  occurred_at_ms BIGINT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS salary_ledger (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  store_id TEXT,
  user_id TEXT,
  shift_id TEXT,
  amount NUMERIC(18, 2),
  base_amount NUMERIC(18, 2),
  bonus_amount NUMERIC(18, 2),
  status TEXT,
  occurred_at_ms BIGINT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS salary_payments (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  store_id TEXT,
  user_id TEXT,
  amount NUMERIC(18, 2),
  payout_type TEXT,
  occurred_at_ms BIGINT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  store_id TEXT,
  assigned_user_id TEXT,
  created_by_user_id TEXT,
  title TEXT NOT NULL DEFAULT '',
  description TEXT,
  status TEXT,
  due_at_ms BIGINT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at_ms BIGINT,
  updated_at_ms BIGINT
);
CREATE INDEX IF NOT EXISTS tasks_store_due_idx ON tasks(store_id, due_at_ms);

CREATE TABLE IF NOT EXISTS purchase_journal_entries (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  created_by_user_id TEXT,
  occurred_at_ms BIGINT,
  amount NUMERIC(18, 2),
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS sales_plans (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  store_id TEXT,
  period_key TEXT,
  target_amount NUMERIC(18, 2),
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS store_settings (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  store_id TEXT,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at_ms BIGINT
);

CREATE TABLE IF NOT EXISTS admin_personal_tasks (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  owner_user_id TEXT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at_ms BIGINT,
  updated_at_ms BIGINT
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  store_id TEXT,
  actor_user_id TEXT,
  actor_label TEXT,
  action TEXT NOT NULL DEFAULT '',
  details TEXT,
  occurred_at_ms BIGINT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS audit_events_org_time_idx ON audit_events(organization_id, occurred_at_ms DESC);

CREATE TABLE IF NOT EXISTS deletion_tombstones (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  store_id TEXT,
  reason TEXT,
  deleted_at_ms BIGINT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (entity_type, entity_id)
);
CREATE INDEX IF NOT EXISTS deletion_tombstones_store_idx ON deletion_tombstones(store_id);

CREATE TABLE IF NOT EXISTS store_resets (
  store_id TEXT PRIMARY KEY,
  reset_at_ms BIGINT NOT NULL,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS sync_mutations (
  mutation_id UUID PRIMARY KEY,
  organization_id TEXT,
  actor_user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  mutation_type TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_payload JSONB,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sync_events (
  cursor BIGSERIAL PRIMARY KEY,
  organization_id TEXT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('upsert', 'delete')),
  payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sync_events_org_cursor_idx ON sync_events(organization_id, cursor);

CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE,
  access_token_hash TEXT NOT NULL UNIQUE,
  access_expires_at TIMESTAMPTZ NOT NULL,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS user_sessions_access_expiry_idx ON user_sessions(access_expires_at) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS user_sessions_refresh_expiry_idx ON user_sessions(expires_at) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS user_invites (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_by_user_id TEXT REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_invites_user_idx ON user_invites(user_id);

CREATE TABLE IF NOT EXISTS auth_login_attempts (
  id BIGSERIAL PRIMARY KEY,
  username_hash TEXT NOT NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS auth_login_attempts_user_time_idx ON auth_login_attempts(username_hash, attempted_at DESC);

CREATE TABLE IF NOT EXISTS firebase_import_batches (
  id UUID PRIMARY KEY,
  source_export_sha256 TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  summary JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS firebase_import_rows (
  batch_id UUID NOT NULL REFERENCES firebase_import_batches(id) ON DELETE CASCADE,
  source_root TEXT NOT NULL,
  source_key TEXT NOT NULL,
  payload JSONB NOT NULL,
  source_payload_sha256 TEXT NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (batch_id, source_root, source_key)
);
CREATE INDEX IF NOT EXISTS firebase_import_rows_root_idx ON firebase_import_rows(batch_id, source_root);

CREATE TABLE IF NOT EXISTS purchase_suppliers (
  id TEXT NOT NULL,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  name TEXT NOT NULL DEFAULT '',
  sells TEXT NOT NULL DEFAULT '',
  created_at_ms BIGINT,
  created_by_user_id TEXT,
  updated_at_ms BIGINT,
  updated_by_user_id TEXT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (organization_id, id)
);
CREATE INDEX IF NOT EXISTS purchase_suppliers_name_idx ON purchase_suppliers(organization_id, name);

CREATE TABLE IF NOT EXISTS stock_category_thresholds (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  category_key TEXT NOT NULL,
  threshold_quantity NUMERIC(18, 3),
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at_ms BIGINT,
  PRIMARY KEY (organization_id, category_key)
);

-- A pending transfer suggestion/queue item is not an applied stock movement.
CREATE TABLE IF NOT EXISTS stock_move_queue_items (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  id TEXT NOT NULL,
  product_id TEXT,
  source_store_id TEXT,
  target_store_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at_ms BIGINT,
  updated_at_ms BIGINT,
  PRIMARY KEY (organization_id, id)
);
CREATE INDEX IF NOT EXISTS stock_move_queue_target_idx ON stock_move_queue_items(organization_id, target_store_id, status);

CREATE TABLE IF NOT EXISTS community_messages (
  id TEXT NOT NULL,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  sender_user_id TEXT,
  sender_name TEXT NOT NULL DEFAULT '',
  store_id TEXT,
  message_text TEXT NOT NULL,
  created_at_ms BIGINT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (organization_id, id)
);
CREATE INDEX IF NOT EXISTS community_messages_org_time_idx ON community_messages(organization_id, created_at_ms DESC);

CREATE TABLE IF NOT EXISTS community_game_state (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  user_id TEXT NOT NULL,
  game_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at_ms BIGINT,
  source_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (organization_id, user_id)
);

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
