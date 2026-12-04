CREATE SCHEMA IF NOT EXISTS easy2;

CREATE TABLE IF NOT EXISTS easy2.auth_users (
    user_id              TEXT PRIMARY KEY,
    username             TEXT NOT NULL,
    username_normalized  TEXT NOT NULL UNIQUE,
    password_hash        TEXT NOT NULL,
    role                 TEXT NOT NULL,
    org_id               TEXT,
    store_id             TEXT,
    is_super_admin       BOOLEAN NOT NULL DEFAULT FALSE,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    profile              JSONB NOT NULL DEFAULT '{}'::jsonb,
    failed_login_count   INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
    locked_until         TIMESTAMPTZ,
    password_changed_at  TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT auth_users_profile_object CHECK (jsonb_typeof(profile) = 'object')
);

CREATE INDEX IF NOT EXISTS auth_users_role_active_idx
    ON easy2.auth_users (role, is_active);

CREATE INDEX IF NOT EXISTS auth_users_org_store_idx
    ON easy2.auth_users (org_id, store_id)
    WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS easy2.auth_sessions (
    session_id          UUID PRIMARY KEY,
    user_id             TEXT NOT NULL REFERENCES easy2.auth_users(user_id) ON DELETE CASCADE,
    refresh_token_hash  BYTEA NOT NULL UNIQUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at          TIMESTAMPTZ NOT NULL,
    revoked_at          TIMESTAMPTZ,
    last_used_at        TIMESTAMPTZ,
    user_agent          TEXT,
    CONSTRAINT auth_sessions_expiry_after_creation CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS auth_sessions_user_expiry_idx
    ON easy2.auth_sessions (user_id, expires_at)
    WHERE revoked_at IS NULL;

-- Initial compatibility storage: one JSONB document per original top-level
-- Firebase RTDB root. Original child keys and full payloads are preserved.
-- Access is mediated by the backend; clients never connect to this table.
CREATE TABLE IF NOT EXISTS easy2.rtdb_roots (
    root_name   TEXT PRIMARY KEY
        CHECK (root_name ~ '^[A-Za-z0-9_-]{1,128}$'),
    payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
    revision    BIGINT NOT NULL DEFAULT 0 CHECK (revision >= 0),
    updated_by  TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rtdb_roots_payload_gin_idx
    ON easy2.rtdb_roots USING GIN (payload jsonb_path_ops);

-- Durable event log. Events are inserted in the same SQL transaction as the
-- corresponding root mutation; listeners consume monotonically increasing IDs.
CREATE TABLE IF NOT EXISTS easy2.change_events (
    event_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    root_name      TEXT NOT NULL,
    event_type     TEXT NOT NULL
        CHECK (event_type IN ('set', 'update', 'remove', 'push', 'transaction')),
    changed_path  TEXT NOT NULL DEFAULT '',
    root_revision BIGINT NOT NULL,
    actor_user_id TEXT,
    payload        JSONB,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS change_events_root_event_idx
    ON easy2.change_events (root_name, event_id);

CREATE INDEX IF NOT EXISTS change_events_created_at_idx
    ON easy2.change_events (created_at);

-- A retried offline operation must not be applied twice. A repeated key with a
-- different request hash is a conflict and must be rejected by the API.
CREATE TABLE IF NOT EXISTS easy2.operation_receipts (
    user_id          TEXT NOT NULL REFERENCES easy2.auth_users(user_id) ON DELETE CASCADE,
    idempotency_key  TEXT NOT NULL,
    request_sha256   CHAR(64) NOT NULL
        CHECK (request_sha256 ~ '^[0-9a-f]{64}$'),
    response         JSONB NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS operation_receipts_created_at_idx
    ON easy2.operation_receipts (created_at);

CREATE TABLE IF NOT EXISTS easy2.import_runs (
    import_id           UUID PRIMARY KEY,
    source_name         TEXT NOT NULL,
    source_sha256       CHAR(64) NOT NULL
        CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
    status              TEXT NOT NULL
        CHECK (status IN ('started', 'completed', 'failed', 'reconciled')),
    root_counts         JSONB NOT NULL DEFAULT '{}'::jsonb,
    root_checksums      JSONB NOT NULL DEFAULT '{}'::jsonb,
    reconciliation      JSONB NOT NULL DEFAULT '{}'::jsonb,
    started_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at        TIMESTAMPTZ,
    CONSTRAINT import_runs_counts_object CHECK (jsonb_typeof(root_counts) = 'object'),
    CONSTRAINT import_runs_checksums_object CHECK (jsonb_typeof(root_checksums) = 'object'),
    CONSTRAINT import_runs_reconciliation_object CHECK (jsonb_typeof(reconciliation) = 'object')
);

CREATE TABLE IF NOT EXISTS easy2.schema_migrations (
    migration_id TEXT PRIMARY KEY,
    checksum_sha256 CHAR(64) NOT NULL
        CHECK (checksum_sha256 ~ '^[0-9a-f]{64}$'),
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
