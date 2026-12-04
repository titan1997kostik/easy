# Easy 2.0 — current Yandex Cloud delivery status (2026-12-04)

## ГЛАВНОЕ ПРАВИЛО ПРОЕКТА — ТОЧНАЯ КОПИЯ EASY

**Easy 2.0 должен быть не новым дизайном и не упрощённым аналогом, а максимально точной копией действующего Easy.** Для пользователя должны остаться привычными внешний вид, навигация, названия разделов и вкладок, расположение элементов, кнопки, формы, таблицы, модальные окна, порядок действий, права доступа, расчёты, проверки, сообщения, отчёты и поведение на телефоне/компьютере.

**Меняем только технологическую основу:** вместо Firebase и прежних механизмов хранения/синхронизации — целевая инфраструктура Yandex Cloud. Нельзя по собственной инициативе менять дизайн, переименовывать или переставлять разделы, удалять кнопки, сокращать сценарии, заменять реальные экраны заглушками либо «улучшать» привычный UX.

Каждый блок разработки начинается со сравнения соответствующего участка действующего приложения и заканчивается проверкой визуального и поведенческого соответствия. Тесты API сами по себе не подтверждают визуальную/функциональную идентичность. Непроверенные отличия фиксируются как незакрытая работа; полное соответствие нельзя объявлять до прохождения сравнения старой и новой версии на desktop/mobile и под ролями администратора/продавца.

Работа ведётся по одному законченному блоку за запрос. Для каждого блока сверяются оригинальные подписи и элементы, состояния, валидация, ошибки, права и весь пользовательский сценарий. Если поведение legacy неясно, сначала исследуется исходный код/реальная реализация, а не придумывается новое.

Это правило относится к интерфейсу и функциональному поведению. **Оно не меняет отдельное решение о чистом старте базы и не разрешает импорт старых пользовательских/бизнес-данных:** изменение решения о переносе данных возможно только по отдельному явному согласованию.


**Read this section first.** It supersedes earlier status notes further down this handoff. All changes remain on `easy-v2/yandex-cloud`; `main` remains unchanged at `0eb7932064cd8f105d5f43969d303ae050b04d01`.


## CURRENT UI/UX BASELINE — INVENTORY + SHARED SHELL + DASHBOARD FIRST PASS (2026-12-04)

The source inventory is documented in [docs/EASY2_LEGACY_UI_INVENTORY.md](EASY2_LEGACY_UI_INVENTORY.md). Legacy uses the 17-entry menu (16 built in the root index.html on main, plus «Склад» dynamically injected from stock.js). The non-negotiable exact-copy rule above remains in force.

### Shared shell — first structural pass
- easy2/index.html: centered Easy App Sync / «Вход в систему», workspace header, desktop/mobile navigation containers.
- easy2/app.js: 17 legacy labels/order from one navigation model, active states, basic role visibility and clean auth/workspace flow.
- easy2/styles.css: legacy pink palette, 238 px desktop sidebar, fixed horizontally scrollable mobile nav and responsive header/login.
- Current shell is source/CSS-verified only; no browser pixel-diff or screenshot acceptance has been run.

### Dashboard — first functional pass
Inspected the exact legacy quick-action handlers, expense save rule, store filter, shift controls/report, salary and plan code, calendar and purchase-journal extension. Changes on this branch:
- easy2/app.js / easy2/styles.css: «Обзор магазина», six quick-action labels/order, role-gated «Закупка товара» and «Без себестоимости», product-focus shortcut, store filter, shift/report toolbar, cash expense form, seller plan/salary status cards and month/day operations calendar.
- backend/src/clean/finance.js: seller finance summary is store-scoped; seller can record only cash expense during their own open shift, checked transactionally.
- backend/test/clean-finance.test.js and backend/test/easy2-shell.test.js: seller scope, own shift/cash restriction and dashboard source-level checks.

