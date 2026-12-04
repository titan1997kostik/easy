# Easy 2.0 — Yandex Cloud backend

Target provider is **Yandex Cloud only**: YDB Serverless for application data and Yandex Object Storage for all files. PostgreSQL is historical prototype material, not the deployment target.

## Implemented foundation

- Node.js 22.15+ Cloud Functions handler: `index.handler`.
- YDB client through `@ydbjs/core`, `@ydbjs/query` and service-account IAM token authentication.
- Initial YDB schema for Firebase-root/entity payloads, per-entity and per-root change cursors, users, sessions, idempotency and migration records.
- Initial YDB storage adapter with get/set/update/remove/push/cursor operations. Root-level multipath updates use one YDB transaction; writes preserve root/entity IDs and unknown JSON fields.
- Login and session service: username normalization, scrypt password verification, short-lived HMAC access tokens, rotating opaque refresh tokens, logout/revocation checks and deletion-ledger checks.
- User profile sanitization: plaintext password fields are never returned in auth responses.
- Explicit initial super-admin provisioning utility. It does not import or reuse leaked hard-coded credentials.
- Guarded HTTP auth routes: `/v1/auth/login`, `/v1/auth/refresh`, `/v1/auth/logout`, `/v1/auth/me`.
- Yandex Object Storage helper: S3-compatible IAM-token access, org/store key prefix, key traversal checks, MIME allowlist, 10 MiB ceiling.
- Liveness/readiness endpoints and bounded request-body parsing.

**This is not a production-complete backend yet.** Auth routes stay disabled unless `EASY_PUBLIC_AUTH_ENABLED=true` and a high-entropy `EASY_ACCESS_TOKEN_SECRET` are configured. Do not enable them publicly until Gateway/WAF or other ingress abuse controls and rate/cost metering are in place. All non-auth data routes currently return 404.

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
npm run db:schema
npm start
```

Inside Cloud Functions, select the runtime service account. The handler reads `context.token.access_token`; the IAM token is never sent to the browser.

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
- `GET /health/live`, `GET /health/ready`.

CORS allowlist is controlled by `EASY_ALLOWED_ORIGINS`. Default is the known GitHub Pages origin and local development origins. Set exact HTTPS origins in Function environment variables at deployment.

## Data model limits and outstanding compatibility

`easy_entities` stores one JSON entity per original Firebase root and first-level child key. Each payload is limited to 512 KiB. The store class is a persistence primitive only; it is not yet exposed as a Firebase-compatible HTTP API.

The current Firebase app also relies on:
- realtime `value`, `child_added`, `child_changed` listeners and reconnect semantics;
- `orderByChild`, `startAt`, `limitToLast` query behavior;
- atomic cross-root financial / inventory transactions;
- durable offline outbox replay and stable idempotency;
- MQTT refresh/presence behavior.

Those paths must be replaced by server-authorized batched/cursor sync and explicit transactional commands, not a generic unrestricted root CRUD endpoint.

## Object Storage

The private Yandex bucket is the only target file store. Object keys use:

```text
orgs/<orgId>/stores/<storeId>/<relative-file-path>
```

Use IAM-token Bearer auth from the Cloud Function service account. Never expose the token to the browser. The helper supports JPEG, PNG, WebP and PDF up to 10 MiB; the calling API must derive organization/store IDs from the authenticated server-side principal, not user-supplied request fields.

Legacy R2 objects must be inventoried/exported, copied to Yandex Object Storage, verified by object counts and SHA-256, and only then cut over. The frontend still uses its legacy Firebase/R2 implementation; that migration is not complete.

## Production blockers

Do not switch the app off Firebase or point production users to this backend until all these gates pass:

1. Complete role/org/store authorization for each root, record and object path.
2. Data API and Firebase-compatible adapter, including listener/query semantics or a tested app-side rewrite.
3. Server-side transactional sale, return, expense, cash, stock, payroll and shift commands with idempotent offline replay.
4. Object Storage API integration, virus/content validation as appropriate, frontend upload/download migration and checksum reconciliation.
5. Cloud Function + API Gateway deployment and abuse/rate controls, metering and budget tests.
6. Fresh live Firebase export, YDB import, and totals/count reconciliation.
7. Multiple-user, multi-store, Android/WebView and offline acceptance tests.
8. A reviewed authenticated Terraform plan, itemized cost estimate, remaining shared free-tier headroom and separate user approval before resource creation.

Current Terraform scripts remain plan-only. No authenticated live plan/apply or Yandex resource creation has been performed. The 500 RUB/month goal remains a target, not a guaranteed spend cap, because free-tier allowances are shared by the billing account.
