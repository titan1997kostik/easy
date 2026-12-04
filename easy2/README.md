# Easy 2.0 — clean frontend (Yandex Cloud)

This is the separate, empty-start application. It does not load the legacy root `index.html`, Firebase RTDB, the Cloudflare Worker/R2 client, or existing user/business records.

## Implemented in this frontend

- Isolated responsive login screen, workspace shell and mobile navigation.
- Auth calls to the clean API: login, refresh, current user session and logout.
- Access and refresh tokens are kept in page memory only (not `localStorage` or service-worker cache). Expired access tokens are refreshed once and failed refresh logs the user out.
- The overview loads the clean organization/stores from YDB and lets an administrator create a store.
- The Products page loads the clean catalogue and lets an administrator add products. Prices are sent as integer kopecks.
- The Team page lists new users and lets an administrator create seller accounts assigned to a selected store. Only the initial super-administrator may create another administrator.
- The service worker caches only static frontend files. API requests and user data are never cached.
- Sales, stock operations, finance, returns, payroll and settings remain clearly marked as future implementation stages. They do not show fake or demo numbers.

## API routes used

- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`
- `GET /api/v1/workspace`
- `GET|POST /api/v1/stores` (only `POST` is currently implemented)
- `GET|POST /api/v1/products`
- `GET|POST /api/v1/users`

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
