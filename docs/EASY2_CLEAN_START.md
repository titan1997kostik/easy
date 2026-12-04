# Easy 2.0 — clean start on Yandex Cloud

**Decision:** build a new application with an empty database. Do not migrate old user accounts, sales, products, inventory, salary or finance records. Do not import the committed Firebase export. The old Easy app and its data stay untouched and available separately; this is not a request to delete or overwrite them.

## Why a clean rewrite is appropriate

The current production frontend is a large legacy page that directly uses Firebase Realtime Database and its transaction/listener/offline semantics. Stock photos use a Cloudflare Worker/R2 contract. Replacing only the database URL would break those assumptions.

The new application has its own frontend, API, database schema and users. It does not emulate Firebase or rely on old R2 code. The new YDB schema stores business entities explicitly and is versioned independently.

## Separation from the old app

- Existing root `index.html`, `stock.js`, Android app configuration, old Firebase connection and legacy Cloudflare Worker/R2 files are not replaced by this work.
- The clean frontend lives under `easy2/`; it does not import the legacy root app.
- The Cloud Function entry point in `backend/index.js` targets `backend/src/clean/handler.js`.
- Clean API authentication uses `app_users` and `app_auth_sessions`; it does not query old Firebase users, `easy_auth_users`, or `easy_entities`.
- Clean business data uses only `app_*` YDB tables.
- Store/product/staff APIs derive organization/store scope from the authenticated database-backed principal. Product, store and user creation writes audit events.
- File storage target remains private Yandex Object Storage only. Clean schema has a product `photo_key` field, but clean photo upload/download endpoints and UI flow are not implemented yet.
- GitHub Pages is not automatically switched to the new UI; the current live frontend remains untouched until explicit cutover.

## New domain model

The clean schema currently defines explicit tables for:

- organizations, stores, users and authentication sessions;
- products, stock balances and stock movements;
- sales, line items, payment rows, returns and return line items;
- cash entries, one-off and recurring expenses, payroll entries;
- store shifts and active-shift pointer, suppliers and purchase orders/items;
- tasks and organization settings;
- idempotency receipts, audit events and ordered organization change feed.

Money is stored as signed integer kopecks, not floating point. Stock quantities are integer units. Each business row carries organization/store scope in its primary key where relevant. Cross-entity operations must be implemented as atomic YDB transactions with idempotency.

## First administrator and empty start

There is no public sign-up and no old account is copied over.

After YDB exists and the clean schema has been applied, create one new super-administrator from a secure PowerShell session. Dry-run first:

```powershell
cd backend
npm install
$env:YDB_CONNECTION_STRING = "grpcs://ydb.serverless.yandexcloud.net:2135/ru-central1/<cloud-id>/<database-id>"
$env:YDB_ACCESS_TOKEN_CREDENTIALS = "<short-lived IAM token>"
$env:EASY_CLEAN_ADMIN_USERNAME = "<new admin login>"
$env:EASY_CLEAN_ADMIN_PASSWORD = "<new unique password, 12+ characters>"
npm run db:clean-schema
npm run db:bootstrap-clean-admin
```

Review the dry-run output. It writes nothing. Only after the target database and schema have been verified and a separate user approval to initialize it has been received:

```powershell
$env:EASY_CLEAN_BOOTSTRAP_CONFIRM = "CREATE_CLEAN_EASY_ADMIN"
npm run db:bootstrap-clean-admin -- --apply
Remove-Item Env:EASY_CLEAN_ADMIN_PASSWORD
Remove-Item Env:EASY_CLEAN_BOOTSTRAP_CONFIRM
Remove-Item Env:YDB_ACCESS_TOKEN_CREDENTIALS
```

Do not use an old Easy login/password. The admin bootstrap refuses to run if any clean user already exists.

## Frontend preview

The standalone frontend can be previewed locally without changing the live app:

```powershell
cd easy2
py -m http.server 8080
```

Open `http://localhost:8080`. The login button remains disabled until a deployed HTTPS API URL is configured in `easy2/config.js`. This is intentional; there is no fake local login or demo data.

## Current implementation status

Implemented:
- isolated clean frontend shell, responsive login, PWA static-shell cache and navigation;
- session-memory auth client with refresh-on-401 (no localStorage/service-worker token persistence);
- overview that loads the clean organization and stores and lets an administrator create a store;
- product catalogue list/create UI connected to the clean API; prices are stored as integer kopecks;
- team list/create UI for seller users bound to an existing store; additional administrators can only be created by the initial super-admin;
- clean domain-first YDB schema with `app_*` tables;
- isolated clean auth/session service and dry-run-first first-admin bootstrap;
- clean Function entry point and feature-gated API routes:
  `/api/v1/auth/*`, `GET /api/v1/workspace`, `POST /api/v1/stores`,
  `GET|POST /api/v1/products`, `GET|POST /api/v1/users`;
- workspace/service authorization based on DB-backed role/org/store scope and audit entries;
- syntax and fake-YDB/unit tests.

Not implemented yet:
1. Update/delete workflows for organizations, stores, products and staff; organization creation is currently performed by the first-admin bootstrap.
2. Atomic sales, payments, returns, cash, expenses, stock transfers, purchase orders, payroll and shift operations.
3. Stock balances/movement UI and APIs, reports/analytics and settings.
4. Idempotent offline queue, durable change-feed transport and multi-device reconnect.
5. Clean Yandex Object Storage upload/download API and product photo UI.
6. Live YDB integration tests, concurrency testing and measured RU/storage/load.
7. API Gateway/Cloud Function deployment, ingress abuse protection, supported rate limits and cost metering.
8. Browser/mobile/Android WebView regression and acceptance tests.

## Cloud and budget gate

The target remains Yandex Cloud only:
- YDB Serverless for application/business data.
- Private Yandex Object Storage STANDARD for all app files.
- Node.js 22 Cloud Functions + API Gateway for the API.
- GitHub Pages/static hosting for the frontend during the transition.

The total target is <=500 RUB/month, but Yandex free-tier limits are shared by the billing account and do not form a hard spend cap. No paid resources should be created until a fresh authenticated Terraform plan, itemized cost estimate and remaining shared quota are reviewed.

**No resource has been created by this clean-start implementation.** The YDB and bucket are still absent in the target folder. Do not run Terraform apply or enable `EASY_CLEAN_API_ENABLED` yet.

## Cutover rule

The old Easy app remains the fallback while Easy 2.0 is being built. Do not change its root URL, Android trusted origin, Firebase, R2 Worker or user data. Switch users only after the new empty system is fully tested and the user explicitly approves the production cutover. The old data remains in the old system unless a separate future request asks to archive or delete it.
