# Easy 2.0 — backend and Firebase compatibility contract

Status: initial design contract, not yet an implemented production API.

## Non-negotiable compatibility goals

- Preserve existing screens, calculations, workflows, roles and offline behavior.
- Keep the old Easy app and `main` unchanged throughout migration.
- Preserve Firebase root names, child IDs, unknown fields and original JSON payload shape unless a sensitive authentication field must be moved/redacted.
- Do not convert all operations into naïve CRUD. The current client relies on transactions, atomic updates, listeners, ordered queries and offline replay.

## Source inventory

The observed Firebase roots, nested path conventions, operation counts, query fields and migration notes are catalogued in [`EASY2_FIREBASE_INVENTORY.md`](./EASY2_FIREBASE_INVENTORY.md). This inventory is derived from code and must be reconciled against a fresh live export before import.

## Data model

The first compatibility release stores one JSONB document per original top-level RTDB root in `easy2.rtdb_roots`. The document keeps Firebase child keys and nested object structure. A revision number changes atomically with every committed mutation.

This is a compatibility-first model, not the final normalized domain schema. It simplifies preserving unknown fields and existing reads, but operations against one hot root serialize on a PostgreSQL row lock. Load tests will determine whether hot roots such as sales/stock need a sharded persistence layout later.

Auxiliary tables:

- `auth_users`: login identity, scrypt password hash, role, organization/store scope and active state.
- `auth_sessions`: revocable refresh-session hashes and expiry.
- `operation_receipts`: per-user idempotency key, request hash and committed result.
- `change_events`: durable ordered event log for listeners/replay.
- `import_runs`: export fingerprint, imported root counts/checksums and reconciliation evidence.

All migration files must be append-only. If a migration has been applied, never edit it; add a new numbered migration instead.

## API contract (planned)

### Authentication

- `POST /v1/auth/login`: validate username/password against scrypt hash; return short-lived access token plus opaque refresh token.
- `POST /v1/auth/refresh`: rotate refresh token; revoke the previous session token.
- `POST /v1/auth/logout`: revoke current refresh session.
- Access token claims are minimal: user ID, role, organization/store scope, session ID, issued-at and expiry.
- Password hashes and refresh hashes are never returned to clients.
- Login attempts are rate-limited; account lock/disable state is checked server-side.
- The old hardcoded super-admin checks are not copied. Super-admin access requires controlled account provisioning/password reset.

### Realtime Database compatibility adapter

The browser-facing adapter should present the subset of Firebase RTDB methods the app actually calls:

- References and snapshots: `ref`, `once('value')`.
- Mutations: `set`, `update`, `remove`, `push`.
- Concurrency: `transaction` via revision-based compare-and-swap and bounded retry.
- Queries: `orderByChild`, `startAt`, `limitToLast` (currently observed ordering keys include `syncUpdatedAt`, `createdAt`, and `lastModified`).
- Listeners: `value`, `child_added`, `child_changed` backed by a durable event cursor; reconnects must resume after the last acknowledged event ID.

Multi-location updates spanning different roots must run in one SQL transaction. Lock affected roots in stable lexical order to prevent deadlocks, validate the full operation, persist the updated JSONB roots, write the event records and idempotency receipt, then commit.

A transaction callback runs in the client and cannot be trusted as a server-side business invariant. The generic adapter may use optimistic compare-and-swap, but money, stock, payroll, return and cash invariants must move into explicit server-side domain commands with validation and SQL locking.

### Idempotency and offline mode

- Every logical client operation receives a stable idempotency key before it enters the offline outbox.
- Retrying the same user/key and same request hash returns the original committed result without applying it twice.
- Reusing a key with a different request body is a conflict.
- The client removes/acknowledges an outbox item only after a server commit ACK.
- Reconnect/replay must preserve the app's existing ordering/dependency rules.

### Authorization

The backend, not the UI, is the authorization boundary.

- Resolve role, organization, store assignment and super-admin status from the authenticated database identity, not from arbitrary request JSON.
- Enforce scope for each root and nested path.
- Verify that sellers cannot write finance/payroll/admin/system roots unless an explicit policy permits it.
- Verify store-to-organization relationships server-side before every scoped operation.
- Redact credential fields, session material and internal metadata from every response/event.
- Never expose PostgreSQL, YDB or R2 credentials to the browser.
- The repository currently has no checked-in Firebase security-rules file. Existing Firebase rules must be inspected before migration; do not assume their access policy.

### Photos and files

