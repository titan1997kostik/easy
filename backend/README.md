# Current deployment target — clean Easy 2.0

**Important:** `backend/index.js` now points to `src/clean/handler.js`. The current Cloud Function entry point is the new clean application, not the legacy Firebase-compatible prototype described in the historical sections below.

Clean start files:
- Frontend: `../easy2/`.
- Domain-first YDB schema: `src/clean/schema.js`.
- Apply clean schema: `npm run db:clean-schema`.
- Clean authentication: `src/clean/auth.js`, tables `app_users` and `app_auth_sessions`.
- Create a new clean super-admin: `npm run db:bootstrap-clean-admin` (dry-run by default, explicit confirmation required for `--apply`).
- Clean HTTP handler: `src/clean/handler.js`.
- Clean API routes currently implemented:
- Authentication: POST /api/v1/auth/login, POST /api/v1/auth/refresh, POST /api/v1/auth/logout, GET /api/v1/auth/me.
- Workspace/store: GET /api/v1/workspace, POST /api/v1/stores.
- Products/staff: GET|POST /api/v1/products, GET|POST /api/v1/users.
- Inventory: GET /api/v1/stock, POST /api/v1/stock/movements (admin adjustments; UUID idempotency and no-negative-balance validation).
- Sales: GET|POST /api/v1/sales (multi-line checkout, whole-receipt discount and up to five payment rows; supported methods cash, cash_check, cash_no_check, card, sbp and transfer; transaction commits lines, payment rows, stock deductions, cash-only entries and audit; exact payment equality and sale UUID/request-hash replay protection).
- Returns: POST /api/v1/sales/returns and POST /api/v1/sales/returns/cancel (accepts selected productId/quantity lines or all remaining lines; supports repeated partial returns; receipt discount is allocated to units in integer kopecks and refunds are proportionally allocated across original payment methods; stock and cash reversals, status and audit are transactional; return UUID replay protection; cancellations must be LIFO).
- Finance: GET /api/v1/finance, POST /api/v1/expenses (cash expenses post negative cash-ledger entries in the same transaction; card/transfer expenses do not change cash).

Workspace operations derive organization/store scope from the authenticated database-backed principal, validate active organization/store records and write audit events. SKU uniqueness is stored in app_product_skus; product/user inserts do not overwrite existing keys. Prices/money use integer kopecks, stock uses integer units, passwords are scrypt-hashed, and sellers are restricted to assigned stores. API role checks are authoritative.

This is an initial clean-start workflow, not a complete production POS. Detailed receipt view, stock transfers, purchases/suppliers, shifts/cash reconciliation, payroll, recurring expenses, offline sync, realtime update delivery, reporting and edit/disable workflows remain outstanding.

No old Firebase export or user accounts are imported. The legacy RTDB adapter, legacy auth prototype and R2 Worker are not part of the clean Function entry point. Keep EASY_CLEAN_API_ENABLED=false until live YDB integration, API Gateway ingress protection, supported rate controls, cost metering, clean Object Storage and end-to-end tests are ready.

