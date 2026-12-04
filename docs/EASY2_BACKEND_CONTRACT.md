# Easy 2.0 — backend and Firebase compatibility contract

Status: initial design contract, not yet an implemented production API.

## Non-negotiable compatibility goals

- Preserve existing screens, calculations, workflows, roles and offline behavior.
- Keep the old Easy app and `main` unchanged throughout migration.
- Preserve Firebase root names, child IDs, unknown fields and original JSON payload shape unless a sensitive authentication field must be moved/redacted.
- Do not convert all operations into naïve CRUD. The current client relies on transactions, atomic updates, listeners, ordered queries and offline replay.

## Source inventory

The observed Firebase roots, nested path conventions, operation counts, query fields and migration notes are catalogued in [`EASY2_FIREBASE_INVENTORY.md`](./EASY2_FIREBASE_INVENTORY.md). This inventory is derived from code and must be reconciled against a fresh live export before import.

## YDB data model

Production storage is Yandex Managed Service for YDB Serverless, queried through YQL and the YDB Node.js SDK. Do not use the earlier PostgreSQL JSONB prototype as the target schema.

Store records by a partitioned key that includes the logical Firebase root and a stable entity/child key. Preserve the original root name, nested path, Firebase key, JSON payload for unmapped fields, revision and update metadata. Avoid one whole-document row per hot root: sales, stock balances, cash, payroll and shifts must be partitioned to avoid hot keys and full-root rewrites.

Use explicit YDB tables for authentication/session state, entity data, durable change cursors and idempotency receipts. Derive primary keys from org/store/root/entity boundaries only after reviewing actual path inventory. Use YDB transactional operations for atomic changes to related entities.

YDB Serverless must remain on-demand with no provisioned RCU. Keep the storage safety limit at 1 GB and measure read/write RU for real app traffic. Preserve stable Firebase IDs and support unknown JSON fields during the compatibility phase.

The PostgreSQL files under backend/ are a prototype only; replace the pg pool, SQL migration runner and SQL schema with YDB SDK/YQL before deployment.

## Implementation status — 2026-12-04

This document is the target contract, not a claim that the full adapter is done. The current code foundation implements:
- YDB entities partitioned by Firebase root + first child key;
- per-root monotonic event sequence and durable root/scope cursors;
- get/set/update/remove/push persistence primitives;
- versioned reads and low-level revision-checked compare-and-set for a child entity path, protected by durable user-scoped idempotency receipts;
- atomic root multi-path updates, path-overlap rejection, root replacement/removal tombstones, and Firebase-like empty-node collapse;
- idempotent YDB transaction wrappers for database-only write callbacks;
- DB-backed login/refresh/logout and private Yandex photo policy routes.

The following API contract is still outstanding: a browser Firebase transaction() callback adapter that invokes the compare-and-set primitive with bounded callback re-evaluation and a fresh idempotency key per distinct revision attempt (while reusing the key for HTTP retries), orderByChild/startAt/limitToLast, full on/off snapshot/listener transport, cursor reconnect/ack semantics, browser offline outbox replay, root/path access enforcement across all data routes, and server-side financial/stock/payroll/shift domain commands. There is no public general data route yet. Do not switch the frontend or call this adapter fully Firebase-compatible.

The current fake-YDB tests validate adapter behavior and retry-friendly code paths but do not replace a live YDB integration test. Schema v007 is not yet applied to a live database.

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

Multi-location updates spanning related entities must run in one YDB transaction. Validate the full operation, write the affected records, event cursor and idempotency receipt atomically, and preserve ordering across dependent operations.

A transaction callback runs in the client and cannot be trusted as a server-side business invariant. The generic adapter may use optimistic compare-and-swap, but money, stock, payroll, return and cash invariants must move into explicit server-side domain commands with validation and YDB transactional checks.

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
- Never expose YDB, Object Storage credentials or IAM tokens to the browser.
- The repository currently has no checked-in Firebase security-rules file. Existing Firebase rules must be inspected before migration; do not assume their access policy.

### Photos and files

Use the private Yandex Object Storage bucket for all product photos, attachments and exports. Product photo keys are `stock-products/<orgId>/<productId>/<uuid>.<jpg|png|webp>`.

