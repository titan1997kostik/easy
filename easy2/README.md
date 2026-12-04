# Easy 2.0 — clean frontend (Yandex Cloud)

This is the separate, empty-start application. It does not load the legacy root `index.html`, Firebase RTDB, the Cloudflare Worker/R2 client, or existing user/business records.

## Implemented in this frontend

- Isolated responsive login screen, workspace shell and mobile navigation.
- Auth calls to the clean API: login, refresh, current user session and logout.
- Access and refresh tokens are kept in page memory only (not `localStorage` or service-worker cache). Expired access tokens are refreshed once and failed refresh logs the user out.
- The overview loads the clean organization/stores from YDB and lets an administrator create a store.
- The Products page loads the clean catalogue and lets an administrator add products. Prices are sent as integer kopecks.
- The Team page lists new users and lets an administrator create seller accounts assigned to a selected store. Only the initial super-administrator may create another administrator.
- The Stock page reads balances by store and lets administrators post idempotent quantity corrections; negative results are rejected server-side.
- The Sales page supports multi-product carts, per-line quantities, whole-receipt discounts and payment by cash with/without receipt, card, SBP or transfer. Two payment methods can be combined in one split payment. The backend takes product prices from YDB and commits sale, payment rows, stock deductions, cash-only entries and audit together.
- Sales history shows each line’s sold, returned and remaining quantities. An admin or seller can return selected products/quantities or all remaining items. The backend allocates receipt discounts and split-payment refunds to the kopeck, updates stock/cash and writes audit in one YDB transaction. Return cancellation is LIFO (newest active return first) so previous refund allocations remain stable.
- The Finance page shows cash-ledger balance and recent expenses; administrators can record cash/card/transfer expenses.
- The service worker caches only static frontend files. API requests and user data are never cached.
- The Products page supports private Yandex Object Storage photo upload and signed photo rendering. Purchases, suppliers, stock transfers, shifts, payroll, recurring expenses, analytics, full settings and offline/realtime sync remain future stages. The UI does not show fake/demo figures.

## API routes used

- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`
- `GET /api/v1/workspace`
- POST /api/v1/stores
- GET|POST /api/v1/products
- GET|POST /api/v1/users
- GET /api/v1/stock, POST /api/v1/stock/movements
- GET|POST /api/v1/sales
- POST /api/v1/sales/returns, POST /api/v1/sales/returns/cancel
- GET /api/v1/finance, POST /api/v1/expenses
- POST /api/v1/files/upload-policy, POST /api/v1/files/download-urls, POST /api/v1/products/photo

All API operations are protected by a feature flag and YDB-backed sessions. The UI is a local preview: `config.js` intentionally keeps the API URL blank and `apiEnabled: false`; the login button remains disabled until a real HTTPS Yandex API Gateway is deployed and ingress controls have passed review.

## Preview on Windows

From the repository:

```powershell
cd easy2
py -m http.server 8080
```

Open `http://localhost:8080`. This does not change GitHub Pages, Android, Firebase or the old app.

## Clean data only

Do not import the Firebase export and do not copy old accounts, passwords, transactions, products or inventory. The first administrator is created separately through `npm run db:bootstrap-clean-admin` in `backend/` after the new YDB database is provisioned and its clean schema has been applied. Review the dry-run first and obtain separate approval before the initial write.