The clean frontend API URL remains blank and apiEnabled false by default. It is a local preview, not deployed. Session tokens stay in page memory only; a browser reload requires a fresh login. Latest backend/frontend CI [47324167413](https://github.com/titan1997kostik/easy/actions/runs/47324167413) passed syntax checks and **116 unit tests, 0 failed**. Tests use fake YDB executors; live YDB integration remains outstanding.

See docs/EASY2_CLEAN_START.md for the authoritative clean-start decision and provisioning gates.

---

# Easy 2.0 — Yandex Cloud backend

Target provider is **Yandex Cloud only**: YDB Serverless for application data and Yandex Object Storage for all files. PostgreSQL is historical prototype material, not the deployment target.

## Implemented foundation

- Node.js 22.15+ Cloud Functions handler: `index.handler`.
- YDB client through `@ydbjs/core`, `@ydbjs/query` and service-account IAM token authentication.
- YDB schema version 007: Firebase-root/entity payloads, per-scope and per-root change feeds, per-root monotonic 20-digit event sequences, users, sessions, idempotency and migration records.
- Initial YDB storage adapter with get/set/update/remove/push/cursor operations, versioned reads and compare-and-set. Root-level multipath updates use one idempotent YDB transaction; root replacement/removal emits per-child tombstone events; empty nodes collapse to Firebase null semantics; overlapping multipath updates are rejected; event IDs use a per-root transactional counter. Entity revisions remain monotonic across deletion and recreation by consulting the durable scope event feed.
- Login/session service: normalized usernames, scrypt password verification, short-lived HMAC access tokens, rotating opaque refresh tokens, logout/revocation checks and deleted-account checks.
- Auth responses redact plaintext passwords and internal credential fields. Super-admin privilege is loaded from YDB, not trusted from client profile JSON.
- Explicit initial super-admin provisioning and a guarded dry-run-first Firebase import tool.
- Auth routes: `/v1/auth/login`, `/v1/auth/refresh`, `/v1/auth/logout`, `/v1/auth/me`.
- Private Object Storage signing foundation using Yandex IAM ephemeral access keys, AWS S3-compatible signatures, exact-object policies, and org-scoped keys.
- Photo routes: `/v1/files/upload-policy` and `/v1/files/download-urls`. The routes validate the authenticated user's organization and the product namespace before signing. They are separately feature-gated.
- Liveness/readiness endpoints and bounded JSON request parsing.

**This is not a production-complete backend yet.** Auth routes require `EASY_PUBLIC_AUTH_ENABLED=true`; photo routes also require `EASY_PUBLIC_FILES_ENABLED=true`. Both stay false until Gateway abuse/rate controls, request metering, user provisioning, and end-to-end tests are ready. All application data routes still return 404.

## Local checks

Requirements: Node.js 22.15+ and npm.

```powershell
npm install
npm run check
npm test
```

## Connect to YDB from PowerShell

For local development, use a short-lived IAM token. Do not store it in Git, frontend code or logs.

```powershell
$env:YDB_CONNECTION_STRING = "grpcs://ydb.serverless.yandexcloud.net:2135/ru-central1/<cloud-id>/<database-id>"
$env:YDB_ACCESS_TOKEN_CREDENTIALS = "<short-lived IAM token>"
$env:ASSETS_BUCKET_NAME = "easy-v2-assets-b1gqbp89r7p9jt0khnf4"
$env:OBJECT_STORAGE_SIGNER_SERVICE_ACCOUNT_ID = "<storage signer service-account ID>"
$env:EASY_ACCESS_TOKEN_SECRET = "<random secret of at least 32 bytes>"
npm run db:schema
npm start
```

Inside Cloud Functions, select the runtime service account. The handler reads `context.token.access_token`; the IAM token is never sent to the browser.

## Authentication feature flags

```text
EASY_PUBLIC_AUTH_ENABLED=false
EASY_PUBLIC_FILES_ENABLED=false
EASY_ACCESS_TOKEN_SECRET=<high-entropy secret>
EASY_ALLOWED_ORIGINS=https://titan1997kostik.github.io
```

Keep the flags false by default. Do not enable them publicly until API Gateway request throttling/abuse protection, billing metering, and multi-user acceptance tests are complete.

## One-time initial administrator

The live legacy app contains hard-coded super-admin credentials. Do not copy them into YDB or reuse any credentials exposed in the public repository. Provision a new administrator credential privately:

```powershell
$env:YDB_CONNECTION_STRING = "grpcs://ydb.serverless.yandexcloud.net:2135/ru-central1/<cloud-id>/<database-id>"
$env:YDB_ACCESS_TOKEN_CREDENTIALS = "<short-lived IAM token>"
$env:EASY_BOOTSTRAP_ADMIN_USERNAME = "<new admin login>"
$env:EASY_BOOTSTRAP_ADMIN_PASSWORD = "<new password, 12+ characters>"
$env:EASY_BOOTSTRAP_CONFIRM = "CREATE_INITIAL_EASY_SUPER_ADMIN"
npm run db:bootstrap-admin -- --apply
Remove-Item Env:EASY_BOOTSTRAP_ADMIN_PASSWORD
Remove-Item Env:EASY_BOOTSTRAP_CONFIRM
```

Use a new secret unique to the YDB deployment. Do not pass passwords in command-line arguments or commit them to files. The utility refuses to run unless the explicit confirmation variable and `--apply` are supplied, and it refuses if a super-admin already exists.

## One-time Firebase import

A fresh live Firebase export is mandatory. The committed repository export is old and contains sensitive information; it is not a production migration source.

First run a local dry-run:

```powershell
npm run db:import -- --input "C:\secure\path\firebase-live-export.json"
```

Review the source SHA-256, root/entity counts, duplicate usernames and accounts without migratable password values. The importer removes plaintext password fields from `users_data` payloads and hashes eligible legacy passwords into `easy_auth_users`. Hard-coded/super-admin entries are not imported as privileged accounts; provision a new one separately.

Only after taking and verifying a backup of the export and confirming the YDB target is empty, execute the import:

```powershell
$env:EASY_IMPORT_CONFIRM = "I_HAVE_VERIFIED_THIS_LIVE_EXPORT"
npm run db:import -- --input "C:\secure\path\firebase-live-export.json" --apply
Remove-Item Env:EASY_IMPORT_CONFIRM
```

The importer fingerprints the export by SHA-256, supports resuming the same in-progress import and refuses a new import into a non-empty target. No import has been run yet.

## Auth endpoints

- `POST /v1/auth/login` — username/password; returns access token, refresh token and sanitized user.
- `POST /v1/auth/refresh` — rotates the refresh token and returns a new access token.
- `POST /v1/auth/logout` — revokes the session.
- `GET /v1/auth/me` — checks the token and current session/account state.

## Private Object Storage photo flow

The bucket is private. The frontend must not receive the runtime IAM token, the ephemeral access-key secret, or the signer's long-lived identity.

1. The signed-in client requests `POST /v1/files/upload-policy` with a Bearer access token and JSON `{ "productId": "...", "contentType": "image/jpeg" }`. A super-admin may supply `orgId`; other roles cannot choose another organization.
2. The backend derives the seller's organization from the authoritative `store_orgs_data/<storeId>` mapping, verifies the user's role and organization, and creates a random key `stock-products/<orgId>/<productId>/<uuid>.<ext>`.
3. The backend asks Yandex IAM for a 15-minute ephemeral key **for the fixed storage-signer service account**, with a session policy allowing `s3:PutObject` on that exact object only. It signs an S3 presigned POST with an 8 MiB content-length ceiling and 5-minute expiry.
4. The browser submits the returned form fields to Object Storage directly, appending the file as the final form field. The API Gateway never proxies the photo bytes.
5. Save `photoKey` and `photoStorage: "yandex"` in the product record. Do not save the temporary POST URL as a durable `photoUrl`.
6. For rendering, request `POST /v1/files/download-urls` with up to five photo keys. The backend verifies that every key is in the user's organization and belongs to a stock product there, then returns presigned GET URLs valid for three minutes. The client should refresh/cache them only briefly.

The AWS SDK signing packages are used only for S3-compatible signature generation. No static access keys are stored. The IAM temporary credential endpoint is `https://iam.api.cloud.yandex.net/iam/aws-compatibility/v1/ephemeralAccessKeys`.

**IAM caveat:** Yandex requires `iam.serviceAccounts.ephemeralAccessKeyAdmin` on the folder to issue ephemeral access keys for service accounts. The runtime Function service account receives this permission. The target service-account ID is fixed in Function environment configuration; it is never taken from a request. The separate signer service account has `storage.editor` only on the Easy bucket, and each ephemeral session policy narrows that access to the exact object and action. Ephemeral keys expire automatically; Yandex does not provide early revocation for a minted key.

Direct browser upload is necessary because Yandex API Gateway request size is limited; the file transfer goes directly to Object Storage. Object Storage CORS allows only the GitHub Pages origin and known local development origins.

## Data model limits and outstanding compatibility

`easy_entities` stores one JSON entity per original Firebase root and first-level child key. Each payload is limited to 512 KiB. The store class is a persistence primitive only; it is not yet exposed as a complete Firebase-compatible HTTP API. It has a low-level compare-and-set primitive with durable user-scoped idempotency receipts in easy_idempotency. Repeated identical requests with the same key return the original result; reusing a key for a different payload is rejected. The browser RTDB transaction callback adapter/retry loop, indexed ordered query, listener snapshot/reconnect transport and browser offline outbox API are still outstanding.

The current Firebase app also relies on:
- realtime `value`, `child_added`, `child_changed` listeners and reconnect semantics;
- `orderByChild`, `startAt`, `limitToLast` query behavior;
- atomic cross-root financial / inventory transactions;
- durable offline outbox replay and stable idempotency;
- MQTT refresh/presence behavior.

Those paths must be replaced by server-authorized batched/cursor sync and explicit transactional commands, not a generic unrestricted root CRUD endpoint.

## Migration status and production blockers

The frontend still uses direct Firebase Realtime Database and legacy R2 photo URLs. The photo signing endpoints are backend foundation only; they are not yet connected to the frontend or to a live bucket.

Do not switch the app off Firebase or point production users to this backend until all these gates pass:

1. Complete role/org/store authorization for every data operation and photo path.
2. Data API and Firebase-compatible adapter, including listener/query semantics or a tested app-side rewrite.
3. Server-side transactional sale, return, expense, cash, stock, payroll and shift commands with idempotent offline replay.
4. Frontend photo upload/download migration, legacy R2 export, copy to Yandex, and key/count/SHA-256 reconciliation.
5. Real YDB integration tests, Cloud Function + API Gateway deployment, abuse/rate controls and request metering.
6. Fresh live Firebase export, YDB import, and totals/count reconciliation.
7. Multiple-user, multi-store, Android/WebView and offline acceptance tests.
8. A reviewed authenticated Terraform plan, itemized cost estimate, remaining shared free-tier headroom and separate user approval before resource creation.

Current Terraform scripts remain plan-only. The YDB database and Object Storage bucket do not yet exist in the target folder; no authenticated live plan/apply or Yandex resource creation has been performed. The 500 RUB/month goal remains a target, not a guaranteed spend cap, because free-tier allowances are shared by the billing account.
