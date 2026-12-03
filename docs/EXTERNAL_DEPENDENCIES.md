# EASY external dependencies and client runtime inventory

This inventory describes the current application before Firebase cutover. It exists to prevent hidden dependencies from being lost during migration.

## Current runtime

| Component | Current implementation | Migration action |
|---|---|---|
| Web application hosting | GitHub Pages at \`https://titan1997kostik.github.io/easy/\` | Move static app to Yandex Object Storage static hosting / CDN after domain is chosen, or keep GitHub Pages temporarily |
| Android app | Native Android WebView wrapper | Change WebView URL and allowed back-navigation host if web app moves to a custom domain |
| Main business data | Firebase Realtime Database | Move to Yandex Managed PostgreSQL behind the new API |
| Product photos | Current branch uses Yandex Object Storage signed PUT flow | Keep Object Storage; replace temporary Firebase credential check with new API session auth |
| Firebase Storage SDK | Service Worker warms the compat SDK, but no \`firebase.storage()\` call was found in current index/stock sources | Remove unused SDK after a full repository search |
| Cross-tab notifications | Browser BroadcastChannel; messages are refresh hints only | Keep locally or replace with shared sync client |
| Cross-device notifications/presence | MQTT over WSS to public brokers | Replace with authenticated cursor sync / SSE. Do not carry over the current public topic as a trusted channel |
| Offline business queue | IndexedDB outboxes in main app and stock module, with localStorage fallback | Preserve data contracts; add mutation_id and API acknowledgements |
| Local read cache | localStorage plus Service Worker caches | Keep non-secret cached data; never cache credentials/tokens in the business snapshot |

## MQTT details requiring a security decision

The existing MQTT topic is a fixed public topic. The app broadcasts:
- \`refresh\` hints (no business payload) so other clients fetch fresh data from Firebase;
- \`presence\` events with employee username, display name, store identifier and timestamp.

The broker list contains public MQTT services. A public subscriber can listen to the known topic and observe presence metadata; an arbitrary publisher can also send forged presence or refresh messages. The payload is not an authoritative copy of the database, but the presence fields are still employee-related information.

**Migration decision:** do not recreate this public MQTT design in Yandex Cloud. The new API will provide data synchronization through authenticated cursor-based requests; SSE can be added for quicker notification. Presence, if still needed, should be stored/served only through authenticated endpoints and expire automatically.

## Android WebView implications

The Android wrapper currently hardcodes the GitHub Pages URL in \`app/src/main/java/com/easy/appsync/MainActivity.kt\` and its back-navigation check validates the GitHub Pages host. If static hosting moves to a custom domain, update both values and verify:
- file chooser and camera permissions;
- downloads and file bridge;
- service worker and IndexedDB persistence;
- offline cold-start and update behavior;
- login/session restoration;
- deep links and WebView navigation allowlist.

## Offline queues

There are two distinct IndexedDB queues:
- \`EasyAppSyncOfflineQueue\` for main application operations;
- \`EasyStockOfflineOperations\` for stock operations.

Do not delete either database during migration. First define stable operation IDs, device IDs, idempotency, server acknowledgements, retry policy, conflict handling and tombstone semantics. During rollout, local pending operations must remain available for retry against the new API.

## Yandex Object Storage auth bridge

The initial photo uploader in \`server/yandex-storage/index.js\` still validates the temporary Firebase username/password scheme. This is an explicit migration bridge, not the final architecture. When Yandex API authentication is implemented, replace this bridge with an authenticated photo-presign route in the main API; remove the old Firebase lookup and Cloud Function.
