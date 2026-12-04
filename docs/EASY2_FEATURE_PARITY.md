# Easy 2.0 — functional parity matrix

# MAIN PROJECT RULE — EXACT LEGACY EASY COPY

**This migration is not a redesign. Easy 2.0 must reproduce the currently working Easy app as closely as possible, so existing users cannot notice a difference in how it looks or works.** Preserve the legacy visual design, navigation structure/order, section and tab names, labels, buttons, forms, tables, dialogs, layout, responsive behavior, role visibility, validations, calculations, business rules, reports, notifications, error/empty states and complete user workflows.

Only the underlying infrastructure/storage/synchronization is to move to Yandex Cloud. Do not invent, rename, reorder, simplify, remove, or replace legacy UI/flows with placeholders unless the user explicitly approves that specific product change. Implement one bounded parity block per request; compare it to the legacy source before coding and verify it afterward.

The existing empty-database decision is separate: this exact-copy requirement does not authorize importing old users or business records. Do not change the data-import decision without explicit approval.

**Current assessment: parity is not achieved.** The shared shell/nav has a first implementation pass (17 legacy labels/order, pink theme, legacy-style login, desktop sidebar and mobile bottom nav), but it has not passed browser pixel-diff acceptance. Organization switch/add/delete, full legacy permissions, dynamic achievement medals and most page bodies/workflows remain partial or absent. Passing API/unit tests does not establish visual or workflow equivalence.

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

The shared shell now defines the same **17 legacy entries, original names and order** in `easy2/app.js`, and renders them into desktop and mobile navigation from one model. It uses a pink legacy palette, centered Easy App Sync login, a legacy-style header, desktop sidebar and fixed bottom mobile navigation. This is a first structural pass, not full visual acceptance: no browser screenshot/pixel-diff has yet been recorded. Several pages remain placeholders or partial; org switch actions, medal data and the complete legacy permission matrix are not yet implemented.

## Feature mapping

| Legacy area | Current Easy 2.0 | Status | Required work for parity |
|---|---|---|---|
| Главная / dashboard | First pass: six quick actions/order, role-gated purchase/cost shortcuts, store filter, shift/report toolbar, expense form, seller plan/salary status cards and operations calendar; finance/sales/shifts read from clean API | Partial / not equivalent | Admin plan manager; real seller plan/reward calculations; purchase journal card/suppliers/budget/offline sync; salary formulas/ledger/payouts; task/cost badges; shift/report modal, reopen and offline behavior; exact calendar tables/columns; browser visual and role acceptance |
| Новая продажа | Legacy menu entry exists; current clean multi-line cart/discount/split-payment logic remains, but it is not a separate legacy screen yet | Partial / not equivalent | Split new-sale form from history, restore stock catalog chooser, size/regular-sale paths, promotion toggle, date override, exact payment labels and full legacy validations/actions |
| История продаж | Legacy menu entry exists; current clean render flow still shares the same sales view as new sale; partial returns are available | Partial / not equivalent | Dedicated receipt history layout, legacy store/date/name filters, receipt details, exact return/cancel controls, export/print/acquiring/tax behavior |
| Расходы | Finance UI remains partial; dashboard «Расход из кассы» uses clean API; seller can read only assigned-store summary and record cash expense during own open shift | Partial / not equivalent | Rebuild exact expense history/filter UI, recurring-expense manager, offline save/replay, legacy category/payment semantics and full browser acceptance |
| Касса магазинов | Legacy menu label restored; existing clean shift open/close/history/report screen is available | Partial (cash collections/manual adjustments, legacy reopen, offline open queue, close preconditions and payroll accrual absent) | Restore original store cash table and dashboard controls, cash collection/deposit/withdrawal, legacy same-day reopen permission, offline queue and task/payroll rules; browser/live-YDB acceptance |
| Аналитика | Legacy nav item exists; no full analytics page | Not implemented | Sales dashboard, period/store comparisons, plans vs actuals, best/worst products, employee and store metrics |
| Задания | Legacy nav item exists; no task page/API | Not implemented | Organization-shared and admin-personal tasks, assignment, status, due dates, notices |
| Достижения | Legacy nav item exists; header medals slot exists; no clean achievement data/page | Not implemented | Achievement catalog, rules, progress, rewards, notices, history and header medal data |
| Перерывы | Legacy nav item exists; no clean break page/API | Not implemented | Start/end break, active-break state, history, role restrictions and audit |
| Журнал действий | Legacy nav item exists; backend writes some audit events; no user-facing page | Partial backend only | Scoped audit feed with actor, action, target, filters and permission checks |
| Сотрудники | Legacy nav item exists; list/create user; seller assigned to store; super-admin-gated admin creation | Partial | Restore full legacy user admin table, edit/disable/reactivate, role changes, store reassignment, employee profile, audit and deletion history |
| Магазины | Workspace lists stores; admin can create a store | Partial | Edit/disable/close store, store metadata, stock/cash views and store-level permissions |
| Зарплата и ставки | Schema has payroll table; no payroll workflow | Not implemented | Rates, accruals, salary ledger, payments, adjustments, periods, reconciliation |
| План закупки | Product/stock primitives only; no clean purchase workflow | Not implemented | Suppliers, purchase orders, store allocation, purchase budget/journal, receive stock, supplier balance and pending queue |
| Себестоимость | Sale item stores product name and unit price snapshots; no cost page | Partial data only | Purchase-cost attribution per sale, gross profit calculations, incomplete-cost queue and admin controls |
| Склад | Separate clean stock adjustment UI (different structure from legacy stock.js) | Partial / not equivalent | Full catalog, sizes, photos, store locations, per-size operations, transfers, merge, size approvals, warehouse helper, queues, offline cache/replay and movement history |
| Организации | Clean app schema has organizations; clean workspace scopes data to principal | Partial | Organization create/edit, member invitations/assignment, org switcher and super-admin management |
| Настройки | No equivalent in the legacy 17-item menu; not present in the restored navigation | Not part of approved legacy-copy scope | Do not introduce a separate Settings menu/page unless the user explicitly approves a product change |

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

