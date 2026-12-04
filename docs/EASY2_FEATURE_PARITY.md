# Easy 2.0 — functional parity matrix

# MAIN PROJECT RULE — EXACT LEGACY EASY COPY

**This migration is not a redesign. Easy 2.0 must reproduce the currently working Easy app as closely as possible, so existing users cannot notice a difference in how it looks or works.** Preserve the legacy visual design, navigation structure/order, section and tab names, labels, buttons, forms, tables, dialogs, layout, responsive behavior, role visibility, validations, calculations, business rules, reports, notifications, error/empty states and complete user workflows.

Only the underlying infrastructure/storage/synchronization is to move to Yandex Cloud. Do not invent, rename, reorder, simplify, remove, or replace legacy UI/flows with placeholders unless the user explicitly approves that specific product change. Implement one bounded parity block per request; compare it to the legacy source before coding and verify it afterward.

The existing empty-database decision is separate: this exact-copy requirement does not authorize importing old users or business records. Do not change the data-import decision without explicit approval.

**Current assessment: parity is not achieved.** The current clean frontend has a new purple design and navigation structure, while multiple legacy pages and workflows are missing or represented by placeholders. Passing API/unit tests does not establish visual or workflow equivalence.

## Required acceptance gates for every migrated block

- Legacy source, exact labels and control inventory identified first.
- Screen structure, order, spacing, colors, typography, tables, dialogs and responsive layouts compared against legacy on desktop and mobile.
- Every button/control mapped to the same user-visible action and equivalent result.
- Admin/seller access, store scope, validation, calculations, confirmations, error states and edge cases verified.
- Browser-level regression evidence added; API tests alone are insufficient.
- Differences remain explicitly marked partial/missing until resolved. Never mark full parity based only on backend availability.


Last reviewed: 2026-12-04  
Legacy source: `main/index.html` navigation definitions around lines 12465–12570 plus `stock.js` modules.  
Clean target: `easy-v2/yandex-cloud`, frontend `easy2/`, active API handler `backend/src/clean/handler.js`.

This is a working feature inventory, not a claim that Easy 2.0 is already a full clone. Status describes the current clean code at the date above.

## Legacy navigation found in the existing app

The main application builds **16 navigation pages** in main/index.html. The separate main/stock.js module dynamically injects **Склад** into both desktop and mobile navigation. The actual legacy app therefore has **17 main navigation entries**, not 16.

The exact ordered menu is:
1. Главная
2. Новая продажа
3. История продаж
4. Расходы
5. Касса магазинов
6. Аналитика
7. Задания
8. Достижения
9. Перерывы
10. Журнал действий
11. Сотрудники
12. Магазины
13. Зарплата и ставки
14. План закупки
15. Себестоимость
16. Организации
17. Склад (dynamic entry from stock.js)

The dashboard also contains six quick actions: Закупка товара, Записать продажу, Записать расход, Проверить кассу, Задания and Без себестоимости, plus sales-plan, cash, salary and calendar widgets. The stock module includes catalog/size/stock workflows, movement and size-review queues, consolidation suggestions, local cache and offline replay. The full source-based screen/control inventory is in [docs/EASY2_LEGACY_UI_INVENTORY.md](EASY2_LEGACY_UI_INVENTORY.md).

## Current clean navigation

The new `easy2/index.html` currently exposes eight items: Overview, Sales, Products, Stock, Finance, Cash, Team and Settings. This differs from the 17-entry legacy menu and is **not** a one-to-one copy. The new purple theme, login/workspace layout and some placeholder pages also differ from legacy. Settings has no legacy navigation equivalent.

## Feature mapping

