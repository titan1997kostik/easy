# EASY API contract — first migration draft

This is the target contract for replacing Firebase Realtime Database calls. It is not yet the production API implementation. Route names and payload examples are versioned under /v1; changes should be additive where possible.

## Shared conventions

- All routes except /health/*, /v1/auth/login and /v1/auth/activate require Authorization: Bearer <short-lived-access-token>.
- Refresh token is never accepted in JSON or localStorage; it lives in an HttpOnly; Secure; SameSite=Lax cookie.
- API requests/responses use UTF-8 JSON. Error envelope: { error, message }.
- List routes use limit (default 50, maximum 200) and opaque cursor pagination. No unbounded full-table download.
- Mutating routes require Idempotency-Key (UUID) and X-Device-Id (stable random device UUID). Duplicate idempotency keys return the original response.
- organizationId, storeId, actorUserId, role and permissions are derived or validated by the server. Never trust client-provided identity fields.
- API timestamps are ISO-8601 UTC; legacy millisecond timestamps are converted only in the import adapter.
- Money values are decimal strings in API JSON to avoid JavaScript floating-point rounding; PostgreSQL uses NUMERIC.
- Identifiers preserve existing Firebase IDs during migration wherever possible.

## Authentication and employee lifecycle

| Method | Route | Purpose |
|---|---|---|
| POST | /v1/auth/login | Login, access token and HttpOnly refresh cookie |
| POST | /v1/auth/activate | Set first password using one-time invite |
| POST | /v1/auth/refresh | Rotate access and refresh tokens |
| POST | /v1/auth/logout | Revoke current session |
| GET | /v1/auth/me | Current user profile and effective role |
| POST | /v1/auth/change-password | Change password and revoke other sessions |
| GET | /v1/users | Organization-scoped user list (admin) |
| POST | /v1/users | Create inactive/reset-required user without password |
| PATCH | /v1/users/:id | Update name, role, store assignment or active flag |
| POST | /v1/admin/users/:id/invite | Issue one-time invite (current implementation path uses userId) |
| DELETE | /v1/users/:id/sessions | Revoke all sessions for a user (admin/superadmin) |

New employee accounts start with password_reset_required=true and no password hash. The admin creates the record, then issues a single-use invite. Ordinary admins may create sellers only within their own organization; only a superadmin may create admin-role users or select another organization. Existing Firebase plaintext passwords are never imported.

## Organizations, stores and catalogue

| Method | Route | Purpose |
|---|---|---|
| GET | /v1/organizations | Visible organizations (superadmin) |
| POST | /v1/organizations | Create organization (superadmin) |
| PATCH | /v1/organizations/:id | Update organization (superadmin) |
| GET | /v1/stores | Visible stores within caller scope |
| POST | /v1/stores | Create store (admin/superadmin) |
| PATCH | /v1/stores/:id | Update store, direction and settings |
| POST | /v1/stores/:id/reset | Transactional store reset with tombstones |
| DELETE | /v1/stores/:id | Soft-delete store, preserve audit/deletion markers |
| GET | /v1/catalog/products | Shared catalogue, optionally filtered by search |
| POST | /v1/catalog/products | Create catalogue product |
| PATCH | /v1/catalog/products/:id | Update catalogue product |

Organization and store scoping is enforced on every query. Superadmin can cross organization boundaries; a normal admin is restricted to their organization; a seller is restricted to their assigned store and permitted actions.

## Inventory and stock

| Method | Route | Purpose |
|---|---|---|
| GET | /v1/stock/products | Paginated product cards |
| POST | /v1/stock/products | Create stock product |
| PATCH | /v1/stock/products/:id | Edit card and metadata |
| POST | /v1/stock/products/:id/photo-upload | Return a short-lived Yandex Object Storage presigned URL |
| GET | /v1/stock/balances | Balances for caller-visible stores |
| POST | /v1/stock/movements | Receipt, deduction, adjustment, transfer |
| GET | /v1/stock/movements | Movement history |
| GET | /v1/stock/transfers | Store direction/transfer list |
| POST | /v1/stock/transfers | Create/confirm a transfer |
| GET/POST/PATCH | /v1/stock/move-queue | Pending store transfer suggestions (not applied movements) |
| GET/PUT | /v1/stock/category-thresholds | Category replenishment thresholds |

A stock movement and its balance updates commit in one PostgreSQL transaction. A transfer atomically decrements source and increments destination; repeated client retries must not double-apply it.

## Sales, returns, cash and expenses

| Method | Route | Purpose |
|---|---|---|
| GET | /v1/sales | Sales history by date/store/seller |
| POST | /v1/sales | Create sale with items and payment breakdown |
| GET | /v1/sales/:id | Sale detail |
| POST | /v1/sales/:id/returns | Create return event and update derived totals |
| GET | /v1/returns | Return history |
| GET/POST/PATCH | /v1/expenses | Expenses |
| GET/POST/PATCH | /v1/recurring-expenses | Recurring expenses |
| GET/POST | /v1/cash-adjustments | Cash in/out corrections |
| GET/POST | /v1/cash-collections | Cash collections |
| GET | /v1/sales-plans | Plan and target data |
| POST/PATCH | /v1/sales-plans | Update plans |

Sale, return, related cash ledger, cost and stock effects must be transactional. The exact inventory-deduction policy and payment semantics must be inferred from current code before implementation, not assumed from endpoint names.

## Community and purchasing helpers

| Method | Route | Purpose |
|---|---|---|
| GET/POST | /v1/purchase/suppliers | Organization-scoped supplier directory |
| GET | /v1/community/messages | Last 100 messages for the current organization |
| POST | /v1/community/messages | Add a message; sender identity comes from the session |
| GET | /v1/community/game-state | Read achievements/state for caller-visible users |
| POST | /v1/community/game-events | Record a validated achievement event |

These features correspond to optional Firebase roots. They are retained when present in a fresh export, but empty/missing optional roots do not block a staging dry-run.

## Shifts, breaks, salaries and tasks

| Method | Route | Purpose |
|---|---|---|
| GET | /v1/shifts/current | Current shift for user's store |
| POST | /v1/shifts/open | Open shift |
| POST | /v1/shifts/:id/close | Close shift |
| POST | /v1/shifts/:id/reopen | Reopen with explicit permission |
| POST | /v1/breaks/start | Start break |
| POST | /v1/breaks/:id/end | End break |
| GET | /v1/salary/ledger | Salary accrual history |
| POST | /v1/salary/accruals | Post salary accrual |
| POST | /v1/salary/payments | Register salary payment |
| GET/POST/PATCH | /v1/tasks | Tasks |
| GET | /v1/audit | Audit log, admin-scoped |

Shift changes and salary ledger records must be written atomically. A store reset is rejected while the store has an open shift, matching the current application rule.

## Synchronization protocol (replaces Firebase listeners and public MQTT refresh hints)

### Push mutations

POST /v1/sync/mutations

Example body:

    {
      "deviceId": "device-uuid",
      "mutations": [
        {
          "mutationId": "operation-uuid",
          "entity": "sales",
          "operation": "create",
          "payload": {}
        }
      ]
    }

The server validates each operation, applies it transactionally, stores its idempotency record and returns per-operation acknowledgement. The request's user identity comes from the access token, never the body.

### Pull changes

GET /v1/sync/changes?after=<cursor>&limit=200

Example response:

    {
      "nextCursor": "15432",
      "hasMore": false,
      "changes": [
        {
          "cursor": "15431",
          "entity": "stock_balances",
          "entityId": "store-a:product-b",
          "operation": "upsert",
          "payload": {}
        }
      ]
    }

The cursor is scoped to the caller's organizations/stores. Deleted records appear as tombstones. Clients persist the last applied cursor in IndexedDB in the same transaction as updating the local cache, then acknowledge outbox items only after the server confirms them.

### Conflicts

- Sales, returns, inventory movements, cash and salary are append-only events; do not use last-write-wins.
- Product cards, catalogue labels, user profile fields and settings have a version/updated_at and explicit conflict response (409 CONFLICT).
- Reusing an idempotency key with a different request hash returns 409 IDEMPOTENCY_KEY_REUSED.
- Idempotency records must be retained for at least the supported offline retry horizon.

## Current implementation status

Implemented in the migration branch:
- /v1/auth/login
- /v1/auth/activate
- /v1/auth/refresh
- /v1/auth/logout
- /v1/auth/me
- /v1/auth/change-password
- /v1/admin/users/:userId/invite
- liveness/readiness health checks
- initial PostgreSQL schema, migration runner and safe Firebase staging import

All business-data routes and the sync protocol above are contract/planned work, not yet implemented. The frontend still runs against Firebase until modules are migrated and acceptance tests are complete.