# Easy 2.0 — handoff note for a new ChatGPT conversation

Last updated: 2026-12-04

This file is a project handoff note for continuing work in a separate conversation. Read it before making changes. The source of truth is the GitHub branch listed below plus fresh inspection of the current repository state.

## MOST RECENT AUTHORITATIVE STATUS — 2026-12-04

**Hard budget decision from the user:** total recurring cloud costs for Easy 2.0 must be no more than **500 RUB/month**. Do not propose or deploy a Managed PostgreSQL cluster as the default. Yandex Cloud console showed 11,882.88 RUB/month including VAT for the smallest standard two-host PostgreSQL cluster in this folder; the user rejected this cost. This PostgreSQL option has been removed from the active Terraform configuration.

### Budget architecture now selected

- GitHub Pages remains the static frontend host.
- Yandex API Gateway is the future HTTPS entrypoint.
- Yandex Cloud Functions, Node.js 22, runs the backend on demand without prepared/minimum instances.
- Yandex Managed Service for YDB, Serverless, is the transaction database with on-demand RU and no provisioned RCU.
- Yandex Object Storage Standard is a private asset bucket capped at 1 GiB.
- One runtime service account gets narrow YDB, bucket and logging permissions.

Do not create Managed PostgreSQL, VM, NAT Gateway, VPC, Serverless Containers or Container Registry. Cloud Function and API Gateway are intentionally not in Terraform until a tested YDB backend bundle is ready.

**Important budget caveat:** free-tier quotas are shared across all clouds/services attached to the billing account. They are not a hard spend cap. Other projects may already consume part of the allowance, and charges resume after free limits. A monthly total under 500 RUB is a design target, not yet a guaranteed bill. Measure real app request/RU/storage/listener traffic, check remaining billing-account quota, add abuse/rate controls and metering before production. Billing budget alerts do not automatically stop spending.

### Latest infrastructure code

- `infra/yandex-cloud/main.tf`: Serverless YDB (1 GB storage cap, no provisioned RCU), private Object Storage bucket (1 GiB cap, no versioning), runtime service account and narrow IAM bindings.
- `variables.tf` and `outputs.tf`: YDB and bucket settings/outputs; no PostgreSQL password input.
- `deploy.ps1` and `deploy.sh`: plan-only; run init/fmt/validate/plan and do **not** call terraform apply.
- `infra/yandex-cloud/README.md`, `WINDOWS.md`: updated budget architecture and instructions.
- `docs/EASY2_BUDGET_PLAN.md`: authoritative free-tier data, internal usage ceilings, budget risks and next steps.

The new Terraform configuration passed GitHub Actions run **47298588281** (Terraform fmt, provider init and validate all successful). This is schema/syntax validation only; there is no authenticated terraform plan and nothing has been created in Yandex Cloud.

### Backend status — important distinction

The code in `backend/` is still an early PostgreSQL prototype: pg pool, SQL migration runner/schema, generic Firebase path validation, push-ID and scrypt helpers, plus a health-only HTTP server. It is **not** the production backend and must be converted to YDB SDK/YQL before deployment. Backend CI run **47297260493** passed JavaScript syntax and all 15 unit tests. Reuse generic helpers only after review.

The authoritative YDB API/data contract is in `docs/EASY2_BACKEND_CONTRACT.md`; Firebase roots and observed method usage are in `docs/EASY2_FIREBASE_INVENTORY.md`. Do not keep the earlier PostgreSQL one-document-per-root design as the production YDB schema. Partition by root/entity key and implement atomic YDB commands for sales, stock, cash, returns, payroll and store shifts. Batch/cursor realtime events to avoid one paid Function invocation per Firebase listener.

### Current next tasks

1. Convert the backend prototype from pg/SQL to YDB SDK and YQL.
2. Implement Easy auth, role/org/store authorization, transaction and idempotency rules.
3. Add low-call-cost, cursor-based/batched sync to preserve offline/realtime behavior.
4. Build Node.js 22 Cloud Function, then private API Gateway integration with service-account invocation.
5. Add metering, abuse protection and application-level throttling; prove expected workloads stay under the billing ceilings and the 500 RUB target.
6. Review a fresh Terraform plan and itemized estimated cost with the user; separately obtain approval before resource creation.

Do not repeat previously supplied Cloud ID, Folder ID, billing status or Windows preference. Keep `main` and the production app untouched.

## User's agreed goal

The user decided to build **a full functional and visual clone of the current Easy app**, preserving the existing screens, design, navigation, roles, calculations, and workflows. The main change is to move storage and backend infrastructure to **Yandex Cloud**.

Do not redesign or simplify the app unless the user later asks. Keep the current production app working while the new version is built and tested separately.

Preferred target:
- Yandex Object Storage for static site assets, product photos, file exports, and backup archives.
- Yandex Managed PostgreSQL for transactional application data.
- A Node.js backend (planned for Yandex Serverless Containers) for business operations.
- Yandex API Gateway as the API entry point.
- Preserve offline operation and cross-device synchronization.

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

