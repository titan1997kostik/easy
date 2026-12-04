const statements = [
  (sql) => sql`CREATE TABLE IF NOT EXISTS easy_entities (
    root Utf8 NOT NULL,
    scope_key Utf8 NOT NULL,
    payload Utf8 NOT NULL,
    revision Int64 NOT NULL,
    updated_at Timestamp NOT NULL,
    PRIMARY KEY (root, scope_key)
  )
  WITH (
    AUTO_PARTITIONING_BY_SIZE = ENABLED,
    AUTO_PARTITIONING_PARTITION_SIZE_MB = 256
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS easy_root_state (
    root Utf8 NOT NULL,
    next_event_id Int64 NOT NULL,
    PRIMARY KEY (root)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS easy_change_events (
    root Utf8 NOT NULL,
    scope_key Utf8 NOT NULL,
    event_id Utf8 NOT NULL,
    path Utf8 NOT NULL,
    change_type Utf8 NOT NULL,
    revision Int64 NOT NULL,
    created_at Timestamp NOT NULL,
    PRIMARY KEY (root, scope_key, event_id)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS easy_root_change_events (
    root Utf8 NOT NULL,
    event_id Utf8 NOT NULL,
    scope_key Utf8 NOT NULL,
    path Utf8 NOT NULL,
    change_type Utf8 NOT NULL,
    revision Int64 NOT NULL,
    created_at Timestamp NOT NULL,
    PRIMARY KEY (root, event_id)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS easy_auth_users (
    username Utf8 NOT NULL,
    user_id Utf8 NOT NULL,
    password_hash Utf8 NOT NULL,
    role Utf8 NOT NULL,
    is_super_admin Bool NOT NULL,
    org_id Utf8,
    store_ids_json Utf8 NOT NULL,
    profile_json Utf8 NOT NULL,
    is_disabled Bool NOT NULL,
    updated_at Timestamp NOT NULL,
    PRIMARY KEY (username)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS easy_auth_sessions (
    session_id Utf8 NOT NULL,
    user_id Utf8 NOT NULL,
    username Utf8 NOT NULL,
    refresh_hash Utf8 NOT NULL,
    expires_at Timestamp NOT NULL,
    revoked Bool NOT NULL,
    created_at Timestamp NOT NULL,
    PRIMARY KEY (session_id)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS easy_idempotency (
    user_id Utf8 NOT NULL,
    idempotency_key Utf8 NOT NULL,
    request_hash Utf8 NOT NULL,
    response_json Utf8 NOT NULL,
    created_at Timestamp NOT NULL,
    PRIMARY KEY (user_id, idempotency_key)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS easy_import_runs (
    run_id Utf8 NOT NULL,
    source_sha256 Utf8 NOT NULL,
    entity_count Uint64 NOT NULL,
    auth_user_count Uint64 NOT NULL,
    status Utf8 NOT NULL,
    started_at Timestamp NOT NULL,
    completed_at Timestamp,
    PRIMARY KEY (run_id)
  );`,
  (sql) => sql`CREATE TABLE IF NOT EXISTS easy_schema_migrations (
    version Utf8 NOT NULL,
    checksum Utf8 NOT NULL,
    applied_at Timestamp NOT NULL,
    PRIMARY KEY (version)
  );`
];

export async function ensureYdbSchema(sql) {
  for (const execute of statements) await execute(sql);
}

export const YDB_SCHEMA_VERSION = "007";
