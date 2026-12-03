'use strict';

const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const SIGNED_URL_TTL_SECONDS = 600;
const MIME_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
};

function env(name) {
  return String(process.env[name] || '').trim();
}

function requestHeader(event, name) {
  const headers = event.headers || {};
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return String(value || '');
  }
  return '';
}

function response(statusCode, data) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': env('APP_ORIGIN'),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
  return {
    statusCode,
    headers,
    isBase64Encoded: false,
    body: data === null ? '' : JSON.stringify(data)
  };
}

function safeSegment(value, fallback) {
  const cleaned = String(value || '')
    .normalize('NFKC')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

function parseBody(event) {
  if (!event.body) return {};
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body;
  return JSON.parse(raw);
}

async function authenticateUpload(body) {
  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  const requestedOrg = String(body.org || 'mine').trim();

  if (!username || !password || username.length > 100 || password.length > 300) {
    return { ok: false, status: 401, error: 'Нужно заново войти в приложение.' };
  }

  const databaseUrl = env('FIREBASE_DATABASE_URL').replace(/\/+$/, '');
  if (!databaseUrl) {
    return { ok: false, status: 503, error: 'На Cloud Function не настроен адрес Firebase.' };
  }

  let users;
  try {
    const firebaseResponse = await fetch(databaseUrl + '/users_data.json', {
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' }
    });
    if (!firebaseResponse.ok) throw new Error('Firebase HTTP ' + firebaseResponse.status);
    users = await firebaseResponse.json();
  } catch (error) {
    return { ok: false, status: 503, error: 'Не удалось проверить пользователя через Firebase.' };
  }

  if (!users || typeof users !== 'object') {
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
    if (!storeId) {
      return { ok: false, status: 403, error: 'У продавца не назначен магазин.' };
    }

    try {
      const storeResponse = await fetch(
        databaseUrl + '/store_orgs_data/' + encodeURIComponent(storeId) + '.json',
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

async function createUploadUrl(body) {
  const bucket = env('YC_BUCKET');
  const accessKeyId = env('YC_ACCESS_KEY_ID');
  const secretAccessKey = env('YC_SECRET_ACCESS_KEY');
  if (!bucket || !accessKeyId || !secretAccessKey) {
    return { statusCode: 503, data: { error: 'На Cloud Function не настроено подключение к Yandex Object Storage.' } };
  }

  const contentType = String(body.contentType || '').toLowerCase();
  const extension = MIME_EXTENSIONS[contentType];
  const contentLength = Number(body.contentLength);
  if (!extension) {
    return { statusCode: 415, data: { error: 'Поддерживаются JPEG, PNG и WebP.' } };
  }
  if (!Number.isSafeInteger(contentLength) || contentLength < 1 || contentLength > MAX_FILE_BYTES) {
    return { statusCode: 413, data: { error: 'Размер фотографии должен быть от 1 байта до 8 МБ.' } };
  }

  const auth = await authenticateUpload(body);
  if (!auth.ok) {
    return { statusCode: auth.status, data: { error: auth.error } };
  }

  const productId = safeSegment(body.productId, 'product');
  const organization = safeSegment(auth.org, 'mine');
  const key = 'stock-products/' + organization + '/' + productId + '/' + crypto.randomUUID() + '.' + extension;
  const s3 = new S3Client({
    region: 'ru-central1',
    endpoint: 'https://storage.yandexcloud.net',
    forcePathStyle: false,
    credentials: { accessKeyId, secretAccessKey }
  });

  try {
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType,
      ContentLength: contentLength,
      CacheControl: 'public, max-age=31536000, immutable'
    });
    const uploadUrl = await getSignedUrl(s3, command, { expiresIn: SIGNED_URL_TTL_SECONDS });
    return {
      statusCode: 200,
      data: {
        uploadUrl,
        url: 'https://' + bucket + '.storage.yandexcloud.net/' + key,
        key,
        contentType,
        size: contentLength,
        expiresIn: SIGNED_URL_TTL_SECONDS
      }
    };
  } catch (error) {
    console.error('Failed to create Yandex Object Storage upload URL:', error && error.name);
    return { statusCode: 502, data: { error: 'Не удалось подготовить загрузку в Yandex Object Storage.' } };
  } finally {
    s3.destroy();
  }
}

exports.handler = async function handler(event) {
  const origin = requestHeader(event, 'origin');
  const allowedOrigin = env('APP_ORIGIN');

  if (!allowedOrigin) return response(503, { error: 'На Cloud Function не настроен APP_ORIGIN.' });
  if (origin && origin !== allowedOrigin) return response(403, { error: 'Недопустимый источник запроса.' });

  const method = String(event.httpMethod || event.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') return response(204, null);

  if (method === 'GET') return response(200, { ok: true, service: 'easy-yandex-object-storage' });
  if (method !== 'POST') return response(405, { error: 'Метод не поддерживается.' });

  if (origin !== allowedOrigin) return response(403, { error: 'Недопустимый источник запроса.' });

  let body;
  try {
    body = parseBody(event);
  } catch (error) {
    return response(400, { error: 'Некорректный JSON запроса.' });
  }

  try {
    const result = await createUploadUrl(body);
    return response(result.statusCode, result.data);
  } catch (error) {
    console.error('Yandex Object Storage handler error:', error && error.name);
    return response(500, { error: 'Внутренняя ошибка сервера загрузки фотографий.' });
  }
};