The backend signs direct browser transfers with Yandex IAM ephemeral access keys through the AWS S3-compatible API:
- Runtime SA has folder-level `iam.serviceAccounts.ephemeralAccessKeyAdmin` permission. The target `subjectId` is pinned to the separate storage-signer SA in Function environment configuration.
- The signer SA has `storage.editor` only on the Easy assets bucket.
- Every issued session policy allows a single action (`s3:PutObject` or `s3:GetObject`) on exact object ARNs only; inline policy size is capped at 2,048 characters.
- Upload policy is a presigned POST with exact object key and MIME type, 8 MiB maximum, 5-minute URL lifetime. Download URLs are limited to five product photo keys per request and expire after 3 minutes.
- The backend derives seller organization from `store_orgs_data/<storeId>`, checks the stock product record before reads, and never trusts caller role/org claims outside its DB-backed session.
- The frontend receives only the signed form fields or presigned URL. The raw runtime IAM token and ephemeral access-key secret are never sent to the browser. The AWS-compatible protocol necessarily embeds the short-lived session token in the POST form fields or presigned GET URL; it is scoped by the exact-object/action policy and expires automatically. Do not persist or log the form fields, session token or presigned URL.

Yandex requires `iam.serviceAccounts.ephemeralAccessKeyAdmin` at folder level to issue ephemeral keys for service accounts. The privilege is wider than access to a single bucket; keep the signer SA ID fixed and the signer SA's Object Storage role bucket-scoped. Ephemeral keys cannot be revoked before expiry, so use short TTLs and exact object policies.

Upload bytes go directly from browser to Object Storage. Yandex API Gateway has a 2.5 MB maximum request/response size, so do not proxy 8 MiB photo files through Gateway. The bucket remains private; CORS is limited to the deployed frontend and approved local origins.

No S3 secret key or service-account key is placed in frontend code.

## Migration and reconciliation

1. Export the live Firebase RTDB at a controlled cut-off; record source export SHA-256.
2. Inventory and export legacy photo/file objects from the previous storage, recording object keys, counts and SHA-256 hashes.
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

- YDB Serverless from Cloud Functions with metadata authentication is verified in a development environment; do not use Serverless Containers or custom VPC for the budget target.
- Auth and per-root role/path policy tests pass.
- The backend migration/import tools pass on a sanitized test snapshot.
- TLS, secrets and service-account permissions are validated.
- A full Terraform plan and itemized current monthly estimate are presented to the user and separately approved.


# Budget and database architecture decision — 2026-12-04 (supersedes earlier PostgreSQL design)

The user's mandatory target is no more than 500 RUB/month in recurring cloud costs. The earlier PostgreSQL JSONB/Serverless Containers design in this document is superseded. The Managed PostgreSQL option was rejected after Yandex Cloud showed 11,882.88 RUB/month for the smallest standard two-host cluster.

The production target is Node.js 22 Cloud Functions + API Gateway + YDB Serverless + private Yandex Object Storage. Do not deploy Managed PostgreSQL, Serverless Containers, VM, NAT, VPC, Cloudflare R2 or Container Registry. The PostgreSQL files under backend/ are a provisional prototype and must be replaced with YDB SDK/YQL before deployment.

YDB persistence must be keyed/partitioned by original root and entity key; do not store an entire hot Firebase root as one YDB document. Preserve root/path/key and JSON payload for unknown fields. Move sales, stock, cash, returns, payroll and shifts to explicit atomic YDB transactional commands. Keep offline writes idempotent and batch realtime events to stay within free-tier call/RU budgets.

The current Terraform builds Serverless YDB with storage cap 1 GB, a private Yandex Object Storage bucket with 1 GiB size cap, runtime service account and narrow IAM bindings on both storage resources. Cloud Function/API Gateway are deliberately not created until the backend bundle is complete. Scripts are plan-only and must not execute apply.

See docs/EASY2_BUDGET_PLAN.md for free-tier quotas/rates, billing-account sharing, internal usage ceilings and the fact that free tier is not a hard spending cap. No production API should be published until measured traffic and billing-account headroom support the <=500 RUB target, with abuse throttling and monitoring in place.


Legacy file migration check: the old repository contains R2/Worker code, but this is only the source of the previous photo archive. Migrate all objects to Yandex Object Storage and retire that integration after counts and SHA-256 checks pass.


All target photo/file storage is Yandex Object Storage. Legacy Cloudflare R2/Worker code is only a migration source and must be retired after data export, count/hash verification and application cutover. Never make the Yandex bucket public by default. Use Yandex IAM ephemeral access keys to sign exact-object S3 requests for the separate storage-signer SA; the runtime IAM token and ephemeral secret never reach the browser. The session token is included only inside the short-lived presigned form/URL as required by S3-compatible auth and is constrained by the temporary policy. See the updated Photos and files contract above.
