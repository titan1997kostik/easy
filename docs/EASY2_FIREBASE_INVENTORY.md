# Easy 2.0 — Firebase RTDB root inventory

This inventory was compiled from the current `easy-v2/yandex-cloud` source branch on 2026-12-04. It describes path names and code usage, not a fresh production data export. The existing committed JSON export must not be treated as current production data.

## Root catalogue

| RTDB root/path | Area | Migration notes |
|---|---|---|
| `users_data` | User profiles and legacy login records | Extract auth identity into `auth_users`; hash legacy passwords; remove plaintext `password` fields from the JSONB compatibility payload. |
| `admins` | Administrator metadata | Preserve non-secret fields; enforce role scope from `auth_users`. |
| `orgs_data` | Organizations | Preserve organization keys; use as source for org membership mapping. |
| `stores_data` | Stores | Preserve store keys and metadata. |
| `store_orgs_data` | Store-to-organization mapping | Validate on server for every store-scoped write. |
| `products_catalog_data` | Main product catalogue | Preserve identifiers and unknown fields; relate to stock product records only after mapping. |
| `stock_products_data` | Stock product catalogue | Preserve product IDs and org scope. |
| `stock_balances_data` | Per-store product balances | High-concurrency operational root; add normalized balance rows and SQL locking after compatibility. |
| `stock_movements_data` | Stock movements | Immutable event/ledger candidate; protect against duplicate moves with idempotency. |
| `store_directions_data` | Store/stock direction metadata | Preserve route/direction keys. |
| `stock_move_queue_data` | Offline stock-move queue | Preserve queue ordering and operation IDs; replay idempotently after reconnect. |
| `stock_sale_locks` | Sale/stock operation locks | Replace with transactional lock/idempotency records, not client-controlled permanent locks. |
| `sales_data` | Sales | High-concurrency financial root; preserve all IDs and links to returns/stock/cash. |
| `sales` | Legacy sales root/alias | Determine current live usage and data relationship before import; do not merge blindly with `sales_data`. |
| `sale_purchase_costs_data` | Purchase-cost details attached to sales | Keep access restricted to authorized admin/super-admin roles. |
| `expenses_data` | Expenses | Preserve amounts, dates, store/org and deletion references. |
| `recurring_expenses_data` | Recurring expenses | Preserve schedule/configuration and generated-expense references. |
| `deleted_expenses_data` | Deleted-expense ledger | Tombstones are authoritative; do not discard during import or replay. |
| `salary_expenses_data` | Salary expense entries | Preserve origin, period and duplicate-prevention keys. |
| `salary_ledger_data` | Salary ledger/accruals | Financial invariant; move posting and reversal to server-side commands. |
| `salary_payments_data` | Salary payments | Financial invariant; use atomic ledger/payment updates and idempotency. |
| `salary_operation_locks` | Salary operation locks | Replace with SQL transaction/unique operation keys. |
| `breaks_data` | Employee breaks | Preserve employee/store/time details. |
| `store_shifts_data` | Active/closed shifts | Concurrency-sensitive; enforce one active shift per store and atomic open/close. |
| `store_shifts_history` | Shift history | Preserve historical records and original keys. |
| `store_reset_data` | Store reset/deletion marker and permissions | Preserve all tombstones/reopen permissions; reconcile with store shifts and sales. |
| `cash_collections_data` | Cash collections | Financial invariant; atomic settlement/reconciliation. |
| `cash_adjustments_data` | Cash adjustments | Financial invariant; audit every adjustment and require scoped authorization. |
| `return_events_data` | Returns/refunds | Preserve links to original sale, stock and payment. |
| `return_operation_locks` | Return-operation locks | Replace with transactional unique operation/idempotency guard. |
| `deleted_sales_data` | Deleted-sale ledger | Tombstones are authoritative for stale/offline clients. |
| `deleted_stores_data` | Deleted-store ledger | Tombstones are authoritative for stale/offline clients. |
| `deleted_user_ids_data` | Deleted-user ledger | Enforce on login and every request; do not infer deletion from stale user lists. |
| `deleted_super_admins_data` | Deleted super-admin ledger | Keep server-side and protect from ordinary admins. |
| `audit_log_data` | Audit events | Preserve event ordering, actor and timestamp; do not expose unrestricted to sellers. |
| `tasks_data` | Shared tasks | Preserve original task IDs, ownership and completion state. |
| `admin_personal_tasks_data` | Admin tasks scoped by organization | Current code path includes `shared_org_<org>`; server must verify admin/org scope. |
| `sales_plans_data` | Sales plans/targets | Preserve period/store/org mapping and associated calculations. |
| `store_plans` | Store-level plans | Verify relation to `sales_plans_data` before normalizing. |
| `purchase_journal_data` | Purchase journal | Current code has nested org/scope paths and a `_budget_by_date` child; preserve nested shape. |
| `purchase_queue_data` | Purchase queue/outbox mirror | Current code scopes by organization and keeps pending operations locally; replay idempotently. |
| `purchase_suppliers_data` | Purchase suppliers | Preserve supplier scope and product associations. |
| `store_category_stock_thresholds` | Per-store/category stock thresholds | Preserve composite keys and update timestamps; avoid lost writes. |
| `community_messages_data` | Organization-scoped chat/messages | Preserve message IDs/order; enforce membership and org scope. |
| `community_game_data` | Organization-scoped community/game state | Preserve user/org subtrees; validate membership and user scope. |
| `revenue` | Legacy revenue/aggregate root | Verify whether this is derived or source-of-truth before importing; reconcile against sales and cash totals. |
| `system_settings` | Global/system settings | Allowlist admin-only settings and never return secrets to ordinary clients. |