Keep the existing Cloudflare R2 bucket and Worker as the product-photo store to avoid duplicate storage/migration. The YDB backend validates the caller's role/org/store scope and issues a short-lived signed upload token. The Worker validates signature, expiry, org/store scope, object-key prefix, MIME type and size before writing to R2. Never submit raw Easy username/password to the Worker. Existing Worker currently checks Firebase; replace that dependency before Firebase cut-over.

No S3 secret key or service-account key is put in frontend code.

## Migration and reconciliation

1. Export the live Firebase RTDB at a controlled cut-off; record source export SHA-256.
2. Export/list current photo objects from Cloudflare R2 separately.
3. Import all RTDB roots, preserving keys and unknown fields.
4. Move each legacy user password into an scrypt hash in `auth_users`; strip raw password fields from `users_data` compatibility payload. Never put plaintext passwords in logs or new Git commits.
5. Do not copy old hardcoded super-admin credentials. Provision or reset these identities separately through a secure one-time flow.
6. Record per-root entry counts, canonical JSON hashes and key totals.
7. Reconcile at minimum: sales counts/sums, returns, expenses, cash collections, stock balances/transfers, salary ledger/payments, recurring expenses and deleted/reset ledgers.
8. Compare offline queues on all active devices before cut-over.

## Domain operation test matrix

Before migration cut-over, build integration tests for:

- concurrent sale creation and idempotent replay;
- sale cancellation/return and linked stock adjustments;
- expenses and recurring expense generation;
- cash collection and reconciliation;
- salary accrual, ledger entries and payments;
- stock transfers, thresholds and concurrent updates;
- store shifts opening/closing and reopen permission;
- user disable/deletion and audit/deletion ledgers;
- offline reconnect, retry, duplicate suppression and listener resume.

## Deployment gate

No API Gateway or Serverless Container should be deployed until all of these are true:

- VPC routing from Serverless Containers to PostgreSQL is confirmed with Yandex Cloud. The target folder currently disables subnet creation in `ru-central1-b`, while the Serverless Containers custom-network documentation requires a subnet in every availability zone.
- Auth and per-root role/path policy tests pass.
- The backend migration/import tools pass on a sanitized test snapshot.
- TLS, secrets and service-account permissions are validated.
- A full Terraform plan and itemized current monthly estimate are presented to the user and separately approved.


# Budget and database architecture decision — 2026-12-04 (supersedes earlier PostgreSQL design)

The user's mandatory target is no more than 500 RUB/month in recurring cloud costs. The earlier PostgreSQL JSONB/Serverless Containers design in this document is superseded. The Managed PostgreSQL option was rejected after Yandex Cloud showed 11,882.88 RUB/month for the smallest standard two-host cluster.

The production target is Node.js 22 Cloud Functions + API Gateway + YDB Serverless + existing Cloudflare R2 Worker for product photos. Do not deploy Managed PostgreSQL, Serverless Containers, VM, NAT, VPC, Yandex Object Storage bucket or Container Registry. The PostgreSQL files under backend/ are a provisional prototype and must be replaced with YDB SDK/YQL before deployment. The repository's Worker/R2 code exists, but deployment and current Cloudflare plan are not verified.

YDB persistence must be keyed/partitioned by original root and entity key; do not store an entire hot Firebase root as one YDB document. Preserve root/path/key and JSON payload for unknown fields. Move sales, stock, cash, returns, payroll and shifts to explicit atomic YDB transactional commands. Keep offline writes idempotent and batch realtime events to stay within free-tier call/RU budgets.

The current Terraform builds only Serverless YDB with storage cap 1 GB, runtime service account and narrow YDB/logging IAM. Existing Cloudflare R2 is kept for photos; no new Yandex bucket or storage IAM binding is created. Cloud Function/API Gateway are deliberately not created until the YDB backend bundle is complete. Scripts are plan-only and must not execute apply.

See docs/EASY2_BUDGET_PLAN.md for free-tier quotas/rates, billing-account sharing, internal usage ceilings and the fact that free tier is not a hard spending cap. No production API should be published until measured traffic and billing-account headroom support the <=500 RUB target, with abuse throttling and monitoring in place.


Cloudflare account check before rollout: R2 Standard currently includes 10 GB-month, 1 million Class A, 10 million Class B operations and free egress. Workers Free includes 100,000 requests/day and 10 ms CPU/invocation. Workers Paid has a $5/month minimum and may violate the 500 RUB whole-app target. Current Cloudflare account plan and Worker deployment have not been verified; do not upgrade without explicit budget approval.
