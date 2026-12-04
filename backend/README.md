# Easy 2.0 — Yandex Cloud backend

The production target is **Yandex Cloud only**: YDB Serverless for application data and Yandex Object Storage for all files. PostgreSQL is no longer the target architecture.

## Current implementation

- Node.js 22 Cloud Functions entry point: `index.handler`.
- YDB SDK packages: `@ydbjs/core`, `@ydbjs/query`, `@ydbjs/auth`.
- YDB access-token authentication. Cloud Functions supplies the token in `context.token.access_token`; local development uses `YDB_ACCESS_TOKEN_CREDENTIALS`.
- First YDB schema: scoped Firebase-compatible entities, durable per-scope change events, auth users/sessions, idempotency receipts and schema migration bookkeeping.
- Initial `YdbRtdbStore`: get/set/update/remove/push and cursor event retrieval. It stores one entity payload per original Firebase root + first-level child key to avoid rewriting one huge root document.
- Private Object Storage transfer helper: backend IAM-token Bearer auth, org/store-prefixed keys, traversal rejection, MIME allowlist and 10 MiB transfer limit.
- HTTP handler currently exposes only liveness/readiness. Business routes deliberately return 404 until login, role/org/store authorization and domain invariants are implemented.

## Local setup

Requirements: Node.js 22.15+ and npm.

```powershell
npm install
npm run check
npm test
```

Set environment variables for the current PowerShell session (do not save real tokens in Git):

```powershell
$env:YDB_CONNECTION_STRING = "grpcs://ydb.serverless.yandexcloud.net:2135/ru-central1/<cloud-id>/<database-id>"
$env:YDB_ACCESS_TOKEN_CREDENTIALS = "<short-lived IAM token>"
$env:ASSETS_BUCKET_NAME = "easy-v2-assets-b1gqbp89r7p9jt0khnf4"
npm run db:schema
npm start
```

For Cloud Functions, set `YDB_CONNECTION_STRING`, assign the runtime service account and use the Function context token. Do not put IAM tokens or service-account keys into function source, frontend files, GitHub, or logs.

## Health endpoints

- `GET /health/live` — process liveness.
- `GET /health/ready` — performs `SELECT 1` using YDB.

Function entry point: `index.handler`.

## YDB data layout

`easy_entities` stores JSON payloads by Firebase root and first-level child key, keeping original keys and unknown fields. A nested update reads and rewrites only that entity scope. Each entity is capped at 512 KiB; larger records must be split at the entity level.

`easy_change_events` stores durable change markers and per-scope revisions. Events are invalidation/cursor markers; clients fetch changed entity snapshots. Retention and RU budgets must be set after load tests.

Auth/session and idempotency tables are prepared but not yet wired to public routes. The RTDB store is a persistence layer, not yet the complete Firebase SDK compatibility implementation: listener transport, cross-scope atomic multi-location updates and server-side financial/stock commands remain outstanding.

## Object Storage

Use the private Yandex bucket from Terraform. Backend calls the S3-compatible endpoint using the Function service-account IAM token in `Authorization: Bearer`; the browser never receives this token.

Object keys use:

```text
orgs/<orgId>/stores/<storeId>/<relative-file-path>
```

The helper currently permits JPEG, PNG, WebP and PDF, up to 10 MiB. The caller must get `orgId` and `storeId` from the authenticated server-side principal; never accept scope IDs directly from an untrusted client.

## Not ready for production

Do not point the application to this backend or disable Firebase yet. These gates still need to pass:

1. Login, access-token signing, refresh-token rotation, account disable/deletion handling and secure user provisioning.
2. Server-side role/org/store access policy for every root and file operation.
3. Full RTDB reference/snapshot compatibility, multi-location transactions, query behavior and reconnectable listeners.
4. Transactional server-side sale, return, expense, cash, stock, payroll and shift operations with idempotent offline replay.
5. Cloud Function + API Gateway integration, request limits, metering and budget tests.
6. Fresh live Firebase export and safe data import/reconciliation. Do not use the old public repository export as production migration input.
7. File inventory, R2 legacy object export, copy to Yandex Object Storage and SHA-256/count verification.
8. Visual/business/multi-device/offline acceptance tests and an approved authenticated Terraform plan/cost estimate before any cloud resource creation.

The old PostgreSQL files and migration are historical prototype material only; do not run them.