Firebase's special `.info/connected` reference is a connectivity signal, not an application data root. It should be supplied by the new adapter's connection state/events rather than persisted in PostgreSQL.

## Operations and query behavior observed

The current application source contains approximately:

| Operation | `index.html` | `stock.js` | `backup-tools.js` |
|---|---:|---:|---:|
| `ref()` | 104 | 36 | 6 |
| `set()` | 22 | 4 | 1 |
| `update()` | 12 | 8 | 1 |
| `remove()` | 40 | 11 | 3 |
| `push()` | 119 | 40 | 8 |
| `transaction()` | 27 | 18 | 0 |
| `once()` | 18 | 9 | 4 |
| `on()` | 42 | 8 | 0 |
| `off()` | 19 | 13 | 0 |

Additional query methods observed: `orderByChild`, `startAt`, and `limitToLast`. Current `orderByChild` fields include `syncUpdatedAt`, `createdAt`, and `lastModified`; `limitToLast` is currently used with 500 and 100.

Realtime event types include `value`, `child_added`, and `child_changed`. MQTT `connect/message/error/close/offline` events are a separate refresh/presence channel and must not be mistaken for Firebase RTDB events.

## Important path patterns

Some Firebase references are nested/dynamic rather than direct root references:

- `users_data/<userId>`, `users_data/super_<username>`
- `stores_data/<storeId>`, `store_orgs_data/<storeId>`
- `admin_personal_tasks_data/shared_org_<orgId>`
- `purchase_queue_data/<orgId>`
- `purchase_journal_data/<scope>` and `purchase_journal_data/<scope>/_budget_by_date`
- `purchase_suppliers_data/<scope>`
- `community_messages_data/<orgId>/<chatId>`
- `community_game_data/<orgId>/<userId>`
- `stock_balances_data/<storeId>/<productId>`
- `stock_move_queue_data/<orgId>`
- lock paths such as `return_operation_locks/<saleId>` and `salary_operation_locks/<userId>`

The adapter must preserve the path/key hierarchy, not flatten all records into one guessed schema.

## Migration order and reconciliation

1. Capture a fresh live Firebase export and its SHA-256 fingerprint at a controlled cut-off.
2. Record top-level root names, key counts, null/empty roots and maximum nesting.
3. Import full JSONB root payloads preserving original keys and values. For `users_data`, move password material to `auth_users.password_hash` and redact it from the compatibility payload.
4. Preserve deletion/reset ledgers and lock semantics; do not replay stale offline operations against tombstoned entities.
5. Reconcile sales/returns, expenses, cash, salary, stock balances/movements, purchase journals, shift state and recurring expenses.
6. Validate with multiple users/stores and offline devices before any client switch.

This inventory does not reveal or include any employee credentials or personal record values.