0. **Completed first passes:** source inventory in `docs/EASY2_LEGACY_UI_INVENTORY.md` and shared shell/nav structure (17 legacy labels/order, pink palette, Easy App Sync login/header, desktop sidebar, fixed mobile nav). Browser visual comparison, fine-grained permissions and dynamic controls remain open.
1. **Finish «Главная / Обзор магазина» parity before starting another page** — admin sales-plan manager, seller plan/reward calculations, purchase journal card (suppliers/budget/store allocation/offline behavior), salary formulas/ledger/payouts, task/cost badges and permissions, exact shift/report/reopen transitions, calendar table columns, and browser desktop/mobile plus admin/seller acceptance.
2. **Then «Новая продажа» / POS** — restore the legacy sale-entry form, stock catalogue/modal and size selection, regular-sale flow, multi-line cart, promotions, admin date, payment methods/split payment, validations and stock/cash effects. Keep history separate.
3. **Then «История продаж»** — dedicated receipt history layout, legacy filters, details, exact return/cancel controls, export/print/acquiring/tax behavior.
4. **Stock and purchasing:** legacy catalogue/cards/sizes/photos, transfers, merge, approvals, helper, queues/offline replay, suppliers/purchase orders and stock control.
5. **People and organization:** employee administration/performance, breaks, salary/rates/payments, stores, organizations and exact role/permission matrix.
6. **Reporting and work management:** analytics, plans, tasks, achievements, audit and cost attribution.
7. **Cross-device acceptance:** offline/reconnect, realtime, exports, Android/WebView, browser visual regression and live YDB integration. Update this document, handoff and journal after every block.

## Release rule

Do not claim feature parity until each legacy page and its important actions, role restrictions, calculations, empty/error states, mobile behavior, offline expectations and data persistence have been checked against Easy 2.0. Keep legacy `main` and production unchanged during this work.

## Shared shell + dashboard first-pass verification

- Shared shell code first-pass CI: [47329900151](https://github.com/titan1997kostik/easy/actions/runs/47329900151) — syntax checks passed; 128 tests passed, 0 failed.
- Dashboard code HEAD: [1917cc8](https://github.com/titan1997kostik/easy/commit/1917cc87e1f132877def8f7a7582636f5dc165c0).
- Exact-head GitHub Actions: [47333386048](https://github.com/titan1997kostik/easy/actions/runs/47333386048) — success; frontend/backend syntax checks passed; 134 tests passed, 0 failed.
- Regression tests cover dashboard action labels/targets, store-scoped sales/finance/shifts loading, role-gated purchase shortcut, product selection focus, honest missing salary/plan state and no misplaced dashboard break action. Finance tests cover seller assigned-store scope and cash expenses during own open shift.
- Browser screenshots/pixel diff and real admin/seller click-through were not run. Dashboard and shell remain source/test-verified first passes only, not accepted visual parity.
- API remains disabled (blank URL, apiEnabled=false); no deploy/cutover or live resource change.