The Managed PostgreSQL wizard offered versions 15–19; the draft retains PostgreSQL 17. The smallest selectable Standard compute preset shown in this folder was `s3-c2-m8` (2 vCPU / 8 GB RAM per host); the old draft's `s2.micro` was not offered in the inspected Standard selection. The default Standard cluster shown by the console had two hosts and network SSD 20 GB. Its displayed estimate was **11,882.88 RUB/month including VAT**. This is a console estimate, not a final bill; verify the current calculator and billing breakdown before any deployment.

The Terraform draft was updated to create subnets in selectable zones `a,d,e,f`, use two PostgreSQL hosts in `a,d`, and use preset `s3-c2-m8`. No paid resource has been created. The two-host configuration is intentionally only a draft until the user reviews and approves the displayed monthly cost and final plan.

TinyFish authentication was successfully used for read-only console inspection after the user saved the dedicated Yandex Cloud browser session. Do not store the setup URL, cookies, or session data in GitHub.

Do not ask the user to send passwords, IAM tokens, OAuth tokens, private keys, or service-account keys in chat. No Yandex Cloud credentials were provided. There is no direct Yandex Cloud management API connector; TinyFish browser automation is available, but it requires a saved Yandex Cloud sign-in in its browser profile.

## Current project files added to the working branch

- `docs/EASY2_MIGRATION.md` — migration scope, inventory of current data areas, proposed architecture, migration phases, and acceptance criteria.
- `infra/yandex-cloud/main.tf` — initial Terraform draft for VPC/subnets, PostgreSQL, private Object Storage bucket, Container Registry, runtime service account, and IAM bindings.
- `infra/yandex-cloud/variables.tf` — target Cloud ID/Folder ID defaults, zone, PostgreSQL preset/disk size, bucket name, database password variable.
- `infra/yandex-cloud/outputs.tf` — infrastructure IDs and connection metadata (not the database password).
- `infra/yandex-cloud/deploy.ps1` — Windows PowerShell bootstrap script. It obtains an IAM token from local `yc`, asks for the database password interactively, runs Terraform init/fmt/validate/plan, and only runs apply if the user types `CREATE`.
- `infra/yandex-cloud/deploy.sh` — Bash equivalent for macOS/Linux.
- `infra/yandex-cloud/.gitignore` — excludes state, plans, local secrets, and key files.
- `infra/yandex-cloud/README.md` — deployment notes and prerequisites.
- `infra/yandex-cloud/WINDOWS.md` — Windows setup guide.
- `backend/` — initial Node.js service scaffold, PostgreSQL migration, auth/session schema, Firebase RTDB compatibility primitives, and unit tests.
- `docs/EASY2_BACKEND_CONTRACT.md` — planned data/API compatibility, security, idempotency, migration and deployment gates.
- `docs/EASY2_FIREBASE_INVENTORY.md` — RTDB roots, nested paths and observed operation/query usage extracted from current app source.
- `.github/workflows/terraform-validate.yml` and `.github/workflows/backend-checks.yml` — CI validation workflows.

Important: these Terraform files and scripts are **an initial draft, not a verified deployment**. They have not been executed with Terraform in the user's environment and have not been applied to Yandex Cloud. No resources have been created by this workflow. Do not tell the user resources exist. The latest review pins the Yandex provider to `0.257.0` (released 2026-12-01 and latest observed on 2026-12-04). The provider v0.257.0 resource documentation confirms `password_wo` and `password_wo_version` exist; Terraform CLI 1.11+ is required for write-only arguments. Terraform now defines subnets in the four currently selectable zones `a,d,e,f`, and a two-host PostgreSQL 17 cluster in zones `a,d` using `s3-c2-m8` and 20 GiB SSD. Zone `b` is disabled for subnet and PostgreSQL resource creation. Yandex's Serverless Containers docs require subnets in all availability zones; therefore VPC networking for the future container is NOT yet cleared for deployment until Yandex confirms whether temporarily disabled zone `b` is excluded from the all-zones requirement or the zone becomes available again. The `config.access.serverless` flag was removed because provider docs describe it as access from Yandex Cloud Functions; Serverless Containers reach PostgreSQL through their VPC network and `198.19.0.0/16` service subnet. The console displayed an estimated 11,882.88 RUB/month including VAT for the default two-host standard configuration. This estimate must be reviewed against the live calculator and plan before any apply. Terraform CLI is not installed in the current assistant execution environment, so `terraform fmt`, `validate`, and `plan` remain unrun. Before running/applying:
1. Inspect current contents of these files on the branch.
2. Validate every Terraform resource and attribute against the current Yandex provider schema/version.
3. Check provider authentication behavior and the correct Yandex Cloud networking rules for Serverless Containers to PostgreSQL.
4. GitHub Actions has already passed `terraform fmt -check -recursive`, `terraform init -backend=false`, and `terraform validate`; run `terraform plan` in the user's authenticated environment and review every resource/action.
5. Review the full plan and current Yandex Cloud prices with the user. Managed PostgreSQL is an ongoing paid resource.
6. Only apply after the user explicitly confirms the exact plan and charges.

