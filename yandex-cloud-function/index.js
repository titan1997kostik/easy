'use strict';

const APP_ORIGIN = 'https://titan1997kostik.github.io';
const FIREBASE_DATABASE_URL = 'https://easy-f555c-default-rtdb.europe-west1.firebasedatabase.app';
const BUCKET_NAME = 'easy-stock-product-photos-titan1997';
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MIME_EXTENSIONS = Object.freeze({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
});

function response(statusCode, data, origin) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
  if (origin === APP_ORIGIN) headers['Access-Control-Allow-Origin'] = APP_ORIGIN;
  return { statusCode, headers, isBase64Encoded: false, body: JSON.stringify(data) };
}

function header(headers, name) {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers || {})) {
    if (key.toLowerCase() === wanted) return String(value || '');
  }
  return '';
}

function safeSegment(value, fallback) {
  const cleaned = String(value || '')
    .normalize('NFKC')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

async function authenticateUpload(payload) {
  const username = String(payload.username || '').trim();
  const password = String(payload.password || '');
  const requestedOrg = String(payload.org || 'mine').trim();
  if (!username || !password || username.length > 100 || password.length > 300) {
    return { ok: false, status: 401, error: 'Нужно заново войти в приложение.' };
  }

  let users;
  try {
    const response = await fetch(FIREBASE_DATABASE_URL + '/users_data.json', {
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' }
    });
    if (!response.ok) throw new Error('Firebase HTTP ' + response.status);
    users = await response.json();
  } catch (error) {
    return { ok: false, status: 503, error: 'Не удалось проверить пользователя через Firebase.' };
  }
  if (!users || typeof users !== 'object' || Array.isArray(users)) {
    return { ok: false, status: 503, error: 'Firebase не вернул список пользователей.' };
  }

  let matched = null;
  let matchedKey = '';
  for (const [key, candidate] of Object.entries(users)) {
    if (candidate && String(candidate.username || '') === username) {
      matched = candidate;
      matchedKey = String(key);
      break;
    }
  }
  if (!matched || String(matched.password || '') !== password ||
      matched.disabled === true || matched.active === false || matched.status === 'disabled') {
    return { ok: false, status: 401, error: 'Не удалось подтвердить логин и пароль. Войдите в EASY заново.' };
  }
  if (matched.role !== 'admin' && matched.role !== 'seller') {
    return { ok: false, status: 403, error: 'У этой учётной записи нет права загружать фото.' };
  }

  const isSuperAdmin = matched.isSuperAdmin === true ||
    String(matched.store || '') === 'all' ||
    matchedKey.indexOf('super_') === 0;
  let accountOrg = String(matched.org || 'mine');
  if (matched.role === 'seller') {
    const storeId = String(matched.store || '');
    if (!storeId) return { ok: false, status: 403, error: 'У продавца не назначен магазин.' };
    try {
      const storeResponse = await fetch(
        FIREBASE_DATABASE_URL + '/store_orgs_data/' + encodeURIComponent(storeId) + '.json',
        { headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' } }
      );
      if (!storeResponse.ok) throw new Error('Firebase HTTP ' + storeResponse.status);
      accountOrg = String(await storeResponse.json() || 'mine');
    } catch (error) {
      return { ok: false, status: 503, error: 'Не удалось проверить организацию магазина в Firebase.' };
    }
  }
  const targetOrg = requestedOrg || accountOrg;
  if (!isSuperAdmin && targetOrg !== accountOrg) {
    return { ok: false, status: 403, error: 'Нет доступа к этой организации.' };
  }
  return { ok: true, userId: matchedKey, org: targetOrg };
}


async function downloadPhoto(payload) {
  const auth = await authenticateUpload(payload);
  if (!auth.ok) return { status: auth.status, body: { error: auth.error } };

  const key = String(payload.key || '').replace(/^\/+/, '');
  const org = safeSegment(auth.org, 'mine');
  const parts = key.split('/');
  if (parts.length !== 4 || parts[0] !== 'stock-products' || parts[1] !== org ||
      !/^[a-zA-Z0-9_-]{1,80}$/.test(parts[2]) ||
      !/^[a-zA-Z0-9-]{1,100}\.(jpg|png|webp)$/i.test(parts[3])) {
    return { status: 403, body: { error: 'Нет доступа к этому файлу фотографии.' } };
  }

  const bucketHost = BUCKET_NAME + '.storage.yandexcloud.net';
  const photoUrl = 'https://' + bucketHost + '/' + parts.map(encodeURIComponent).join('/');
  let photoResponse;
  try {
    photoResponse = await fetch(photoUrl, { headers: { 'Cache-Control': 'no-cache' } });
  } catch (error) {
    return { status: 502, body: { error: 'Не удалось получить фотографию из Yandex Object Storage.' } };
  }
  if (!photoResponse.ok) {
    return { status: photoResponse.status === 404 ? 404 : 502, body: { error: 'Не удалось прочитать фотографию из Object Storage (HTTP ' + photoResponse.status + ').' } };
  }

  const contentType = String(photoResponse.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!MIME_EXTENSIONS[contentType]) {
    return { status: 415, body: { error: 'В хранилище находится файл неподдерживаемого типа.' } };
  }
  const file = Buffer.from(await photoResponse.arrayBuffer());
  if (!file.length || file.length > MAX_FILE_BYTES) {
    return { status: 413, body: { error: 'Размер фотографии превышает допустимые 2 МБ.' } };
  }
  return { status: 200, body: { key, contentType, size: file.length, fileBase64: file.toString('base64') } };
}

async function downloadCloudinaryPhoto(payload) {
  const auth = await authenticateUpload(payload);
  if (!auth.ok) return { status: auth.status, body: { error: auth.error } };

  let source;
  try {
    source = new URL(String(payload.url || ''));
  } catch (error) {
    return { status: 400, body: { error: 'Некорректная ссылка Cloudinary.' } };
  }
  if (source.protocol !== 'https:' || source.hostname !== 'res.cloudinary.com' ||
      source.port || source.username || source.password ||
      !/^\/[a-zA-Z0-9_-]{1,80}\/image\/upload\//.test(source.pathname)) {
    return { status: 403, body: { error: 'Разрешено скачивать только изображения из Cloudinary.' } };
  }

  let imageResponse;
  try {
    imageResponse = await fetch(source.href, {
      method: 'GET',
      redirect: 'follow',
      headers: { Accept: 'image/jpeg,image/png,image/webp', 'Cache-Control': 'no-cache' }
    });
  } catch (error) {
    return { status: 502, body: { error: 'Не удалось получить фотографию из Cloudinary.' } };
  }
  let finalUrl;
  try { finalUrl = new URL(imageResponse.url || source.href); } catch (error) { finalUrl = null; }
  if (!finalUrl || finalUrl.protocol !== 'https:' || finalUrl.hostname !== 'res.cloudinary.com') {
    return { status: 403, body: { error: 'Cloudinary перенаправил запрос на недопустимый адрес.' } };
  }
  if (!imageResponse.ok) {
    return { status: imageResponse.status === 404 ? 404 : 502, body: { error: 'Cloudinary не смог отдать фотографию (HTTP ' + imageResponse.status + ').' } };
  }
  const contentType = String(imageResponse.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!MIME_EXTENSIONS[contentType]) {
    return { status: 415, body: { error: 'Cloudinary вернул неподдерживаемый тип файла.' } };
  }
  const declaredLength = Number(imageResponse.headers.get('content-length') || 0);
  if (declaredLength > MAX_FILE_BYTES) {
    return { status: 413, body: { error: 'Размер фотографии Cloudinary превышает допустимые 2 МБ.' } };
  }
  if (!imageResponse.body) {
    return { status: 502, body: { error: 'Cloudinary вернул пустой ответ.' } };
  }
  const reader = imageResponse.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > MAX_FILE_BYTES) {
        await reader.cancel();
        return { status: 413, body: { error: 'Размер фотографии Cloudinary превышает допустимые 2 МБ.' } };
      }
      chunks.push(Buffer.from(part.value));
    }
  } catch (error) {
    return { status: 502, body: { error: 'Не удалось полностью прочитать фотографию Cloudinary.' } };
  }
  const file = Buffer.concat(chunks, total);
  if (!file.length) return { status: 422, body: { error: 'Cloudinary вернул пустую фотографию.' } };
  return { status: 200, body: { contentType, size: file.length, fileBase64: file.toString('base64') } };
}

