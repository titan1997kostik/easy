# EASY — Yandex Object Storage для фотографий

EASY stores product photos in Yandex Object Storage. Firebase Realtime Database continues to store product cards and the `photoUrl` / `photoKey` metadata.

## Existing cloud resources

- Bucket: `easy-stock-product-photos-titan1997`
- Cloud Function: `easy-photo-api`
- Function ID: `d4erpf6v98gp7gb8megp`
- Runtime: Node.js 22
- Entry point: `index.main`
- Service account: `easy-photo-uploader` (role `storage.uploader`)
- Public object reads: enabled; object listing remains private.

## Upload flow

1. Browser compresses the image to JPEG (target 450 KB).
2. Browser POSTs JSON to the Cloud Function.
3. Function verifies the EASY user and organization against Firebase.
4. Function gets the service-account IAM token from `context.token.access_token` (the Yandex Cloud Functions context exposes the token object in this field).
5. Function PUTs the image directly to Object Storage using the IAM-token S3 API.
6. Function returns a stable public object URL; Firebase stores that URL in the product record.
7. The Service Worker caches images from `*.storage.yandexcloud.net/stock-products/*`.

The bucket uses virtual-hosted URLs:
`https://easy-stock-product-photos-titan1997.storage.yandexcloud.net/stock-products/...`

## Function configuration

Upload `index.js` from `yandex-cloud-function/index.js` into the existing function version:

- Runtime: Node.js 22
- Entry point: `index.main`
- Memory: 128 MB is sufficient for compressed product photos
- Timeout: 30 seconds
- Service account: `easy-photo-uploader`
- No static S3 keys or additional environment variables are required.

The Cloud Function must be callable by the application. Enable **Public function** (or grant `functions.functionInvoker` to `system:allUsers`) so browsers can invoke it. The handler restricts CORS to the EASY GitHub Pages origin and checks the user's EASY credentials before storing a file.

## Portable backup photo reads

The existing `easy-photo-api` function also supports an authenticated `POST` request with `action: "download"`. The request contains the current EASY administrator credentials, target organization, and exact object key. The function checks the user's organization and limits reads to the corresponding `stock-products/<org>/...` prefix, then returns the image bytes as Base64.

This endpoint is used only by the encrypted EASY backup archive. The browser places every downloaded image file into the archive itself. Restore uploads those bytes back through the existing photo upload route and rewrites the saved photo URLs before replacing Firebase data. Deploy the current `yandex-cloud-function/index.js` from the backup branch to the same existing function before using the new archive tools.

## Request-size limit

Yandex Cloud Functions limits the HTTPS request JSON structure to 3.5 MB. EASY compresses photos to a target of 450 KB and the client/server additionally reject prepared images larger than 2 MB. The original selected photo may be up to 8 MB before client-side compression.

## Configuration

The browser endpoint is configured in `photo-config.js`. Do not place IAM tokens or service-account keys in browser code.

## Deploy and test

1. Replace the existing function source with `yandex-cloud-function/index.js`, entry point `index.main`.
2. Enable public invocation for `easy-photo-api`.
3. Confirm `GET https://functions.yandexcloud.net/d4erpf6v98gp7gb8megp` returns `{"ok":true,"service":"easy-yandex-photo-api"}`.
4. Publish the GitHub branch changes to the production branch after review.
5. In EASY, create a test card with a JPEG photo and verify the image loads from the `storage.yandexcloud.net` bucket on a second device.

## Notes

- Old Cloudinary URLs remain in older records; they are not rewritten automatically.
- The previous Cloudflare R2 worker is no longer used by the browser app.
- Existing Firebase data and product stock records remain unchanged.

## Backup archive guarantees and limits

- A new `.easybackup` file contains the full Firebase Realtime Database snapshot plus the binary contents of every product photo URL found in photo/image fields. It does not depend on the old image objects remaining available after export.
- Version 4 `.easybackup` archives are ordinary, unencrypted ZIP files. They contain `meta.json`, `manifest.json` (full Firebase snapshot plus photo manifest), and the original image files under `photos/`. Each ZIP entry has a CRC32 integrity check. Anyone who obtains the file can read all included records, including user-account data.
- Restore re-uploads archived image bytes to the currently configured Yandex bucket, updates each saved `photoUrl` and `photoKey`, then replaces the Firebase root. A safety archive is created and the operator must confirm it was downloaded before replacement begins.
- Restoring a full root replaces all current Firebase records, including users and settings. Do not test restore against live data unless you intend to roll the complete database back to the archive timestamp.
- The archive includes data already synchronized to Firebase. The browser checks local stock/move queues, the main IndexedDB outbox, and other local pending/outbox records on the administrator's device, but it cannot read unsynchronized edits held only on another disconnected device. Bring every user device online and let it synchronize before exporting.
- The photo bytes remain portable even if the original bucket objects disappear. Automatic restore currently targets the existing Yandex bucket; if the Yandex account or destination bucket itself is unavailable, configure an available destination object store before restoring.
- Legacy JSON backup versions 1 and 2 can still be imported, but they do not contain photo binaries. Legacy version 1 files remain encrypted and require their original password during import; new version 4 archives do not use a password.