| Legacy area | Current Easy 2.0 | Status | Required work for parity |
|---|---|---|---|
| Главная / dashboard | Overview with organization/store setup | Partial | Rebuild sales-plan widgets, quick actions, low-stock alerts, purchase journal and role-specific dashboard summaries |
| Новая продажа | Multi-product cart, per-line quantities, whole-sale discount, cash with/without receipt, card, SBP, transfer and two-part split payment; atomic YDB checkout | Partial | Receipt detail, payment/receipt printer and acquiring/tax report parity still need review |
| История продаж | Recent sales list with sold/returned/remaining quantity per item; partial and full returns; proportional split-payment reversal; reverse-order return cancellation; stock and cash ledger changes in one YDB transaction | Partial | Search/filter by date, store, employee and payment; detailed receipt view; export |
| Расходы | Create one-off expense and finance summary | Partial | Full expense ledger/history, categories and filters, edit/reversal policy, recurring expenses |
| Касса магазинов | Cash ledger + transactional shift backend/API and frontend: idempotent open/close, one active shift per org/store, counted-vs-expected cash snapshots, variance, owner/admin override audit, scoped current shift, history and cash movement reports. New "Касса" page is available to sellers and admins; seller history is server-filtered to shifts opened by that seller. | Partial (shift open/close/history/report UI exists; no collections, manual adjustments or offline/reopen parity) | Cash collections/deposits/withdrawals and manual adjustments; legacy same-day reopen permission; offline-open queue; legacy close preconditions and payroll accrual rules; live YDB/browser acceptance |
| Аналитика | No full analytics page | Not implemented | Sales dashboard, period/store comparisons, plans vs actuals, best/worst products, employee and store metrics |
| Задания | Not present in clean UI/API | Not implemented | Organization-shared and admin-personal tasks, assignment, status, due dates, notices |
| Достижения | Not present in clean UI/API | Not implemented | Achievement catalog, rules, progress, rewards, notices and history |
| Перерывы | Not present in clean UI/API | Not implemented | Start/end break, active-break state, history, role restrictions and audit |
| Журнал действий | Backend writes some audit events; no user-facing audit page | Partial backend only | Scoped audit feed with actor, action, target, filters and permission checks |
| Сотрудники | List/create user; seller assigned to store; super-admin-gated admin creation | Partial | Edit/disable/reactivate, role changes, store reassignment, employee profile, audit and deletion history |
| Магазины | Workspace lists stores; admin can create a store | Partial | Edit/disable/close store, store metadata, stock/cash views and store-level permissions |
| Зарплата и ставки | Schema has payroll table; no payroll workflow | Not implemented | Rates, accruals, salary ledger, payments, adjustments, periods, reconciliation |
| План закупки | Product/stock primitives only; no clean purchase workflow | Not implemented | Suppliers, purchase orders, store allocation, purchase budget/journal, receive stock, supplier balance and pending queue |
| Себестоимость | Sale item stores product name and unit price snapshots; no cost page | Partial data only | Purchase-cost attribution per sale, gross profit calculations, incomplete-cost queue and admin controls |
| Склад | Separate clean stock adjustment UI (different structure from legacy stock.js) | Partial / not equivalent | Full catalog, sizes, photos, store locations, per-size operations, transfers, merge, size approvals, warehouse helper, queues, offline cache/replay and movement history |
| Организации | Clean app schema has organizations; clean workspace scopes data to principal | Partial | Organization create/edit, member invitations/assignment, org switcher and super-admin management |
| Настройки | Navigation placeholder only | Not implemented | Organization profile, currency, roles, stores, receipt preferences and system settings |

## Cross-cutting requirements

| Capability | Current state | Required parity |
|---|---|---|
| Authentication | Clean YDB users/sessions, login/refresh/logout | Password reset/change, admin-managed account lifecycle and verified multi-device session behavior |
| Authorization | Backend derives principal, org and store scope; sellers restricted to assigned store | Complete root/action permission matrix compared with real legacy roles |
| Product photos | Private Yandex Object Storage upload/download/link flow in backend and UI | Complete product editing/gallery/deletion and attachment workflows |
| Offline operation | Static frontend shell only; API data is not cached | Durable write outbox, optimistic UI, ordered replay, idempotent ACK, conflict resolution and offline stock/sale/purchase paths |
| Realtime updates | No completed clean event delivery/listener layer | Multi-device updates, reconnect cursors, notifications and employee presence where needed |
| Import/export | New app is intentionally empty-start | Backup/export/restore for the new app; do not import old users or business records unless separately requested |
| Android | Existing WebView still points to legacy app | Update only after web parity and Android/WebView acceptance tests |
| Observability | CI and local test coverage | Live YDB integration tests, request/RU metrics, cloud logs, alerts and load tests |

## Important backend distinction

The clean YDB schema contains tables for returns, payroll, recurring expenses, shifts, suppliers, purchase orders, tasks and change events. A table existing in the schema does **not** mean a complete feature exists. Status in the matrix distinguishes backend from UI: shifts now have a transactional backend service, routes, fake-YDB tests and a frontend open/close/history/report screen. Cash collections, manual adjustments, legacy reopen/offline/payroll rules and live acceptance remain pending. Other schema-only features still need server-side commands, authorization tests, frontend flows and reconciliation tests.

## Recommended implementation order

0. **Completed first-pass source inventory:** `docs/EASY2_LEGACY_UI_INVENTORY.md` records the 17-section legacy menu, appearance, responsive behavior, top-level workflows and initial differences. Fine-grained dynamic controls/error states remain to be verified within their respective page blocks.
1. **Next: restore the shared legacy shell/navigation** (login, pink theme, Easy App Sync header/statuses, desktop sidebar, fixed mobile bottom nav, original menu order/groups and legacy role visibility) while keeping clean Yandex API integration. Do this before adding cash collection or other new features.
2. Finish POS parity: multi-line checkout, discount, split payment and partial/full line returns are implemented; add detailed receipt view and confirm receipt/acquiring/tax reporting rules.
2. Finish inventory/purchasing: purchases, suppliers, receive-to-store, transfers, stock thresholds, queue and offline replay.
3. Finish shift/cash: backend and frontend open/close/current shift/history/report are implemented; add collections/deposits/withdrawals, manual adjustments, offline/reopen parity and live YDB/browser reconciliation.
4. Finish employee operations: edit/disable, breaks, payroll and salary rates/payments.
5. Finish reporting and work management: analytics, plans, tasks, achievements, cost attribution and audit screens.
6. Finish organization/settings, exports, Android, realtime and offline acceptance.
7. For each feature, compare legacy screens and calculations, write API tests and UI checks, and update this document plus `docs/CHAT_LOG.md`.

## Release rule

Do not claim feature parity until each legacy page and its important actions, role restrictions, calculations, empty/error states, mobile behavior, offline expectations and data persistence have been checked against Easy 2.0. Keep legacy `main` and production unchanged during this work.