async function uploadPhoto(payload, context) {
  const contentType = String(payload.contentType || '').toLowerCase();
  const extension = MIME_EXTENSIONS[contentType];
  if (!extension) return { status: 415, body: { error: 'Поддерживаются JPEG, PNG и WebP. Выберите фотографию ещё раз.' } };

  const encoded = String(payload.fileBase64 || '');
  if (!encoded || encoded.length > Math.ceil(MAX_FILE_BYTES * 4 / 3) + 8) {
    return { status: 413, body: { error: 'После сжатия фотография должна быть не больше 2 МБ.' } };
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) return { status: 400, body: { error: 'Некорректный файл фотографии.' } };
  const file = Buffer.from(encoded, 'base64');
  if (file.length <= 0 || file.length > MAX_FILE_BYTES) {
    return { status: 413, body: { error: 'После сжатия фотография должна быть не больше 2 МБ.' } };
  }

  const auth = await authenticateUpload(payload);
  if (!auth.ok) return { status: auth.status, body: { error: auth.error } };
  // Yandex Cloud Functions passes the service-account token as context.token.access_token.
  const iamToken = context && context.token && context.token.access_token;
  if (!iamToken || typeof iamToken !== 'string') {
    return { status: 503, body: { error: 'В Cloud Function не выдан IAM-токен сервисного аккаунта.' } };
  }

  const productId = safeSegment(payload.productId, 'product');
  const org = safeSegment(auth.org, 'mine');
  const key = 'stock-products/' + org + '/' + productId + '/' + crypto.randomUUID() + '.' + extension;
  const bucketHost = BUCKET_NAME + '.storage.yandexcloud.net';
  const uploadUrl = 'https://' + bucketHost + '/' + key;
  let storageResponse;
  try {
    storageResponse = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer ' + iamToken,
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'x-amz-meta-org': org,
        'x-amz-meta-product-id': productId,
        'x-amz-meta-uploaded-by': auth.userId,
        'x-amz-meta-uploaded-at': new Date().toISOString()
      },
      body: file
    });
  } catch (error) {
    return { status: 502, body: { error: 'Не удалось связаться с Yandex Object Storage. Повторите загрузку.' } };
  }
  if (!storageResponse.ok) {
    const detail = await storageResponse.text().catch(() => '');
    console.error('Object Storage upload failed:', storageResponse.status, detail.slice(0, 500));
    return { status: 502, body: { error: 'Yandex Object Storage не смог сохранить фотографию (HTTP ' + storageResponse.status + ').' } };
  }
  return { status: 201, body: { url: uploadUrl, key, contentType, size: file.length } };
}