The existing scripts have not been tested. In particular, check that the write-only PostgreSQL password field used in Terraform is supported by the pinned Yandex provider version and that the script's IAM token environment variable is the provider's expected authentication variable.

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

Product photos currently use Cloudflare R2 via a Worker. Replace this with Yandex Object Storage upload/download flows, preferably short-lived signed URLs issued by the backend.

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
6. Migrate images/files to Object Storage.
7. Obtain a fresh Firebase export, migrate, and reconcile record counts, sales/expense totals, payroll, and stock.
8. Test multiple users/devices and offline queues.
9. Switch web/Android clients only after functional parity and data reconciliation.

## Immediate next tasks

1. Resolve the Yandex Cloud Serverless Containers VPC networking blocker: the current folder disables subnet creation in `ru-central1-b`, while the documented all-availability-zones subnet requirement applies to custom networks. Confirm whether Yandex currently exempts that disabled zone or wait until subnet creation is restored there. Do not deploy the container while this remains unresolved.
2. Implement the new backend authentication flow and role/org/store authorization matrix. Use the source inventory in `docs/EASY2_FIREBASE_INVENTORY.md`; do not port hardcoded super-admin credentials or the old client-to-Worker plaintext password scheme.
3. Implement Firebase-compatible read/write/query/listener adapter semantics, multi-root atomic updates, revision-based transaction retries, durable events and offline idempotency.
4. Implement domain operations/tests for sales, returns, expenses, cash collections, salary ledger/payments, stock movements/transfers and store shifts.
5. Build the Object Storage signed-upload/read flow and controlled migration of photos/files.
6. Prepare a fresh live Firebase export and R2 inventory; import with password hashing/redaction and reconcile counts, hashes and business totals.
7. After network design is cleared, run an authenticated Terraform plan, review full resource actions and exact cost breakdown with the user, and request explicit approval before apply.
8. Complete multi-user/device and offline regression testing before any web/Android cut-over.

The Terraform formatting, provider initialization and schema validation CI have passed; only the live plan and apply remain unperformed. Node.js backend scaffold and 15 unit tests are in place and passing. Continue with the user in Russian and simple Windows instructions; do not repeat already supplied cloud IDs, folder, billing status or Windows preference.

## First message in a new chat

Start by saying that you found and read `docs/CHAT_HANDOFF.md` on branch `easy-v2/yandex-cloud`, briefly restate the agreed goal (faithful clone, Yandex Cloud storage), then continue with the next concrete task. Do not ask the user to repeat the Cloud ID, Folder ID, billing status, or Windows preference unless the repository/branch context is unavailable.


## Backend scaffold status (2026-12-04)

Added under `backend/`:
- Node.js 22+ ESM package using `pg` 8.23.1.
- PostgreSQL connection pool with mandatory verified CA certificate in production (`PGSSL_CA_FILE`).
- Append-only migration runner with SHA-256 checksum drift protection.
- Initial SQL schema for `auth_users` (scrypt hashes only), refresh sessions, JSONB RTDB root documents, durable change events, idempotency receipts and import/reconciliation runs.
- RTDB path validation, Firebase-compatible monotonic push ID generator and scrypt password utilities.
- Health-only HTTP service: `/health/live`, `/health/ready`; every other route remains 404. No public business/data API exists yet.
- Unit tests for path validation, push IDs and password hash/verify.

CI: GitHub Actions run **Validate Easy 2.0 backend** completed successfully on 2026-12-04 (run 47297260493): JS syntax check and all 15 tests passed. The first run exposed one incorrect test expectation; it was corrected and the subsequent run passed.

Design contract: `docs/EASY2_BACKEND_CONTRACT.md`. Initial compatibility storage is one JSONB document per original top-level Firebase root, with root-level revision/locking; assess contention under concurrent sales/store load before production. Important domain invariants must move to server-side commands. Keep API routes disabled until auth, role/org/store path authorization, data redaction, idempotency and listener resume are implemented.

The current repo has no Firebase security-rules file. Inspect actual live RTDB rules before migration. The old login logic includes hardcoded super-admin credentials and the existing photo Worker submits an Easy password for checking; do not copy either pattern into the new backend. New imports must hash legacy account passwords and strip plaintext password fields from compatibility payloads; provision hardcoded super-admin identities through a secure reset/invitation, not credential reuse.

The private-network requirement for Serverless Containers remains a deployment blocker until Yandex confirms how to handle the temporarily disabled `ru-central1-b` zone. No infrastructure resources have been created.


### Дополнительное предостережение по API rate limits

Не использовать старую API Gateway rate-limit extension как механизм гарантированного лимита — актуальная документация помечает её как deprecated/unsupported. Application-level throttle внутри Cloud Function не предотвращает тарификацию уже принятого Gateway request. Перед public rollout проверить текущую edge-защиту/Smart Web Security; если нельзя установить реальный входящий hard cap, абсолютный потолок 500 RUB не гарантируется и запускать открытый API нельзя.