Exact code HEAD: [1917cc8](https://github.com/titan1997kostik/easy/commit/1917cc87e1f132877def8f7a7582636f5dc165c0). Exact-head GitHub Actions [run 47333386048](https://github.com/titan1997kostik/easy/actions/runs/47333386048) completed successfully: syntax checks passed, 134/134 tests passed.

### Remaining dashboard gaps — do not treat as completed parity
- Admin sales-plan manager and clean sales-plan data are not migrated. Seller plan card deliberately shows —; no plan progress/rewards are fabricated.
- Salary formula/rates, custom/payment rates, deferred salary, ledger, payouts and defer actions are not migrated. Salary card shows an explicit unavailable state.
- Purchase quick action is visible only to admin/superadmin, matching legacy canView, but the separate «Журнал закупок по магазинам» card (budget, suppliers, store allocation, records/offline sync) is not migrated. It explicitly reports the missing workflow and does not route to the unrelated «План закупки» page.
- Task/cost badges and their functional target screens are not complete. Purchase-cost access is still only a limited role approximation elsewhere.
- Dashboard shift/report buttons navigate into the existing clean cash screen instead of reproducing the legacy inline action/modal flow. Same-day reopen, offline queue/replay and some close preconditions remain unavailable.
- Calendar uses the latest maximum 100 sales and 100 expenses per store and does not yet restore every legacy table column (e.g. payment/seller).
- In the inspected root index.html, old renderCashWidget helper/CSS remain but matching cashWidget* DOM targets are not present in the current workspace markup; no separate new cash tile was invented. The legacy break button is inside the sale-entry card, not in dashboard, so it was not moved onto dashboard; break workflow remains unimplemented.
- Clean-start «Настройка новой базы» remains as a bootstrap helper, not as a legacy screen.
- No real desktop/mobile browser screenshot, pixel-diff or admin/seller click-through has been performed. This is a partial first pass only; full visual/functional parity is not achieved.

### NEXT IMPLEMENTATION BLOCK — FINISH DASHBOARD PARITY

Do not move to POS yet. Continue the same **«Главная / Обзор магазина»** block until its original workflows are restored and browser-accepted:
1. Admin sales-plan manager and seller plan progress/rewards.
2. «Журнал закупок по магазинам» card, supplier/budget/allocation forms, records, permissions and Yandex persistence (not the unrelated «План закупки» page).
3. Seller salary formulas/rates/bonuses/deferred balance/ledger/full and partial payout/defer actions.
4. Task/cost notice badges and exact permission/filter transitions.
5. Exact shift open/close/report/reopen states and restrictions, while identifying which offline behavior is deliberately unavailable in a network-only first release.
6. Restore the break control where it belongs in the sale-entry card (not on dashboard) only as part of the appropriate sale/break workflow.
7. Restore legacy calendar table columns and complete the desktop/mobile visual and admin/seller browser acceptance.

Only after the dashboard block is actually accepted should the next block be **«Новая продажа» / POS**; keep **«История продаж»** separate.

Repository working branch remains easy-v2/yandex-cloud. Do not change main, live Firebase, Android production URL, API flags or live Yandex resources; no deployment/cutover without separate explicit permission.


## CURRENT PRODUCT DECISION — COMPLETELY CLEAN START (2026-12-04)

The user explicitly chose a **new application with a completely empty database**.

This clean-start decision is about data import only. It does **not** authorize a redesign, a reduced feature set, renamed navigation or altered workflows. The exact-copy rule above governs the interface and behavior; the no-import decision remains separate unless the user explicitly changes it.

Important clarification: the amount of old user data does not prevent connecting Yandex Cloud. The blocker was the legacy app's direct dependency on Firebase RTDB semantics (transactions, listeners, reconnect/offline behavior) and the old Cloudflare R2 Worker photo contract. A simple database URL replacement would not preserve the existing application behavior.

The chosen approach is greenfield:
- Do not copy or migrate Firebase users, passwords, sales, products, stock, salaries, finances, staff or old photo references.
- Do not import the committed Firebase JSON export.
- Do not delete the old Firebase database, old users/data, root frontend, Android wrapper or legacy R2 objects.
- Keep the old app separately available as the live fallback/archive.
- Keep all new app data and files in **Yandex Cloud only**: YDB Serverless + private Yandex Object Storage STANDARD.
- Do not switch GitHub Pages or Android WebView to the new app until full acceptance and explicit production cutover approval.

## Current clean implementation

### Frontend — `easy2/`

The separate frontend is isolated from the legacy root `index.html`, Firebase and R2. It has:
- responsive login/workspace shell, mobile navigation and a static-asset-only PWA service worker;
- no demo or migrated legacy records;
- access/refresh tokens kept in page memory, with one refresh retry on 401 (a page reload requires login again);
- overview: reads the empty organization and its stores; administrator can add stores;
- catalogue: reads products and allows administrators to create products, with money represented as integer kopecks;
- team: lists new accounts and lets administrators create seller logins for an existing store; only the initial super-admin may create another administrator;
- stock: reads balances by store; administrators can post quantity adjustments with an operation UUID; sellers can view only their assigned store;
- sales: a first single-product checkout flow with quantity and cash/card/transfer payment, plus recent sales history;
- finance: administrator view of cash-ledger balance and recent expenses; administrators can record expenses paid by cash/card/transfer;
- seller navigation hides finance, team and settings; backend role/store checks remain authoritative.

The first sales/stock/finance flows are a **functional foundation**, not yet the complete legacy feature set. Sales checkout is currently single-item, and stock transfers, supplier purchasing, returns, payroll, shift open/close, recurring expenses, analytics and settings screens are still to be built.

`easy2/config.js` intentionally keeps the API URL blank and `apiEnabled: false`. The login button remains disabled until a real HTTPS Yandex API Gateway is deployed and ingress/security/cost controls pass review. GitHub Pages and Android still serve the old production app.

### Clean backend — `backend/src/clean/`

- `schema.js`: an independent domain-first YDB schema using `app_*` tables only (not the legacy Firebase compatibility store). It covers organizations/stores/users/sessions, products and unique SKUs, stock balances/movements, sales/lines/payments, returns, cash, expenses, payroll, shifts, suppliers/purchases, tasks/settings, idempotency, audit and change-feed foundations.
- `auth.js`: clean auth/session service reads only `app_users` and `app_auth_sessions`; it does not read Firebase or legacy compatibility tables.
- `provision-admin.js`: dry-run-first creation of a new super-admin, empty organization and default store. Apply requires `EASY_CLEAN_BOOTSTRAP_CONFIRM=CREATE_CLEAN_EASY_ADMIN` and refuses when any clean user already exists. Use a new credential, never an old Easy login/password.
- `workspace.js`: DB-backed organization/store authorization; workspace, store, product, user and stock APIs; stock adjustments are transactional and idempotent.
- `sales.js`: atomic sale creation, payment records, stock deduction, movement/cash ledger and audit in one YDB transaction. Sale UUID/request hash protects against duplicate retry; backend takes prices from the product catalogue.
- `finance.js`: admin cash summary and expenses; cash expenses post a negative cash ledger row in the same transaction, non-cash expenses do not change cash. Expense UUID/request hash protects retries.
- `handler.js`: feature-gated clean API; `backend/index.js` and the local server point to it.

Current clean API routes:
- Auth: `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`.
- Workspace/stores: `GET /api/v1/workspace`, `POST /api/v1/stores`.
- Products/staff: `GET|POST /api/v1/products`, `GET|POST /api/v1/users`.
- Stock: `GET /api/v1/stock`, `POST /api/v1/stock/movements`.
- Sales: `GET|POST /api/v1/sales`.
- Finance: `GET /api/v1/finance`, `POST /api/v1/expenses`.

### Latest validation

Backend CI [47317181845](https://github.com/titan1997kostik/easy/actions/runs/47317181845) completed successfully at commit `669dc7c5cec3d9511d6e1a1fd4b712e1ebc04a1f`: frontend/config/service-worker and backend JavaScript syntax checks passed; **97 unit tests passed, 0 failed**.

The tests use a fake YDB executor. They are not a live YDB integration or a cloud deployment test.

### Cloud and release status — NOT DEPLOYED

Last read-only Yandex Console check: no `easy-v2-data` YDB database and no `easy-v2-assets-b1gqbp89r7p9jt0khnf4` Object Storage bucket in the target folder. No budget alerts were visible in that inspection.

No cloud resources have been created. No authenticated Terraform plan or apply has run. The clean schema has not been applied to live YDB, the first admin has not been provisioned, and no API Gateway/Cloud Function has been deployed. No Firebase or R2 export/copy has been performed. Old data and the old production app remain untouched.

Public clean API flag `EASY_CLEAN_API_ENABLED` remains false. Frontend config remains blank/off. There is no clean Object Storage photo/file API or frontend upload/download flow yet. Do not enable public API routes or change production routing until abuse protection, supported ingress rate limits, metering, live YDB integration tests and end-to-end authorization tests pass.

## UI/UX inventory block — first pass complete

The source-based structural inventory is now in `docs/EASY2_LEGACY_UI_INVENTORY.md`. It identifies 17 legacy navigation sections (16 from `main/index.html` plus the dynamic `Склад` page injected by `main/stock.js`), legacy design tokens/layout, header/login, responsive nav, dashboard actions, principal page workflows, stock/offline capabilities and role restrictions. This is a baseline v1; exact dynamic row actions and every edge/error state are verified within each page implementation block.

**Next implementation task:** rebuild the shared Easy shell and navigation to the legacy design while retaining clean API/Yandex data calls. Restore the original login treatment, colors, header, desktop side nav, mobile fixed bottom nav, 17 menu entries/order/groups, active states and role visibility. The clean shell is currently a different purple design and is not parity. Do this before cash collection or other new functionality.

## Remaining engineering work

1. Complete editing/deactivation workflows for stores, products and staff; add concurrency-safe uniqueness/error handling for duplicate SKU/user creation.
2. Expand checkout from a single product to multi-line carts, discounts/promotions, receipt details, split payments and product search/barcode flow.
3. Build returns/refunds with quantity caps, stock restoration and cash/card refund records; add stock transfers, stocktakes, purchasing and supplier balances.
4. Add opening cash, shift open/close, cash-count reconciliation and cashier close reports. The current cash summary is a signed ledger total and has no opening-cash workflow yet.
5. Implement recurring expenses, payroll, tasks, reports/analytics, exports and remaining settings.
6. Implement clean private Yandex Object Storage photo/file endpoints plus frontend upload/download/linking. The old R2 signer route belongs to the legacy compatibility backend, not the clean app.
7. Add durable offline outbox, idempotent reconnect replay, paginated/cursor sync and realtime event delivery.
8. Run live YDB DDL/query/transaction integration tests, multi-user concurrency tests and load/RU/storage measurements.
9. Add Cloud Function + API Gateway deployment, current supported ingress abuse protection, rate/cost metering and budget alerts. Keep on-demand, no minimum instances.
10. Complete mobile/WebView, web, multi-user/multi-store and offline acceptance tests.
11. Before resource creation, review a fresh authenticated Terraform plan, itemized estimated bill and shared billing-account free-tier headroom; obtain separate approval before any `terraform apply`.

The <=500 RUB/month goal remains a target, not a hard spend cap. Free-tier quotas are shared across the billing account.

## Key documents

- `docs/EASY2_CLEAN_START.md` — clean-start decision, bootstrap and cutover gates.
- `easy2/README.md` — previewing the new frontend and clean API routes.
- `backend/README.md` — backend setup and route status.
- `docs/EASY2_BUDGET_PLAN.md` — monthly budget/free-tier limits.
- `docs/EASY2_PHOTO_STORAGE_MIGRATION.md` — legacy photo export and Yandex-only target plan.

## Legacy Firebase-compatibility backend prototype (not the clean app target)

## Latest YDB persistence work

The YDB compatibility foundation now includes schema version **007**:

- easy_entities: one JSON payload per Firebase root + first-level child key, preserving IDs and unknown payload fields, with a 512 KiB per-entity limit.
- easy_change_events and easy_root_change_events: durable per-scope and root event feeds.
- easy_root_state: per-Firebase-root numeric event sequence. Event IDs are monotonically allocated inside the YDB transaction and formatted as fixed-width 20-digit cursors, so ordering does not depend on process clocks or randomly-generated per-instance IDs.
- Root replacement and root removal now emit removal events for every previous child scope. Root listeners receive all changes through the root cursor.
- Empty objects/arrays and deleted descendants collapse to Firebase null semantics; empty parent nodes are pruned.
- Multi-path update validates non-overlapping paths and applies all changed scopes in one YDB transaction.
- Versioned reads expose the current entity revision; compare-and-set writes update only when the expected revision matches. Revision history is retained by the per-scope change feed across deletion/recreation, avoiding a reset-to-zero ABA case.
- Compare-and-set requires authenticated user ID + an idempotency key. The result is stored in easy_idempotency in the same YDB transaction: a repeated network request with the same key returns the original result, while reuse of that key with a different request is rejected. A new key is needed for a new callback evaluation after a revision conflict.
- Writes, auth refresh rotation and import batches use the SDK idempotent transaction option. Refresh credentials are generated outside the retry callback so a retry reuses the same output.

The adapter is still a persistence foundation, **not** a full RTDB API. It does not yet implement conditional transaction(), indexed orderByChild/startAt/limitToLast queries, a complete on/off snapshot/listener transport, reconnect protocol or the browser offline outbox. It also does not implement the application's financial/inventory domain commands.

## Latest CI

- Backend CI [47312370840](https://github.com/titan1997kostik/easy/actions/runs/47312370840): success at 5a7072602c077d969d158378c8247b2d750cbb08; JavaScript syntax checks and **62 unit tests passed, 0 failed**, including compare-and-set idempotency receipts and stale-key conflict detection. Includes fake-YDB transaction tests for root replacement/removal, atomic multipath updates, ordered cursors and rollback, plus auth/file signing tests.
- Terraform validation [47308493230](https://github.com/titan1997kostik/easy/actions/runs/47308493230): success at infra commit e7691033e3ce71c0d07ce06c1673683064cdf493; Terraform fmt, provider init without backend and validate passed for the private bucket and separate runtime/signer service accounts.
- Backend CI does not run against a live YDB instance. No schema has been applied to a live database. Terraform CI is not an authenticated cloud plan.

## Cloud and cutover status

The last read-only Yandex Console inspection found no easy-v2-data YDB database and no easy-v2-assets-b1gqbp89r7p9jt0khnf4 bucket in the target folder. No budget alerts were visible in that inspection. The saved secure browser profile remains available for read-only inspection.

**Easy 2.0 is not yet deployed or running on Yandex Cloud.** No resources have been created, no authenticated Terraform plan/apply has run, no live YDB integration test or schema apply has run, and no production data/files have been moved. Frontend still uses direct Firebase RTDB and the legacy R2 Worker. Public auth/files flags remain false.

## Remaining deployment gates

1. Implement the full authenticated data API or a tested browser compatibility layer, including conditional RTDB transactions, ordered queries, listener snapshots/reconnects and offline outbox replay.
2. Apply role/org/store policy to all data paths and commands; current file policy covers the initial product-photo flow only.
3. Implement transactional sale/return, expense/cash, stock, payroll and shift commands with stable idempotency keys.
4. Add real YDB integration tests, concurrency checks, DDL/migration tests, load/RU/storage metering and failure tests.
5. Deploy Node.js 22 Cloud Function + API Gateway, and configure supported ingress abuse controls/rate limits and usage metering before enabling any public API.
6. Wire frontend auth/session and photo flows. Store durable photoKey and photoStorage=yandex, never a short-lived presigned URL.
7. Create a fresh private Firebase production export, dry-run/import it, provision a new initial super-admin separately, and reconcile root counts and financial totals.
8. Export legacy R2 objects, copy to Yandex, reconcile object counts/bytes/SHA-256, switch frontend and retire the Worker only after full acceptance.
9. Complete browser/Android WebView, admin/seller, multi-store and offline/reconnect regression tests.
10. Before any terraform apply, obtain a fresh authenticated plan, itemized current cost estimate and remaining shared billing-account quota, then obtain separate explicit approval. The ≤500 ₽/month objective is not a hard spend cap.

Keep EASY_PUBLIC_AUTH_ENABLED=false and EASY_PUBLIC_FILES_ENABLED=false until the related API authorization, ingress controls, metering and end-to-end tests pass.

# Easy 2.0 — handoff note for a new ChatGPT conversation

Last updated: 2026-12-04

This file is a project handoff note for continuing work in a separate conversation. Read it before making changes. The source of truth is the GitHub branch listed below plus fresh inspection of the current repository state.

## CURRENT DELIVERY STATUS — 2026-12-04 (supersedes older backend status below)

### Backend foundation added in the latest implementation pass

Working branch `easy-v2/yandex-cloud` currently contains a YDB-focused Node.js 22 backend foundation:

- `backend/src/db/ydb.js`: YDB JS SDK driver with access-token authentication.
- `backend/src/db/schema.js`: schema version 006 with entity storage, per-scope/root change feeds, auth users/sessions, idempotency, import and migration bookkeeping.
- `backend/src/db/rtdb-store.js`: initial Firebase-root/entity persistence with get/set/update/remove/push and cursors; root multi-path update uses one YDB transaction.
- `backend/src/auth/tokens.js` and `backend/src/auth/service.js`: signed short-lived access JWTs, rotating hashed refresh tokens, scrypt password verification, login/logout, account/session revocation, sanitized user profile and server-side super-admin flag.
- `backend/src/handler.js`: Yandex Function entry point's handler exposes health endpoints and gated login/session endpoints (`/v1/auth/login`, `/refresh`, `/logout`, `/me`). Auth is off by default unless explicitly enabled by environment settings. All non-auth application data routes currently return 404.
- `backend/src/storage/object-storage.js`: private Yandex Object Storage transfer helper with service-account IAM token, organization/store prefixes, traversal checks, MIME allowlist and 10 MiB limit. It is not yet wired to client-facing file routes.
- `backend/src/db/import-firebase-export.js`: dry-run-first importer for a fresh live Firebase JSON export. It removes plaintext password fields from imported user profiles and migrates eligible legacy user passwords into scrypt hashes. It requires a separate confirmation flag to apply, refuses to overwrite a non-empty target, and fingerprints source export with SHA-256. No import has been run.
- `backend/src/db/provision-super-admin.js`: explicit bootstrap utility for a new super-admin account; requires a newly chosen credential and explicit local confirmation. No account has been provisioned.
- Old PostgreSQL pool and migration files remain only as historical prototype files; they are no longer the production dependency or documented target.

### Latest validation

- Backend CI run [47304996230](https://github.com/titan1997kostik/easy/actions/runs/47304996230) passed on commit `cfcfa67feec5315e5b269284a731a354c03ac468`.
- It completed JavaScript syntax checking and **38 unit tests, 38 passed, 0 failed**.
- Terraform CI runs [47300957732](https://github.com/titan1997kostik/easy/actions/runs/47300957732) and [47300950263](https://github.com/titan1997kostik/easy/actions/runs/47300950263) previously passed format/init/validate for the YDB + private Object Storage baseline.
- CI has not connected to a live YDB database or run the DDL against the user's cloud. There is no live integration test.
- `main` remains unchanged at `0eb7932064cd8f105d5f43969d303ae050b04d01`.

### IMPORTANT — Easy 2.0 is not yet running in Yandex Cloud

Do not tell the user that cut-over is complete. No Yandex Cloud resources have been created and no authenticated Terraform plan/apply has run. No YDB schema has been applied to a live database, no user or file migration has been run, and the frontend still uses its existing direct Firebase Realtime Database integration and legacy R2 file code.

The backend foundation is not a full Firebase replacement. Outstanding items before the app can run end-to-end:
1. Complete Firebase-compatible data API or replace all client call sites with a tested API client, including `transaction`, query ordering/limits, listener/snapshot semantics and reconnect/offline outbox behavior.
2. Implement strict server-side role/org/store policy for every root and object key; currently no application data route is exposed.
3. Implement server-side atomic commands for sales, returns, expenses, cash, stock, payroll and shifts with idempotent offline replay.
4. Wire Object Storage upload/download/delete through authenticated endpoints; migrate frontend photo/file usage from R2.
5. Add real YDB integration tests for DDL, transactional read/write, migrations and load/RU measurement.
6. Add request-abuse controls and metering before public auth/API access. The auth route flag must remain off until ingress protection and cost controls exist.
7. Build and deploy the Node.js 22 Function, Gateway, and required IAM only after the code above is ready. Current Terraform intentionally defines only YDB, the private bucket, runtime identity and IAM; deploy scripts are plan-only.
8. Obtain a fresh private live Firebase export, run dry-run review, import into YDB, reconcile counts/financial totals and migrate R2 objects with count/SHA-256 verification.
9. Complete web/Android UI, multi-user, multi-store, and offline acceptance tests before switching clients.
10. Before any `terraform apply`, obtain a fresh authenticated plan and itemized cost estimate, check shared billing-account free-tier headroom, and get the user's separate explicit approval. The 500 RUB/month target is not a guaranteed hard cap.

No authenticated Yandex Cloud browser profile was available in the current session. Do not request credentials in chat; use a saved secure browser profile or the user's local Yandex CLI session. Do not commit real IAM tokens, service-account keys, passwords, or export data.

## CURRENT DELIVERY STATUS — 2026-12-04 (AUTHORITATIVE, READ FIRST)

All work is confined to `easy-v2/yandex-cloud`. `main` is unchanged at `0eb7932064cd8f105d5f43969d303ae050b04d01`.

### This continuation: Yandex photo authorization and signing foundation

Added and validated a private Yandex Object Storage photo transfer design:

- `backend/src/storage/file-scope.js`: derives seller organization from the authoritative store/org records, checks org selection for admin/superadmin, validates exact stock photo key structure, and ensures a read key belongs to an existing `stock_products_data/<productId>` record in the authorized org.
- `backend/src/storage/presigned-urls.js`: uses the AWS S3 SDK only for S3-compatible signature generation and requests short-lived Yandex IAM ephemeral access keys via `https://iam.api.cloud.yandex.net/iam/aws-compatibility/v1/ephemeralAccessKeys`.
- Upload uses a presigned POST, an exact object key, JPEG/PNG/WebP MIME policy, 8 MiB content-length limit and a 5-minute form lifetime.
- Photo reads are signed in batches of at most five exact keys; GET URLs expire after three minutes. Ephemeral session keys are requested for 15 minutes. The raw runtime IAM token and ephemeral secret access key are never returned to the browser. The short-lived session token is necessarily embedded in the scoped presigned POST fields or GET URL; treat the entire form/URL as a bearer secret and never persist or log it.
- Routes exist in `backend/src/handler.js`: `POST /v1/files/upload-policy` and `POST /v1/files/download-urls`. Both require a valid DB-backed Bearer session and are independently feature-gated.
- Terraform now defines two identities: `easy-v2-runtime` and `easy-v2-storage-signer`. Runtime has YDB access, logging and the folder-level `iam.serviceAccounts.ephemeralAccessKeyAdmin` permission. The signer has `storage.editor` only on the private Easy assets bucket. Ephemeral IAM session policies are limited to exact object ARNs and `s3:PutObject` or `s3:GetObject`.
- The browser uploads file bytes directly to Object Storage using the returned POST form. Do not proxy an 8 MiB image through API Gateway: its request/response limit is 2.5 MB.
- There is deliberately no public delete route; current Yandex ephemeral session policy schema only documents GetObject/PutObject. Do not add DeleteObject to ephemeral policies.

### Latest CI — verified

- Backend checks [47309088608](https://github.com/titan1997kostik/easy/actions/runs/47309088608): completed / success at commit `253c1897b7c75e319e2b64ebe520b9e78ec5ec0d`; JavaScript syntax checks passed and **52 unit tests passed, 0 failed**. This includes real AWS SDK presigned POST/GET signing smoke tests without sending network requests to Yandex.
- Terraform validation [47308493230](https://github.com/titan1997kostik/easy/actions/runs/47308493230): completed / success at commit `e7691033e3ce71c0d07ce06c1673683064cdf493`; `fmt`, provider `init -backend=false`, and `validate` succeeded for the two-service-account signer configuration and private bucket.
- CI does not run a live YDB integration test, create IAM roles in the user's cloud, or run an authenticated Terraform plan.

### Current Yandex Cloud state — read-only console check

The saved Yandex console browser session is available as a secure browser profile. On the last read-only inspection of the configured Folder:
- the `easy-v2-data` YDB Serverless database was absent;
- the `easy-v2-assets-b1gqbp89r7p9jt0khnf4` bucket was absent;
- no budget alerts were visible.

No resources were created or modified during that inspection. The authenticated browser session can be reused for read-only checks; never ask the user to paste credentials or tokens into chat.

### IMPORTANT — Easy 2.0 is still NOT running on Yandex Cloud

Do not describe the work as a completed migration or production deployment.

- No YDB or Object Storage resources exist in the target folder yet.
- No authenticated live Terraform plan/apply has run. The deployment scripts remain plan-only.
- The YDB schema has not been applied to a live database; there is no live integration test.
- Neither Firebase data nor legacy R2 files have been exported/imported. No counts, financial totals or SHA-256 reconciliation have been run.
- Frontend `index.html` and `stock.js` still directly use Firebase Realtime Database. `stock.js` still uploads and reads from the legacy R2 Worker. The new private Yandex file routes are backend-only foundations and are not wired to the client.
- General data routes are not implemented. The backend does not yet provide the full RTDB method/query/listener surface, multi-root atomic financial/stock commands, or full offline replay.

### Remaining work before the app can be switched end-to-end

1. Complete the YDB data API or a tested browser Firebase-compatibility adapter for the observed calls: `set/update/remove/push/transaction/once/on/off`, query ordering and limits, multi-location atomic writes, snapshots and reconnectable cursor listeners.
2. Implement role/org/store policy for every data route and domain command, not only photo endpoints.
3. Implement server-side transactional commands for sales, returns, expenses, cash, stock, salary/payroll and shifts, with stable idempotency keys and durable offline retry.
4. Add YDB live integration tests for schema, DDL, transaction conflict behaviour, auth and import, then run metering/load tests for RU/storage.
5. Add API Gateway and Cloud Functions packaging/deployment plus Smart Web Security or equivalent ingress abuse protection, rate limits and request metering. Current API Gateway rate-limit extensions are deprecated; verify the supported ingress control before enabling public auth or file APIs.
6. Complete frontend login/session integration and stock photo upload/display using the signed Yandex POST/GET flows. The product record should store `photoKey` and `photoStorage: "yandex"`, not a short-lived presigned URL.
7. Obtain a fresh private live Firebase export, dry-run import, reconcile per-root counts and financial totals, then separately provision a new super-admin account. The repository JSON export is not a live migration source.
8. Inventory/export R2 objects, copy to Yandex with keys preserved, verify counts/bytes/SHA-256 and missing/orphan records, then switch frontend and retire the Worker/R2 only after acceptance.
9. Run web, Android WebView, multi-user, multi-store, offline/reconnect and regression acceptance tests.
10. Before any `terraform apply`, run/review a fresh authenticated plan, itemized cost estimate and shared billing-account quota headroom; obtain separate explicit user approval. The <=500 RUB/month target is not a guaranteed hard cap.

Keep feature flags `EASY_PUBLIC_AUTH_ENABLED=false` and `EASY_PUBLIC_FILES_ENABLED=false` until items 1–5 and the relevant end-to-end security/cost tests pass.

### Relevant current documents

- `docs/EASY2_BACKEND_CONTRACT.md` — YDB and application API contract.
- `docs/EASY2_MIGRATION.md` — data/client migration stages.
- `docs/EASY2_FIREBASE_INVENTORY.md` — roots and observed Firebase usage.
- `docs/EASY2_BUDGET_PLAN.md` — free tier, internal ceilings and spend caveats.
- `docs/EASY2_PHOTO_STORAGE_MIGRATION.md` — R2-to-Yandex stock photo cutover process.
- `backend/README.md` — implemented backend foundations, auth and file API.

## CHAT CLOSEOUT — 2026-12-04 (READ FIRST IN THE NEXT CHAT)

This closeout was prepared after checking the branch. The branch head immediately before these documentation commits was `fc989d03642aec66f77738e094f6cb19996c0d49`; `main` was still `0eb7932064cd8f105d5f43969d303ae050b04d01`. All work remains on `easy-v2/yandex-cloud`.

### Work completed / decisions reaffirmed in this chat

- Reconciled the project notes around the user's final explicit decision: **Easy 2.0 storage must be Yandex Cloud only. Cloudflare R2 is not part of the target architecture.** Any earlier note suggesting keeping R2 as an active/parallel store is superseded. Existing R2/Worker code is legacy migration input only.
- Confirmed the target stack: GitHub Pages during transition; Yandex API Gateway + Node.js 22 Cloud Functions for the future API/backend; YDB Serverless for application records and transactions; private Yandex Object Storage STANDARD for every photo, attachment, export and file.
- Confirmed the current Terraform definition includes YDB Serverless (1 GiB storage limit), a private Yandex Object Storage bucket (1 GiB maximum, versioning off), runtime service account, scoped YDB and bucket IAM, and logging permission. No PostgreSQL, VPC, NAT, Serverless Containers or Container Registry are in the target setup.
- Reconfirmed the total recurring budget target of **<=500 RUB/month**. Free-tier quotas are shared across the billing account and are not a hard spending cap; actual bill cannot be guaranteed until remaining shared quota and real workload are measured.
- Recorded the safe Object Storage authentication approach: backend uses the runtime service account's IAM token for S3 API calls; never expose IAM tokens in the browser. Do not introduce static keys/pre-signed URLs before secure secret storage and rotation are designed. Initial upload/download can be proxied through the backend.
- Reconfirmed that the old R2 data must be inventoried/exported, copied to Yandex Object Storage, checked by object count and SHA-256, and only then switched over; retire the legacy Worker/R2 integration after verification. Do not design a dual-store target.
- Updated/reconciled project guidance in the working branch, including the handoff and chat log, budget plan, migration plan, backend contract, backend README, and Yandex infrastructure README/Windows guide. The deploy scripts remain plan-only.

### CI and repository state — verified

- Terraform validation run [47300957732](https://github.com/titan1997kostik/easy/actions/runs/47300957732): completed / success.
- Terraform validation run [47300950263](https://github.com/titan1997kostik/easy/actions/runs/47300950263): completed / success.
- Backend checks run [47300884311](https://github.com/titan1997kostik/easy/actions/runs/47300884311): completed / success (JavaScript syntax and unit tests; 15 tests were reported in the project notes).
- Terraform CI validates formatting, provider initialization with `-backend=false`, and configuration schema. **It is not an authenticated live Terraform plan.** No live plan or apply has been run; no Yandex Cloud resources have been created.
- `infra/yandex-cloud/deploy.ps1` and `deploy.sh` execute init/fmt/validate/plan only and contain no `terraform apply`.
- The backend is still an early PostgreSQL prototype with a health-only HTTP server. It is **not production-ready** and must be converted to YDB SDK/YQL before deployment.
- `main` was not changed. Do not merge or deploy to production as part of routine continuation.

### Do not repeat; continue from here

1. Do not revisit the R2-retention proposal or re-run the already-passing CI checks without a code change. The final storage decision is Yandex-only.
2. Do not recreate or re-add Managed PostgreSQL; the smallest standard cluster estimate was 11,882.88 RUB/month and was rejected against the 500 RUB target.
3. Do not claim the cloud is deployed: no resources exist yet, and there is no authenticated live plan.
4. Next engineering work: replace PostgreSQL backend persistence with YDB SDK/YQL; implement auth plus role/org/store authorization, transactional domain commands and idempotency; add cursor/batched sync; implement private Object Storage operations via backend IAM token; then add Function/API Gateway after backend tests and usage metering.
5. Before any resource creation, run and review an authenticated Terraform plan with exact resources and cost estimate, check the billing account's remaining shared free quota, and obtain the user's separate explicit approval. Never run `terraform apply` without it.
6. Preserve existing UI/business workflows and offline behavior. Keep `main` and the production app untouched. Continue in Russian with Windows-friendly instructions; do not ask again for Cloud ID, Folder ID or Windows preference already recorded below.

## MOST RECENT AUTHORITATIVE STATUS — 2026-12-04

## MOST RECENT STORAGE DECISION — user correction, 2026-12-04

**The user explicitly confirmed: Easy 2.0 must use Yandex Cloud as the single cloud/storage provider. Do not use Cloudflare R2.** The immediately preceding suggestion to retain R2 was wrong and is superseded.

Target storage:
- Yandex Managed Service for YDB Serverless — structured and transactional application data.
- Yandex Object Storage STANDARD — all photos, attachments, exports and other files.
- Both are Yandex Cloud services in the user's existing cloud/folder. No hybrid R2.
- The legacy Cloudflare R2/Worker files in the repository are only a migration source; export objects, migrate to Yandex, verify counts/checksums, switch client, then retire legacy integration.

The budget target stays **<=500 RUB/month**. Official current Yandex allowances: YDB 1M RU + 1GB storage; Object Storage STANDARD 1GB storage + 10k write/list + 100k read operations + 100GB egress; Cloud Functions 1M calls + 10 GB-hour; API Gateway 100k requests; Logging 5GB ingestion + 1GB storage. Shared billing-account quotas, not a hard cap. Internal usage thresholds are in docs/EASY2_BUDGET_PLAN.md.

Current Terraform has been restored to include a private Yandex Object Storage bucket (1 GiB max, no versioning), YDB Serverless (1 GiB storage), runtime service account and scoped IAM for both DB and bucket plus logging. No Managed PostgreSQL, VPC, NAT, Serverless Containers or Container Registry. Scripts remain plan-only. Terraform CI runs 47300957732 and 47300950263 passed fmt, init and validate with the restored Yandex bucket. No resources have been created.

Important Object Storage auth: Yandex recommends IAM-token auth to the S3 API for service accounts. Do not send the IAM token to browsers. Pre-signed URLs need static keys; don't add static keys until secure secret storage/rotation is designed. First backend implementation can proxy file operations using IAM-token auth.


**Hard budget decision from the user:** total recurring cloud costs for Easy 2.0 must be no more than **500 RUB/month**. Do not propose or deploy a Managed PostgreSQL cluster as the default. Yandex Cloud console showed 11,882.88 RUB/month including VAT for the smallest standard two-host PostgreSQL cluster in this folder; the user rejected this cost. This PostgreSQL option has been removed from the active Terraform configuration.

### Budget architecture now selected

- GitHub Pages remains the static frontend host.
- Yandex API Gateway is the future HTTPS entrypoint.
- Yandex Cloud Functions, Node.js 22, runs the backend on demand without prepared/minimum instances.
- Yandex Managed Service for YDB, Serverless, is the transaction database with on-demand RU and no provisioned RCU.
- Yandex Object Storage STANDARD is the only file store for photos, attachments and exports. Legacy R2 will be migrated and retired.
- One runtime service account gets narrow YDB, Yandex Object Storage and logging permissions. No R2 Worker in the target design.

Do not create Managed PostgreSQL, VM, NAT Gateway, VPC, Serverless Containers or Container Registry. Cloud Function and API Gateway are intentionally not in Terraform until a tested YDB backend bundle is ready.

**Important budget caveat:** free-tier quotas are shared across all clouds/services attached to the billing account. They are not a hard spend cap. Other projects may already consume part of the allowance, and charges resume after free limits. A monthly total under 500 RUB is a design target, not yet a guaranteed bill. Measure real app request/RU/storage/listener traffic, check remaining billing-account quota, add abuse/rate controls and metering before production. Billing budget alerts do not automatically stop spending.

### Latest infrastructure code

- `infra/yandex-cloud/main.tf`: Serverless YDB (1 GB storage cap, no provisioned RCU), private Yandex Object Storage bucket (1 GiB cap, versioning disabled), runtime service account, scoped YDB IAM and bucket IAM, folder logging writer.
- `variables.tf` and `outputs.tf`: YDB settings/outputs; no PostgreSQL password input or Yandex photo bucket.
- `deploy.ps1` and `deploy.sh`: plan-only; run init/fmt/validate/plan and do **not** call terraform apply.
- `infra/yandex-cloud/README.md`, `WINDOWS.md`: updated budget architecture and instructions.
- `docs/EASY2_BUDGET_PLAN.md`: authoritative free-tier data, internal usage ceilings, budget risks and next steps.

The new Terraform configuration passed GitHub Actions run **47300199288** (Terraform fmt, provider init and validate all successful). This is schema/syntax validation only; there is no authenticated terraform plan and nothing has been created in Yandex Cloud.

### Backend status — important distinction

The code in `backend/` is still an early PostgreSQL prototype: pg pool, SQL migration runner/schema, generic Firebase path validation, push-ID and scrypt helpers, plus a health-only HTTP server. It is **not** the production backend and must be converted to YDB SDK/YQL before deployment. Backend CI run **47300884311** passed JavaScript syntax and unit tests. Reuse generic helpers only after review.

The authoritative YDB API/data contract is in `docs/EASY2_BACKEND_CONTRACT.md`; Firebase roots and observed method usage are in `docs/EASY2_FIREBASE_INVENTORY.md`. Do not keep the earlier PostgreSQL one-document-per-root design as the production YDB schema. Partition by root/entity key and implement atomic YDB commands for sales, stock, cash, returns, payroll and store shifts. Batch/cursor realtime events to avoid one paid Function invocation per Firebase listener.

### Current next tasks

1. Convert the backend prototype from pg/SQL to YDB SDK and YQL.
2. Implement Easy auth, role/org/store authorization, transaction and idempotency rules.
3. Add low-call-cost, cursor-based/batched sync to preserve offline/realtime behavior.
4. Build Node.js 22 Cloud Function, then private API Gateway integration with service-account invocation.
5. Migrate photo uploads/downloads to Yandex Object Storage, verify the file inventory and retire the legacy R2 Worker after cut-over.
6. Add metering, abuse protection and application-level throttling; prove expected workloads stay under the billing ceilings and the 500 RUB target.
7. Review a fresh Terraform plan and itemized estimated cost with the user; separately obtain approval before resource creation.

Do not repeat previously supplied Cloud ID, Folder ID, billing status or Windows preference. Keep `main` and the production app untouched.

## User's agreed goal

The user decided to build **a full functional and visual clone of the current Easy app**, preserving the existing screens, design, navigation, roles, calculations, and workflows. The main change is to move storage and backend infrastructure to **Yandex Cloud**.

Do not redesign or simplify the app unless the user later asks. Keep the current production app working while the new version is built and tested separately.

Preferred target (budget decision 2026-12-04; supersedes any older PostgreSQL plan):
- Keep GitHub Pages for the static frontend.
- Yandex API Gateway for the HTTPS API entry point.
- Node.js 22 backend in Yandex Cloud Functions, on demand without prepared instances.
- Yandex Managed Service for YDB, Serverless, for transactional data.
- Yandex Object Storage STANDARD for all photos and files; no Cloudflare R2.
- One runtime service account with narrow IAM rights.
- Preserve offline operation and cross-device synchronization.
- Total recurring budget target: no more than 500 RUB/month. Free tier is shared at billing-account level and is not a hard spend cap; do not promise a guaranteed bill until actual load and remaining free quota are measured.

Object Storage is not intended to be the sole database. Concurrent sales, stock changes, financial operations, and transactions need a transactional database.

## Current GitHub location

Repository: https://github.com/titan1997kostik/easy

Working branch: `easy-v2/yandex-cloud`

Production/default branch: `main` (do not modify production as part of this migration).

Branch URL:
https://github.com/titan1997kostik/easy/tree/easy-v2/yandex-cloud

The branch was created from `main`. A migration plan and initial infrastructure bootstrap files have been committed to the branch.

## Yandex Cloud details shared by the user

The user supplied these non-secret resource identifiers in the prior chat:
- Cloud ID: `b1gqbp89r7p9jt0khnf4`
- Folder ID: `b1g58ujr40mhcko2gtsh`
- Console: `console.yandex.cloud`
- Billing account label/ID mentioned: `account-callisto-4871`
- Billing status: `Active`
- User confirmed that the target cloud is visible among the billing account's linked clouds.

The authenticated TinyFish session confirmed the target cloud/folder on 2026-12-04. A read-only inventory found no existing VPC networks/subnets, Managed PostgreSQL clusters, Object Storage buckets, Container Registry registries, Serverless Containers, or API Gateways in this folder. Do not assume these resources exist.

The selected region is `ru-central1`. The console's subnet and PostgreSQL creation forms exposed four selectable zones: `ru-central1-a`, `ru-central1-d`, `ru-central1-e`, and `ru-central1-f`. Zone `ru-central1-b` is temporarily disabled for resource creation (the subnet and PostgreSQL wizard both disabled it). The PostgreSQL standard preset defaults to two hosts in `ru-central1-a` and `ru-central1-d`.

Historical inspection only: the Managed PostgreSQL wizard offered versions 15–19; the smallest Standard preset in the selected folder was `s3-c2-m8` (2 vCPU / 8 GB RAM per host), and the standard cluster displayed 2 hosts, 20 GB SSD and an estimate of **11,882.88 RUB/month including VAT**. The user rejected this amount as far above the 500 RUB/month budget. This historical PostgreSQL estimate is not an active target and must not be used as the deployment plan.

The subnet wizard showed zones `a,d,e,f` selectable and `b` temporarily disabled. This zone issue applied to the old VPC/Serverless Containers approach, which has now been removed from active Terraform; it is not a blocker for the selected Cloud Functions + Serverless YDB design.

TinyFish authentication was successfully used for read-only console inspection after the user saved the dedicated Yandex Cloud browser session. Do not store the setup URL, cookies, or session data in GitHub.

Do not ask the user to send passwords, IAM tokens, OAuth tokens, private keys, or service-account keys in chat. No Yandex Cloud credentials were provided. There is no direct Yandex Cloud management API connector; TinyFish browser automation is available, but it requires a saved Yandex Cloud sign-in in its browser profile.

## Current project files and infrastructure state

- `docs/EASY2_MIGRATION.md` — updated migration plan with the <=500 RUB/month budget and serverless target.
- `docs/EASY2_BUDGET_PLAN.md` — authoritative budget, Yandex free-tier allowances, internal usage ceilings, shared billing-account caveat and cost-control gates.
- `docs/EASY2_BACKEND_CONTRACT.md` — YDB/Cloud Functions target contract.
- `docs/EASY2_FIREBASE_INVENTORY.md` — RTDB root/path and operation inventory.
- `infra/yandex-cloud/main.tf` — YDB Serverless with 1 GB storage cap, private Yandex Object Storage bucket capped at 1 GiB, runtime service account and scoped IAM; no PostgreSQL, VPC, NAT, Container Registry or container resources.
- `infra/yandex-cloud/variables.tf` and `outputs.tf` — YDB settings and outputs only.
- `infra/yandex-cloud/deploy.ps1` and `deploy.sh` — plan-only; run init/fmt/validate/plan and do not call terraform apply.
- `infra/yandex-cloud/README.md` and `WINDOWS.md` — current low-cost serverless deployment guidance.
- `backend/` — provisional PostgreSQL prototype and reusable generic helpers; it must be converted to YDB SDK/YQL before production.
- `.github/workflows/terraform-validate.yml` and `.github/workflows/backend-checks.yml` — CI checks.

Terraform CI runs **47300957732** and **47300950263** passed formatting, provider initialization and validation for the YDB + private Object Storage configuration. Backend CI run **47300884311** passed syntax and unit tests. CI validation is not a live Terraform plan. The scripts are plan-only and no Yandex resources have been created.

The 11,882.88 RUB/month PostgreSQL proposal is rejected. Keep the 500 RUB/month budget as a hard project target. Free-tier quotas are shared by the billing account and are not a hard spend cap; verify remaining quota and measure actual traffic before public launch. The old Serverless Containers VPC/zone-b subnet blocker belongs to the rejected PostgreSQL/container design and is no longer a blocker for the chosen Cloud Functions + Serverless YDB architecture.

Do not run terraform apply until a live plan and cost forecast are shown and the user separately approves.

## What was inspected in the current Easy source

Public repo files inspected:
- `index.html` (~14,800 lines): main web app; Firebase Realtime Database SDK is loaded directly; many screens/functions live in this single file.
- `stock.js` (~2,800 lines): stock/catalog/photos/transfers and R2 Worker upload flows.
- `backup-tools.js`: Firebase RTDB JSON export/restore and historical sales import.
- `r2-config.js`: Cloudflare R2 Worker API URL config; it currently contains an empty value.
- `service-worker.js`: app shell/static resource caches and offline product image caching.
- `app/src/main/java/com/easy/appsync/MainActivity.kt`: Android WebView wrapper. Its current app URL and trusted origin are pinned to the GitHub Pages domain.
- `easy-f555c-default-rtdb-export.json`: an existing ~2 MB Firebase RTDB export committed in the public repository.

The current Firebase backend is Realtime Database, with data root areas including:
`admin_personal_tasks_data`, `admins`, `audit_log_data`, `breaks_data`, `cash_collections_data`, `deleted_expenses_data`, `deleted_sales_data`, `deleted_stores_data`, `deleted_user_ids_data`, `expenses_data`, `orgs_data`, `products_catalog_data`, `purchase_journal_data`, `recurring_expenses_data`, `return_events_data`, `revenue`, `salary_expenses_data`, `salary_ledger_data`, `salary_payments_data`, `sale_purchase_costs_data`, `sales`, `sales_data`, `sales_plans_data`, `store_orgs_data`, `store_plans`, `store_reset_data`, `store_shifts_data`, `store_shifts_history`, `stores_data`, `system_settings`, `tasks_data`, and `users_data`.

Observed counts in the currently committed export are not guaranteed to be current; do not use that file as the definitive production snapshot. A fresh export from the live Firebase database is required before migration.

Firebase RTDB API usage is extensive: the main files use `ref`, `set`, `update`, `remove`, `push`, `transaction`, `once`, `on/off`, `orderByChild`, `startAt`, and `limitToLast`. A thin REST rewrite that only supports simple CRUD will not preserve current behavior. Plan either a compatibility adapter or a careful migration of each call site. Preserve atomic multi-location updates, transaction semantics, push IDs, listeners, and offline outbox behavior.

MQTT is also used for refresh notifications and employee presence. In the current code MQTT messages are generally refresh signals rather than full application data replication. Preserve those user-facing scenarios, or replace them with an equivalent realtime event mechanism after testing.

Product photos and files must be moved to Yandex Object Storage. The old R2 Worker is legacy source only.

The Android app is a WebView wrapper and will require an app URL/trusted-domain change after the new website has been deployed. Do not update the Android production URL before the new site has passed testing.

## Important existing-data exposure discovered

The GitHub repository was public when inspected. It contains an RTDB export with employee/admin-related records; sampled `users_data` records include a `password` field. The current source also contains a `SUPER_ADMINS` array with hardcoded credentials. Do not copy/reprint any actual credential values into new files, commits, chat messages, or logs.

This is a serious exposure regardless of the user's stated low priority on security. At minimum, do not create new public exports or commit new secrets, and advise the user to make the repository private and rotate any credentials that may have been exposed. Keep this concise and focused; the main project goal remains a faithful clone/migration.

## Agreed development strategy

1. Keep `main` and the live app unchanged.
2. Build the new version in `easy-v2/yandex-cloud`.
3. Preserve the current UI and business logic wherever feasible.
4. Start with a compatibility/data abstraction layer and a PostgreSQL schema that initially preserves full original record payloads and IDs (e.g., JSONB + original path/key) to avoid dropping unknown fields.
5. Implement server-side atomic operations and idempotency.
6. Move images to Yandex Object Storage and retire the legacy R2 Worker after checksum verification.
7. Obtain a fresh Firebase export, migrate, and reconcile record counts, sales/expense totals, payroll, and stock.
8. Test multiple users/devices and offline queues.
9. Switch web/Android clients only after functional parity and data reconciliation.

## Immediate next tasks

1. Convert the provisional PostgreSQL prototype to YDB Serverless using the YDB Node.js SDK and YQL.
2. Design partitioned/keyed YDB tables that preserve Firebase root/path/key and unknown payloads without a single hot document per root.
3. Implement server-side Easy authentication, role/org/store authorization, idempotency and transactional commands for sales, stock, returns, cash, payroll and shifts.
4. Implement batched/cursor-based realtime sync and measure API Gateway requests, Function invocations, YDB RU/storage and Yandex Object Storage usage against the 500 RUB budget.
5. Build and test a Node.js 22 Cloud Function; then add private API Gateway integration and invoke IAM.
6. Verify billing-account free-tier headroom and edge abuse protection; if no safe hard ingress limit can be established, do not publish a public API under an absolute 500 RUB guarantee.
7. Run an authenticated terraform plan, show exact resource changes and itemized estimated costs, and obtain a separate approval before any resource creation.
8. Only after data reconciliation and full visual/business/offline tests, consider switching web/Android clients.

After restoring Yandex Object Storage, Terraform CI run 47300662556 passed fmt/init/validate for the YDB + bucket resources and run 47300667793 passed for bucket variables/outputs. The deploy script summary is being checked separately. Backend CI run 47300884311 passed; the current backend remains a PostgreSQL prototype and is not production-ready. No live terraform plan or apply has been run, and no Yandex resources have been created. Continue in Russian and with simple Windows instructions; do not repeat known Cloud ID, Folder ID, billing status or Windows preference.

## First message in a new chat

Start by saying that you found and read `docs/CHAT_HANDOFF.md` on branch `easy-v2/yandex-cloud`, briefly restate the agreed goal (faithful clone, Yandex Cloud storage), then continue with the next concrete task. Do not ask the user to repeat the Cloud ID, Folder ID, billing status, or Windows preference unless the repository/branch context is unavailable.


## Backend scaffold status (2026-12-04)

Added under `backend/`:
- Node.js 22+ ESM package currently using pg 8.23.1 as a temporary prototype.
- PostgreSQL pool, SQL migration runner and initial SQL schema are legacy prototype code only; production target is YDB Serverless and these components must be replaced with YDB SDK/YQL.
- Generic RTDB path validation, Firebase-compatible monotonic push-ID generator and scrypt password utilities.
- Health-only HTTP service: `/health/live`, `/health/ready`; all other routes return 404. No public business/data API exists yet.
- Unit tests for path validation, push IDs and password hash/verify.

CI: GitHub Actions backend run **47300884311** completed successfully: syntax check and unit tests passed. Terraform CI runs **47300662556** and **47300667793** passed fmt/init/validate after the Yandex Object Storage bucket and variables/outputs were restored. No live plan/apply has run.

The production YDB API/data contract is in `docs/EASY2_BACKEND_CONTRACT.md`; Firebase roots and observed method usage are in `docs/EASY2_FIREBASE_INVENTORY.md`. Do not port the old PostgreSQL one-document-per-root model. Partition by root/entity key and implement atomic YDB commands for sales, stock, cash, returns, payroll and store shifts. Batch/cursor realtime events to reduce Functions and API Gateway invocations.

The current repo has no Firebase security-rules file. Inspect actual live RTDB rules before migration. The old login logic includes hardcoded super-admin credentials and the existing photo Worker submits an Easy password for checking; do not copy either pattern into the new backend. New imports must hash legacy account passwords and strip plaintext password fields from compatibility payloads; provision hardcoded super-admin identities through a secure reset/invitation, not credential reuse.

The hard budget target is <=500 RUB/month. Free-tier quotas are shared at billing-account level and are not a hard spend cap. Do not deploy a public API until workload, remaining free quotas and ingress abuse controls have been checked.

### Дополнительное предостережение по API rate limits

Не использовать старую API Gateway rate-limit extension как механизм гарантированного лимита — актуальная документация помечает её как deprecated/unsupported. Application-level throttle внутри Cloud Function не предотвращает тарификацию уже принятого Gateway request. Перед public rollout проверить текущую edge-защиту/Smart Web Security; если нельзя установить реальный входящий hard cap, абсолютный потолок 500 RUB не гарантируется и запускать открытый API нельзя.


### Existing photo storage decision — 2026-12-04

The repository contains legacy Cloudflare R2 Worker code and a bucket binding for the previous photo store. It is not part of the target architecture. Inventory and export its objects, migrate them to Yandex Object Storage, verify counts and SHA-256 hashes, switch the app, then retire the old Worker/R2 integration.

The current photo Worker checks raw Easy username/password through Firebase. Before Firebase is retired, replace this with a short-lived signed upload token issued by YDB backend. Worker validates signature, expiry, org/store scope and allowed key prefix. Never send raw Easy passwords to Worker.


**Latest file storage decision:** Yandex Object Storage is the only file store. Move the old photo archive from the legacy R2 source, verify its contents, switch all uploads/downloads to Yandex and retire the old Worker/R2 code after the rollback period.


### Final authoritative clarification — user correction

The user corrected the prior R2 suggestion: **do not use R2 at all as the target.** Yandex Cloud is the single provider for all persistent app data/files: YDB Serverless for transactional records and Yandex Object Storage STANDARD for photos/attachments/exports. Legacy R2 code is only a source archive to migrate from, then retire. The active Terraform now includes both YDB and a private Yandex Object Storage bucket with 1 GiB max size and scoped runtime permissions; R2 is not a target service.

Latest bucket-enabled Terraform CI runs **47300957732** and **47300950263** both passed all steps: checkout, Terraform setup, fmt-check, init -backend=false and validate. The backend code remains a provisional PostgreSQL prototype and needs conversion to YDB SDK/YQL. No real plan/apply has run; no resources exist in Yandex Cloud. `main` remains unchanged.


---

# Current verified handoff — 2026-12-04 (supersedes older status notes below)

## Repository state
- Repository: https://github.com/titan1997kostik/easy
- Active development branch: `easy-v2/yandex-cloud`
- Branch HEAD at this audit: `6b29e68563bef2d9686468806936134701df4374`
- Production/main HEAD: `0eb7932064cd8f105d5f43969d303ae050b04d01`
- Compare result: `easy-v2/yandex-cloud` is 404 commits ahead of `main`, 0 behind.
- Do all ongoing Easy 2.0 work on `easy-v2/yandex-cloud`. Do not merge to main or change the live Android URL without explicit approval and successful acceptance testing.
- Chat continuity files are `docs/CHAT_HANDOFF.md` (authoritative current handoff; append new verified state) and `docs/CHAT_LOG.md` (chronological log; append each work session). Keep both updated after meaningful work.

## Active architecture: important correction to older notes
The active Function entry point is `backend/index.js` → `backend/src/clean/handler.js`. This is the clean Easy 2.0 backend, not the old PostgreSQL prototype/legacy Firebase-compatible handler.
- Backend package has YDB SDK dependencies (`@ydbjs/auth`, `@ydbjs/core`, `@ydbjs/query`) and AWS S3 signing libraries for Yandex Object Storage's S3-compatible interface.
- Clean schema is in `backend/src/clean/schema.js`, currently version `001`, and creates domain tables prefixed `app_*`.
- Use `npm run db:clean-schema` for the clean app schema and `npm run db:bootstrap-clean-admin` for the clean initial administrator. Do not confuse these with the older compatibility/prototype scripts `db:schema` and `db:bootstrap-admin`.
- Legacy/compatibility files remain in `backend/src/db` and historical documentation. The clean application does not currently use the legacy generic RTDB compatibility adapter as its active Function entry point.
- Frontend lives separately in `easy2/`; the root `index.html` remains the legacy app.

## Verified implementation at HEAD
### Frontend (`easy2/`)
- Separate responsive clean app shell, login, mobile navigation and static-only service worker.
- Auth/session requests use the clean API. Access/refresh tokens are held in page memory, not localStorage or service-worker cache; refresh is attempted after 401.
- Organization/store overview and admin store creation.
- Product catalogue list/create and unique SKU handling.
- Staff list/create with seller-to-store assignment and guarded admin provisioning.
- Stock view and admin quantity adjustment.
- Initial sales screen: single-product checkout and recent sales list.
- Initial finance screen: cash ledger summary and one-off expense form.
- Product photo upload UI, private signed download rendering and photo replacement controls are now connected.
- `easy2/config.js` deliberately keeps `apiBaseUrl: ""` and `apiEnabled: false`; the login/API remain disabled until a real protected HTTPS endpoint is deployed.

### Backend / YDB
Active route families in `backend/src/clean/handler.js`:
- Authentication: `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`.
- Workspace and administration: `GET /api/v1/workspace`, `POST /api/v1/stores`, `GET|POST /api/v1/products`, `GET|POST /api/v1/users`.
- Inventory: `GET /api/v1/stock`, `POST /api/v1/stock/movements`.
- Sales: `GET|POST /api/v1/sales`.
- Finance: `GET /api/v1/finance`, `POST /api/v1/expenses`.
- Private product photos: `POST /api/v1/files/upload-policy`, `POST /api/v1/files/download-urls`, `POST /api/v1/products/photo`.

Implemented backend rules include DB-backed auth/session state, server-derived org/store permissions, seller store scoping, integer kopecks, SKU uniqueness, audit records, UUID idempotency for stock/sales/expenses, no-negative-stock validation, and transactional checkout/expense writes. Checkout currently handles one product line from the frontend; the database schema contains additional domain tables that do not mean their corresponding business workflows are implemented.

### Private Yandex Object Storage photo flow
- The Terraform target defines a private Object Storage bucket, not a public bucket.
- Upload/download signing uses Yandex IAM ephemeral access keys for a dedicated storage-signer service account; signer permissions are constrained to the bucket and exact object/action policy.
- Photo keys are organization/product scoped; backend verifies uploaded objects and rejects unsupported MIME/oversized objects before linking.
- Latest code includes the clean photo endpoints and UI. This supersedes earlier notes in this file and in `docs/EASY2_CLEAN_START.md` that said clean photo endpoints/UI were still absent.
- The latest photo changes have failing unit tests; do not treat photo upload as CI-verified until the blocker below is fixed and CI rerun passes.

## Current CI status at HEAD
Backend workflow run [47318278550](https://github.com/titan1997kostik/easy/actions/runs/47318278550), commit `6b29e68563bef2d9686468806936134701df4374`:
- JavaScript syntax checks passed.
- Unit tests: 105 total, 102 passed, 3 failed.
- Failure 1, test `download URL creation validates every key against org and existing product`: expected `CleanFilesError`, received `FileScopeError` for a photo key outside the authorized org.
- Failure 2, test `photo linking verifies the uploaded object and updates only the matching product`: test fake DB throws `Assignment to constant variable` at `backend/test/clean-files.test.js:72`.
- Failure 3, test `rejects linking a photo key from another org or product`: expected `CleanFilesError`, received `FileScopeError`.
- Likely repair points: normalize/catch `FileScopeError` from `validateStockPhotoKey` inside `backend/src/clean/files.js` so the clean service has a consistent public error type; fix the fake transaction state handling in `backend/test/clean-files.test.js` (the mock tries to reassign a constant). Re-run `npm run check`, `npm test`, then confirm GitHub Actions passes.
- Previous backend run [47317181845](https://github.com/titan1997kostik/easy/actions/runs/47317181845) passed 97 tests before the latest photo-flow changes. That result does not override the newer failing run.
- Terraform validate workflows and configuration exist under `.github/workflows/terraform-validate.yml` and `infra/yandex-cloud/`; earlier CI runs recorded in this log passed fmt/init/validate. A Terraform validation pass is not a live deployment or plan.

## Not yet implemented / not production-ready
- Full parity with old Easy UI, screens, roles, calculations and business workflows. Current Easy 2.0 is a clean initial subset, not yet indistinguishable from the old app.
- Multi-line cart, discounts/promotions, full returns/refunds.
- Stock transfers, purchasing, suppliers and supplier balances.
- Shift open/close, opening cash, cash count/reconciliation and cashier close reports.
- Payroll, recurring expense workflows, tasks, analytics and exports.
- Full edit/disable/delete management flows.
- Durable offline outbox, conflict/retry replay and realtime listener/event delivery across devices.
- Live YDB integration tests, concurrency/load tests and measured request/RU/storage consumption.
- Cloud Function/API Gateway deployment, ingress abuse protection/rate controls, monitoring and cost metering.
- End-to-end browser/mobile/Android WebView, multi-user/multi-store and offline acceptance tests.

## Cloud state and release gates
According to the latest checked-in deployment notes, no YDB database/bucket has been provisioned in the target folder; the clean schema has not been applied live; no new clean super-admin has been provisioned; API flags remain disabled; `easy2/config.js` API URL is blank; no authenticated Terraform plan/apply or production cutover has been performed. This is repository/documentation state, not an independent read of the Yandex Cloud billing console.
- Terraform target: YDB Serverless (on-demand, 1 GiB storage ceiling), private Yandex Object Storage bucket (1 GiB cap), runtime SA, isolated storage-signer SA and narrow IAM bindings.
- Budget target remains <=500 RUB/month; free quotas are shared at billing-account level and are not a hard spend cap.
- Do not run `terraform apply`, apply a live schema, create the initial admin, enable public API flags, switch GitHub Pages, or change the Android trusted URL without a fresh plan/cost review and explicit approval.
- No Firebase users or business data are to be imported: user decision is a new empty system. Old Easy/Firebase/R2 data remains untouched; fresh import/migration is not part of the clean-start decision unless separately requested.
- Android `app/` remains the old WebView wrapper with its existing trusted origin/app URL. Do not switch it before parity/acceptance tests.

## Security warning carried forward
The repository is public and contains a legacy Firebase RTDB export with employee/admin-related records; historic source also included hard-coded administrator credentials. Do not repeat, export, or commit secret/credential values. Make the repository private and rotate credentials that may have been exposed. Do not copy old passwords/accounts to the new app.

## Next concrete task for the next chat
1. Fix the three failures in `backend/test/clean-files.test.js` / `backend/src/clean/files.js` without weakening org/product authorization.
2. Verify backend checks and the newest GitHub Actions run is green.
3. Refresh this handoff and chat log with the new SHA and CI result.
4. After green CI, continue on the missing Easy workflows starting from a documented feature inventory of the original app. Keep old `main` and production unchanged.


---

# Latest progress — 2026-12-04 (HEAD before this handoff update: 863664e21efc300a6197ebcc805191fb33f32b78)

## Completed in the latest work session
1. Fixed clean photo API scope errors:
   - `backend/src/clean/files.js` imports `FileScopeError` and translates failures from `validateStockPhotoKey` into the clean API's `CleanFilesError` contract, retaining the 403 status and forbidden code.
   - This preserves cross-organization/product file access checks; it does not weaken authorization.
2. Fixed the clean photo test fixture:
   - The transaction fixture's state binding is mutable so commit can replace the state snapshot.
   - The audit-event mock now maps only actual SQL interpolation parameters. Literal SQL values `"product"` and `"photo_linked"` are not interpolation parameters.
3. Expanded clean sales UI in `easy2/app.js`:
   - Cart accepts multiple distinct products.
   - User can set quantity per product and remove a product from the cart.
   - Quantity is checked against selected-store stock in the UI; backend still independently validates and commits the sale.
   - A whole-check discount in RUB is converted to integer kopecks and sent as `discountKopecks`.
   - Checkout sends all cart lines, discount and payment in one request to the existing atomic YDB sales transaction.
4. Added responsive cart styles to `easy2/styles.css`.
5. Added a backend unit test to `backend/test/clean-sales.test.js`: two products, one overall discount, one card payment, two stock deductions and two sale item rows.
6. Updated `.github/workflows/backend-checks.yml`: changes under `easy2/**` now trigger validation for both push and pull_request, because `npm run check` already syntax-checks the frontend.

## CI verification
- Photo/error/test fixture fixes: [run 47320376932](https://github.com/titan1997kostik/easy/actions/runs/47320376932) — success.
- Frontend syntax checks and CI path-filter update: [run 47320594945](https://github.com/titan1997kostik/easy/actions/runs/47320594945) — success.
- Latest complete backend + frontend checks: [run 47320664443](https://github.com/titan1997kostik/easy/actions/runs/47320664443) — success, **106 tests passed, 0 failed**. Node syntax check and test job both passed.
- Note: the previous failed runs correspond to intermediate commits before the fixes. The latest run above is green.

## Current branch / files
- Branch: `easy-v2/yandex-cloud`.
- Application changes: `backend/src/clean/files.js`, `backend/test/clean-files.test.js`, `easy2/app.js`, `easy2/styles.css`, `backend/test/clean-sales.test.js`.
- CI change: `.github/workflows/backend-checks.yml`.
- No changes to `main`, legacy root `index.html`, production Firebase, Android URL, or Yandex Cloud resources.

## Next recommended implementation steps
1. Build a verified screen/feature parity matrix by comparing old Easy screens and workflows with current Easy 2.0 routes/UI. Use the existing Firebase root inventory as a source map, but inspect original UI and business logic before assuming each root corresponds to a feature.
2. Continue POS parity after the multi-line cart: verify whether the old app supports split payment and, if confirmed, expose the backend's existing multi-payment support in the new checkout.
3. Implement returns/refunds with stock restoration and payment/cash ledger reversal as one idempotent YDB transaction.
4. Implement store shifts: open/close, opening cash, actual cash count, variance and shift report.
5. Implement purchases/suppliers and stock transfers.
6. Add recurring expenses, payroll, tasks and analytics.
7. Add offline outbox/replay and realtime multi-device updates.
8. Keep API disabled and app local-preview-only until live deployment and acceptance testing are separately approved.

The application is still not a complete functional clone. Multi-line checkout is now implemented in the clean frontend, but visual/business parity with the full legacy Easy remains a multi-stage task. The backend tests use fake YDB executors; live YDB integration is still outstanding.


---

## Feature parity matrix added — 2026-12-04

A dedicated legacy-to-clean comparison is now maintained in [`docs/EASY2_FEATURE_PARITY.md`](./EASY2_FEATURE_PARITY.md). It captures the 16 legacy navigation pages, current clean UI/API capability, partial/not-implemented status, cross-cutting offline/realtime/authorization requirements and recommended implementation sequence. Read this before choosing the next parity feature. The matrix explicitly distinguishes schema tables from fully implemented workflows.


---

# Latest verified progress — 2026-12-04 (verified code before documentation commits below)

## New sales checkout — completed in clean Easy 2.0
- `easy2/app.js`: multi-product cart, per-product quantity editing, remove line, whole-receipt discount in RUB converted to integer kopecks.
- Split payment UI supports: `cash_check` (наличные с чеком), `cash_no_check` (наличные без чека), `card`, `sbp`, `transfer`; a two-part split payment allocates exact kopeck amounts across two methods.
- Backend `backend/src/clean/sales.js` validates payment rows sum exactly to the discounted total. Cash variants (legacy `cash` alias, `cash_check`, `cash_no_check`) write positive cash-ledger entries. Card/SBP/transfer do not change physical till cash.
- Sale, payment rows, stock deductions/movements, cash rows and audit are committed in one YDB transaction with UUID/request-hash idempotency.

## Full receipt returns and cancellation — initial implementation
- `backend/src/clean/schema.js`: `app_returns` stores currency, request hash and original payment breakdown JSON; `app_return_items` stores snapshot rows.
- `backend/src/clean/sales.js`: `createReturn` and `cancelReturn` implement receipt-level return and cancellation in one YDB transaction.
- Routes in `backend/src/clean/handler.js`:
  - `POST /api/v1/sales/returns`
  - `POST /api/v1/sales/returns/cancel`
- Return operation restores every item from the receipt to the same store, writes positive stock movements, reverses the cash portion only (negative cash ledger entries), updates sale/return status and writes audit. Original payment-method breakdown is saved so cancellation can reverse the return exactly.
- Cancellation removes returned quantities from stock only when available stock is sufficient; otherwise the complete transaction fails and return remains active. It writes negative stock movements and restores only the original cash payment portions.
- The return UUID is idempotent; replaying the same request cannot return stock/refund cash twice. Active return ID is included in sales-history API results.
- `easy2/app.js`: sales history now shows `Оформить возврат` and `Отменить возврат` actions.
- Whole-receipt only: a multi-line receipt is returned as a complete receipt. Partial returns of individual lines / quantities are **not yet implemented**. Return cancellation requires the returned stock to still exist in that store; the operation is rejected rather than creating negative inventory.
- Receipt discount is apportioned across return-line snapshots using integer-safe arithmetic; line totals exactly reconcile to receipt total.

## Latest CI
- [GitHub Actions run 47322388854](https://github.com/titan1997kostik/easy/actions/runs/47322388854) — success, **113 tests passed, 0 failed**; frontend/backend syntax checks and backend tests succeeded.
- The earlier failures during the returns work were intermediate commits while the fake-YDB fixture and the return-line total calculation were being fixed. They are superseded by the green latest run above.
- Unit tests use a fake YDB executor. No live YDB integration test has been run.

## Documentation refreshed
- `docs/EASY2_FEATURE_PARITY.md` now marks split payment and full-receipt return/cancel as implemented; partial line return remains outstanding.
- `easy2/README.md` and the clean-start section at the top of `backend/README.md` describe the current checkout, payment methods, return endpoints and limitations.
- Keep `docs/CHAT_HANDOFF.md` and `docs/CHAT_LOG.md` appended after each substantial work session.

## Next implementation order
1. Add partial line/quantity returns with exact allocation of receipt-level discount and proportional original payment-method refunds; preserve idempotency and cash reversal.
2. Implement store shifts and cash reconciliation: opening cash, cash collections, actual cash count, variance, close report.
3. Implement purchases, suppliers, receipt of stock, store transfers, thresholds and purchase queue.
4. Implement employee edit/disable, breaks, payroll/rates and payments.
5. Implement analytics, plans, tasks, achievements, cost attribution and audit UI.
6. Implement durable offline outbox/replay, conflict handling and realtime multi-device refresh.
7. Finish organization/settings, export, Android/WebView and acceptance tests after web/business parity.

## Release / cloud state remains unchanged
- Continue on `easy-v2/yandex-cloud`.
- `main`, old root UI, Firebase production, Android URL and live cloud resources remain unchanged.
- API URL and frontend API flag remain off; no live YDB database/schema/admin or bucket provisioning has been performed according to checked-in deployment notes.
- Do not claim full Easy parity: multiple legacy workflows remain. Do not perform deployment or cutover as part of ordinary feature work.


---

# Latest verified progress — 2026-12-04: partial returns completed

## Partial returns by product and quantity
- `backend/src/clean/sales.js`: `createReturn(principal, input)` accepts optional `items: [{ productId, quantity }]`. When omitted, it returns all remaining quantities; when supplied, it returns only selected quantities. Products must belong to the sale; quantities must be positive whole numbers and cannot exceed the not-yet-returned sold quantity.
- Multiple partial returns against one receipt are supported. Each active return stores its selected return item snapshots and its exact payment-method refund breakdown in `app_return_items` / `app_returns`.
- Whole-receipt discount is allocated proportionally to sale lines using integer arithmetic; each line's discounted amount is then split into per-unit kopeck amounts. Repeated returns of quantities for the same product consume the remaining unit amounts deterministically so all partial return totals add up exactly to the original discounted sale total.
- Original split payments are grouped by payment method and refund portions are allocated proportionally to the cumulative returned amount. Each new return only posts the delta from previous active returns. Cash methods (`cash`, `cash_check`, `cash_no_check`) create negative cash-ledger entries; card/SBP/transfer never alter physical till cash.
- Sale status is `paid`, `partially_returned`, or `returned` according to active returned quantities. Return records themselves stay `returned` until cancelled.
- `cancelReturn` restores selected stock quantities and cash amounts from the saved payment breakdown. To preserve the deterministic unit/payment allocation, active partial returns must be cancelled in reverse order (latest first). Trying to cancel an older return while a newer one is active returns `return_cancellation_order`. If stock is no longer available, cancellation fails atomically and does not create negative stock.
- Returns are UUID/idempotency protected. The history API exposes each sale's sold quantity, returned quantity and remaining quantity per product, plus the latest active return ID.

## Partial-return UI
- `easy2/app.js`: every sale card shows each product line with sold / returned / remaining quantity. Users can set return quantities per item, return the selected quantities, return everything remaining, or cancel the latest active return.
- UI actions update the sale history after the API confirms success; invalid and insufficient-return requests show an error state.
- `easy2/styles.css`: responsive per-item quantity controls and return actions.

## Latest CI
- Latest complete run [47323750033](https://github.com/titan1997kostik/easy/actions/runs/47323750033) — success, **116 tests passed, 0 failed**; syntax checks for backend and frontend succeeded.
- Additional frontend/UI workflow [47323742755](https://github.com/titan1997kostik/easy/actions/runs/47323742755) — success, **116 tests passed, 0 failed**.
- New coverage includes sequential partial returns, discounted mult-line totals, proportional split cash refunds, cancellation order, insufficient remaining quantity and item-level sales-history quantities.
- Tests use fake YDB executors. Live YDB integration, concurrency/load testing and Cloud Function/API Gateway acceptance are not yet done.

## Documentation refreshed
- `docs/EASY2_FEATURE_PARITY.md`: partial/full line returns and reverse-order cancellation marked implemented.
- `docs/EASY2_CLEAN_START.md`: outdated single-line checkout / no-photo / no-return status refreshed.
- `easy2/README.md` and current clean section in `backend/README.md`: payment, return routes, limitations and latest CI updated.
- `docs/CHAT_HANDOFF.md` and `docs/CHAT_LOG.md`: append latest state after each substantial work session.

## Next implementation stage: store shifts and till reconciliation
Compare legacy behavior, then add clean backend + UI for:
1. Open shift for a store, opening physical cash balance and active-shift uniqueness.
2. Show shift start time, employee, store and cash expected from opening balance plus signed cash ledger changes.
3. Close shift with actual counted cash; persist expected cash, counted cash, variance, close time/user and note/report.
4. Admin visibility for store shifts and shift history; seller sees only own active shift and assigned store.
5. Tests for duplicate open, concurrent/duplicate close, cash sales, cash expenses, partial returns, collections and variance reconciliation.
Use existing `app_store_shifts`, `app_active_shifts`, `app_cash_entries` and YDB transactions; add schema fields only when required by the verified legacy behavior.

## Unchanged release boundary
Continue on `easy-v2/yandex-cloud`. Do not alter `main`, the live legacy app/Firebase, Android production URL, API feature flags or live Yandex resources. API remains disabled until the separate deployment/integration/acceptance gates are completed.


---

# Recovery audit — 2026-12-04 (after conversation interruption)

## Verified repository state
- Repository: `titan1997kostik/easy`
- Active work branch: `easy-v2/yandex-cloud`
- Current HEAD when this note was written: `4e9b4df00f2f4952fc2602e3f4c1b36cd2a644ad`
- Latest commit: [schema: add store shift cash reconciliation snapshots](https://github.com/titan1997kostik/easy/commit/4e9b4df00f2f4952fc2602e3f4c1b36cd2a644ad)
- Latest CI for this exact HEAD: [run 47324167413](https://github.com/titan1997kostik/easy/actions/runs/47324167413) — success, **116 tests passed, 0 failed**, frontend/backend syntax checks passed.
- No uncommitted local workspace is available to this chat; GitHub branch contents are the source of truth.

## What is implemented and verified in the clean Easy 2.0 branch
1. Clean frontend shell and auth/session flow; current UI navigation has seven main areas: overview, sales, products, stock, finance, team and settings. Login remains disabled in local preview because API URL is blank and `apiEnabled=false`.
2. Organization/store workspace reads and admin store creation; clean users/staff list and creation with backend organization/store role checks.
3. Product list/create and private Yandex Object Storage photo flow: upload policy, direct signed form upload, object verification/linking and signed download URLs. Photo scope checks are enforced and normalized through the clean API error contract.
4. Store-scoped stock view and administrator stock adjustments with quantity bounds, audit and UUID/idempotency protections.
5. Sales: multi-product cart, per-line quantities, receipt-wide discount, supported payment methods `cash_check`, `cash_no_check`, `card`, `sbp`, `transfer`, and two-method split payment. Payment rows must sum exactly to the discounted total. Only physical cash methods move the till ledger.
6. Sales returns: selected product/quantity partial returns or all remaining items; multiple returns per receipt; discount allocated in integer kopecks down to units; refunds allocated proportionally across original split methods; stock, cash ledger, sale status and audit update in a YDB transaction. The sales UI shows sold / returned / remaining units and offers selected/all remaining return plus cancellation of the latest active return. Partial returns must be cancelled newest-first (LIFO); cancellation is refused if stock is no longer available. UUID idempotency prevents duplicate effects.
7. Finance: administrator summary and expense create/list. Cash expenses post negative cash entries; card/transfer expenses do not change cash.
8. CI now runs when either `backend/**` or `easy2/**` changes and checks frontend/backend syntax plus backend unit tests.

## Store shift stage — what the repository currently contains
- The shift schema has tables `app_store_shifts` and `app_active_shifts`.
- Commit `4e9b4df` added these fields to `app_store_shifts`: `opening_expected_cash_kopecks`, `opening_variance_kopecks`, `expected_cash_kopecks`, `variance_kopecks`, `opening_request_hash`, `closing_request_hash`.
- These fields are intended to preserve expected-vs-counted cash snapshots and protect open/close retries.
- **Not implemented yet:** no `backend/src/clean/shifts.js`, no shift API routes in `backend/src/clean/handler.js`, no shift frontend in `easy2/app.js`, and no shift-operation tests. Existing table definitions alone are not functional shift management.
- Legacy code was inspected: it enforces one active shift per store, seller ownership, admin override, cash confirmation on open/close, duplicate same-day close/reopen guard with admin one-time permission, and shift reports that reconcile cash sales, returns and cash expenses. The old code also has offline-open queue and salary-on-close logic; these require explicit migration design, not blind copying.

## Still missing — major feature parity
- Shift open/close, opening cash, actual cash count, expected cash calculation, variance snapshots, close reports, shift history and cash collections/adjustments.
- Purchases, suppliers, purchase orders, receiving stock and supplier balances.
- Store-to-store stock transfers and restock / purchase planning.
- Employee editing/disabling, breaks, payroll/rates/payout workflows.
- Dashboard analytics, plans, tasks, achievements, organization audit UI and full org/settings management.
- Detailed receipt view, filters/search/export, print/acquiring/tax reporting parity.
- Offline durable outbox/replay, conflict resolution, realtime multi-device updates.
- Android/WebView update and acceptance testing.

## Infrastructure / release blockers
- The clean app is not deployed. API URL remains blank; API feature flags are off.
- No live YDB schema/application integration, concurrency/load, end-to-end, browser or Android acceptance has been performed. Current 116 tests use fake YDB executors.
- Yandex cloud target resources remain subject to separate cost/quota review and explicit deployment approval.
- Legacy `main`, Firebase production, old root UI, Android production URL and live cloud resources have not been changed by this work. Keep the clean branch isolated.

## Immediate next coding task
Implement a clean `backend/src/clean/shifts.js` service and tests first, then expose routes and UI:
1. Open shift idempotently with an explicit counted opening cash amount; calculate expected cash from prior signed cash-ledger entries and persist opening expected cash plus variance.
2. Enforce one active shift per organization/store through `app_active_shifts` in the same YDB transaction.
3. Close only the owner’s shift (admin override with audit); calculate current expected cash from opening counted cash plus cash ledger entries after open; store counted closing cash, expected cash and variance atomically; remove the active-shift row.
4. Return shift history and cash report to authorized admin/seller scope.
5. Add tests for duplicate opens, retry hashes, owner/admin permissions, cash sale/expense/return impacts, discrepancy, duplicate close and concurrent open/close.
6. Decide whether legacy offline shift-open and salary accrual-on-close are to be migrated in separate explicit steps.

Keep `docs/CHAT_HANDOFF.md` and `docs/CHAT_LOG.md` updated on every significant commit. Read this recovery audit first in the next chat.


---

# Current checkpoint — 2026-12-04: backend shifts block

This checkpoint supersedes the older recovery-audit statements above that described shift service/routes/tests as not implemented.

## Verified code state
- Repository: `titan1997kostik/easy`
- Branch: `easy-v2/yandex-cloud`
- Code commit for this block: [52dea7b](https://github.com/titan1997kostik/easy/commit/52dea7b5d97070fbfa944824eca9d6e6196b0464)
- CI for that code commit: [run 47325699681](https://github.com/titan1997kostik/easy/actions/runs/47325699681) — success, **122/122 tests**, no failures; syntax checks passed.
- New files: `backend/src/clean/shifts.js`, `backend/test/clean-shifts.test.js`.
- Modified: `backend/src/clean/handler.js` (four shift routes and typed error mapping), `backend/package.json` (syntax checks).

## What the shifts backend now does
1. `POST /api/v1/shifts/open`: accepts `shiftId` UUID, `storeId`, `openingCashKopecks`, optional note; snapshots current cash-ledger balance, saves the counted opening cash and variance, creates the shift and active-store pointer in one transaction.
2. `POST /api/v1/shifts/close`: accepts `shiftId`, `storeId`, counted `closingCashKopecks`, optional note; calculates expected closing cash as opening counted cash plus signed cash-ledger movements since opening; stores counted/expected/variance/close user/time and removes active pointer atomically.
3. `GET /api/v1/shifts?storeId=...&limit=...`: scoped shift history. Sellers automatically resolve to their assigned store; an all-store administrator must name a store.
4. `GET /api/v1/shifts/report?storeId=...&shiftId=...`: shift snapshot and cash movements grouped by ledger entry type. Closed reports cap movements at `closed_at`.

Authorization: seller can work only in the assigned store and close/read their own shifts. Admin can close another employee's shift; this is audited as an override. One active shift per org/store is enforced by `app_active_shifts` primary key in the same YDB transaction. Open/close use request hashes and UUID IDs for idempotency/conflict protection.

## Tests and limitations
The new tests cover open snapshot/variance/replay, active-shift uniqueness, reconciliation of cash sale + return + cash expense, report end-time bound, close replay/conflict, seller ownership, admin override and audit, validation and store scope. CI uses fake YDB executors; it does not prove production YDB serializability or end-to-end API behavior.

**Still not implemented for shift parity:** frontend controls/screens, collection/deposit and manual till adjustment workflows, legacy same-day reopen one-time admin permission, offline open queue/replay, close preconditions involving outstanding tasks, payroll accrual on close, live YDB concurrency tests. Do not describe the full shift feature as complete.

## Next discrete implementation block
Build the frontend shift UI only: current shift state, opening cash count form, closing cash count form, shift history and per-shift cash report/variance. Use the existing four API routes and selected store. Keep API disabled in configuration and do not deploy. Treat cash collections/adjustments, offline reopen queue, legacy task checks and salary accrual as later separate blocks.

## Release boundary
Branch remains `easy-v2/yandex-cloud`. API feature gate stays disabled; no live YDB acceptance or deployment. Legacy `main`, production Firebase, Android production URL and live Yandex Cloud resources remain unchanged.


---

# Current checkpoint — 2026-12-04: cash shift frontend block

This checkpoint supersedes the previous "Next discrete implementation block" note that asked for the shift UI.

## Verified repository state
- Repository: `titan1997kostik/easy`
- Branch: `easy-v2/yandex-cloud`
- Current code HEAD: [9e10166](https://github.com/titan1997kostik/easy/commit/9e10166637f84fb82f1a9c5523cfab61fb02ea42)
- CI for this exact HEAD: [run 47326372458](https://github.com/titan1997kostik/easy/actions/runs/47326372458) — success, **122/122 tests**, 0 failed; JS syntax checks passed.
- Changed files: `easy2/app.js`, `easy2/index.html`, `easy2/styles.css`.
- No backend API changes in this UI block. It consumes the shift API from the previous block.

## Frontend behavior now implemented
1. A new `Касса` navigation entry is available to sellers and admins. Finance remains admin-only.
2. Admin can select a store; seller uses the assigned store.
3. The page loads the last 30 shifts via `GET /api/v1/shifts?storeId=...&limit=30`.
4. If a shift is active, it loads its report via `GET /api/v1/shifts/report` and shows opening count, expected opening cash, opening variance, cash movements and current expected cash.
5. Open form posts a UUID `shiftId`, store, counted opening cash in kopecks and optional note to `POST /api/v1/shifts/open`.
6. Close form posts the active shift ID, store, counted closing cash in kopecks and optional note to `POST /api/v1/shifts/close`.
7. History cards show status, timestamps, opener/closer, opening/closing amounts and variance. Each item has a report action; cash movements are grouped and labeled.
8. Employee names are shown in admin history using the existing `GET /api/v1/users`; sellers see their own shift as "Вы". Responsive styles were added for narrow screens.

## Current parity status and limitations
- Shift open/close/history/report now have backend and frontend surfaces. This is not yet full legacy cash parity.
- Not implemented: cash collection/deposit, manual cash adjustments, legacy same-day reopen with one-time admin permission, offline opening queue/replay, legacy close preconditions (including outstanding tasks) and salary accrual on close.
- Live YDB integration/concurrency tests and browser/Android end-to-end tests remain pending. Latest CI checks syntax and uses fake YDB executors.
- API URL / feature gate remain disabled; no deployment/cutover.
- Legacy `main`, production Firebase, Android production URL and live Yandex Cloud resources remain unchanged.

## Next discrete block
Implement **cash collection / deposit / withdrawal** as one independent cash-ledger feature: server command, authorization, UUID idempotency, audit, signed cash-ledger entry, and visibility in active/closed shift reports. Compare exact legacy rules first. Do not include offline queue, reopen permission or payroll accrual in that block.


## Final verification correction for cash shift UI checkpoint
- Final code HEAD: [8813721](https://github.com/titan1997kostik/easy/commit/88137215a2c069fa1945c8541e7c111d0711e67e).
- Final exact-head CI: [47326704088](https://github.com/titan1997kostik/easy/actions/runs/47326704088) — success, **123/123 tests**, 0 failures; frontend/backend syntax checks passed.
- Seller shift history is now server-filtered by `opened_by = principal.sub`; admins see the entire selected-store history. A test verifies this distinction.
- UI shows a clear message when a seller tries to open a shift while another employee already has an active shift at that store.
- This completes the shift current-state/open/close/history/report UI block only. Cash collections, manual adjustments, legacy reopen/offline/payroll behavior and live integration remain separate pending work.