exports.main = async function main(event, context) {
  const method = String(event && (event.httpMethod || (event.requestContext && event.requestContext.httpMethod)) || 'GET').toUpperCase();
  const origin = header(event && event.headers, 'origin');
  if (method === 'OPTIONS') {
    if (origin !== APP_ORIGIN) return response(403, { error: 'Недопустимый источник запроса.' }, origin);
    return response(204, {}, origin);
  }
  if (method === 'GET') return response(200, { ok: true, service: 'easy-yandex-photo-api' }, origin);
  if (method !== 'POST') return response(405, { error: 'Метод не поддерживается.' }, origin);
  if (origin !== APP_ORIGIN) return response(403, { error: 'Недопустимый источник запроса.' }, origin);

  let body = event && event.body;
  if (event && event.isBase64Encoded && typeof body === 'string') body = Buffer.from(body, 'base64').toString('utf8');
  let payload;
  try {
    payload = typeof body === 'string' ? JSON.parse(body) : body;
  } catch (error) {
    return response(400, { error: 'Не удалось прочитать параметры загрузки фотографии.' }, origin);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return response(400, { error: 'Не переданы параметры загрузки фотографии.' }, origin);
  }
  try {
    const result = payload.action === 'download'
      ? await downloadPhoto(payload)
      : payload.action === 'downloadCloudinary'
        ? await downloadCloudinaryPhoto(payload)
        : await uploadPhoto(payload, context || {});
    return response(result.status, result.body, origin);
  } catch (error) {
    console.error('Photo upload failed:', error && error.stack ? error.stack : error);
    return response(500, { error: 'Внутренняя ошибка сервера фотографий.' }, origin);
  }
};
