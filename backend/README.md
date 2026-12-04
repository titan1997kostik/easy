# Easy 2.0 backend foundation

This directory is the first Node.js/PostgreSQL scaffold for the Yandex Cloud migration. It is intentionally **not a production API yet**.

## Current contents

- A PostgreSQL migration runner with checksum protection.
- An initial schema for password-hash-based accounts, revocable refresh sessions, Firebase-compatible JSONB root documents, durable change events, idempotency receipts, and import/reconciliation runs.
- Firebase RTDB path validation and a Firebase-compatible 20-character push-ID generator.
- Scrypt password hashing helpers.
- A minimal HTTP service exposing only liveness/readiness checks. All other paths return 404.

No business-data endpoint is exposed. Authentication, role/path authorization, migration/import and the RTDB adapter must be implemented and tested before the service is connected to the frontend or deployed publicly.

## Requirements

- Node.js 22 or newer.
- PostgreSQL 15+ for local integration tests; the selected Yandex Cloud wizard supports PostgreSQL 17.
- npm.
- A database connection string in `DATABASE_URL`.

Install and test locally:

```powershell
npm install
npm test
npm run check
```

Apply schema migrations only to a dedicated development database:

```powershell
$env:DATABASE_URL = "postgresql://..."
$env:PGSSL_CA_FILE = "C:\path\to\YandexInternalRootCA.crt"
npm run migrate
```

In production, `PGSSL_CA_FILE` is mandatory and certificate verification remains enabled. Do not set `NODE_TLS_REJECT_UNAUTHORIZED=0` or disable TLS verification.

## Important data/authentication rules

1. Never store raw passwords in the new schema, migration artifacts, logs or API responses. Imported legacy user passwords must be converted to scrypt hashes during a controlled import, and the `password` field must be removed from the compatibility payload.
2. The old source contains hardcoded super-admin login checks. Do not copy those credentials. Super-admin access must be provisioned through a controlled password reset/invitation flow after account ownership is confirmed.
3. Every API route must enforce the server-side role, organization and store scope. UI-only checks are not authorization.
4. User-facing records must be redacted before being returned; do not serialize `auth_users.password_hash` or session hashes.
5. A request retry must reuse its idempotency key. The server stores its request hash and committed result in the same transaction as the business change.
6. Offline operations are acknowledged on the client only after the server commit; replay must not double-apply a sale, payment, stock movement or return.
7. Never run a production data import from the old committed JSON export. Obtain a fresh live Firebase export and reconcile all counts/totals before switching clients.

## Source inventory

See [`docs/EASY2_FIREBASE_INVENTORY.md`](../docs/EASY2_FIREBASE_INVENTORY.md) for the current root/path catalogue and observed Firebase method counts, generated from `index.html`, `stock.js` and `backup-tools.js`.

## Firebase compatibility design

The initial persistence model stores one JSONB document per original top-level Firebase RTDB root. This preserves original child keys and unknown fields while the adapter is implemented. Each root has a monotonically increasing revision. Root-level row locking provides an initially simple, correct transaction boundary; contention must be measured under multi-store load before production. If it is too high, shard hot roots without changing client-visible semantics.

The adapter must preserve:
- `ref`, `set`, `update`, `remove`, `push`, `transaction`;
- atomic multi-location updates (one PostgreSQL transaction, sorted root lock order);
- `once`/snapshot semantics and query operations in the subset used by the app;
- `value`, `child_added` and `child_changed` listeners through durable event IDs/SSE or an equivalent mechanism;
- existing IndexedDB/localStorage outbox behavior and idempotent replay.

A Firebase transaction callback is client code; the adapter must implement compare-and-swap with the root revision and retry policy, and move operations with important financial/stock invariants to explicit server-side domain commands rather than trusting client-supplied results.

## Do not deploy yet

The current Yandex Cloud VPC plan has a known networking blocker: the console currently disables subnet creation in `ru-central1-b`, while Yandex Cloud documentation says Serverless Containers custom-network integration requires subnets in all availability zones. Resolve that with Yandex Cloud before deploying the backend to a user VPC.

Managed PostgreSQL is paid; the console's observed default 2-host Standard estimate was 11,882.88 ₽/month including VAT. Review the live cost breakdown and Terraform plan with the user before any resource creation.

The production Easy app and `main` branch must remain unchanged until the new version passes visual, business, multi-device and offline acceptance tests.


## Authoritative deployment target — updated 2026-12-04

The PostgreSQL scaffold described earlier in this README is now a **provisional prototype only**, not the production architecture. The user has set a strict recurring budget target of no more than 500 RUB/month. The previous Managed PostgreSQL proposal (11,882.88 RUB/month for the smallest standard two-host cluster) was rejected and removed from active Terraform.

Production target is Yandex Cloud Functions (Node.js 22) + API Gateway + YDB Serverless + the existing Cloudflare R2 Worker/bucket for product photos. The current PostgreSQL pool, SQL migration runner and SQL schema must be replaced with YDB Node.js SDK/YQL before deployment. Generic Firebase path, push-ID and scrypt helpers may be reused after review. The current HTTP server is health-only and is not a production API.

See docs/EASY2_BUDGET_PLAN.md, docs/EASY2_BACKEND_CONTRACT.md and infra/yandex-cloud/README.md for the authoritative architecture, free-tier limits, budget controls and deployment gates. Free tier is shared at billing-account level and is not a hard spending cap. Do not promise an actual bill <=500 RUB until load tests and headroom checks are complete.


## Photo storage cost decision — 2026-12-04

Keep the existing Cloudflare R2 bucket/Worker integration for product photos; do not provision a duplicate Yandex Object Storage bucket. The repository contains a binding to the bucket named easy-stock-product-photos, but actual deployment and the current Cloudflare account plan have not been verified. R2 Standard currently includes 10 GB-month, 1 million Class A, 10 million Class B and free egress. Workers Free currently includes 100,000 requests/day and 10 ms CPU/invocation; the Workers Paid plan has a $5/month minimum and may exceed the whole-app 500 RUB budget.

The current photo Worker checks Easy username/password against Firebase. Before the Firebase cut-over, replace this with a short-lived signed upload token issued by the YDB backend. The Worker must validate signature, expiry, organization/store scope, key prefix, MIME type and size; never send raw Easy passwords to the Worker.
