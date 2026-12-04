// EASY photo upload API for Yandex Cloud Functions (Node.js 22).
// The function uses its attached service account IAM token to write to Object Storage.
'use strict';

var APP_ORIGIN = 'https://titan1997kostik.github.io';
var BUCKET_NAME = 'easy-stock-product-photos-titan1997';
var FIREBASE_DATABASE_URL = 'https://easy-f555c-default-rtdb.europe-west1.firebasedatabase.app';
var MAX_FILE_BYTES = 2 * 1024 * 1024;
var MIME_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
};

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin === APP_ORIGIN ? APP_ORIGIN : 'null',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

function jsonResponse(statusCode, data, origin) {
  return {
    statusCode: statusCode,
    headers: Object.assign({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }, corsHeaders(origin)),
    body: JSON.stringify(data)
  };
}

function safeSegment(value, fallback) {
  var cleaned = String(value || '')
    .normalize('NFKC')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

function getHeader(event, name) {
  var headers = event && event.headers ? event.headers : {};
  var wanted = name.toLowerCase();
  var key = Object.keys(headers).find(function(k) { return k.toLowerCase() === wanted; });
  return key ? String(headers[key] || '') : '';
}

async function authenticateUpload(payload) {
  var username = String(payload.username || '').trim();
  var password = String(payload.password || '');
  var requestedOrg = String(payload.org || 'mine').trim();

  if (!username || !password || username.length > 100 || password.length > 300) {
    return { ok: false, status: 401, error: 'Нужно заново войти в приложение.' };
  }

  var usersResponse;
  var users;
  try {
    usersResponse = await fetch(FIREBASE_DATABASE_URL + '/users_data.json', {
      headers: { 'Accept': 'application/json', 'Cache-Control': 'no-cache' }
    });
    if (!usersResponse.ok) throw new Error('Firebase HTTP ' + usersResponse.status);
    users = await usersResponse.json();
  } catch (error) {
    return { ok: false, status: 503, error: 'Не удалось проверить пользователя через Firebase.' };
  }

  if (!users || typeof users !== 'object') {
    return { ok: false, status: 503, error: 'Firebase не вернул список пользователей.' };
  }

  var matched = null;
  var matchedKey = '';
  Object.keys(users).some(function(key) {
    var candidate = users[key];
    if (candidate && String(candidate.username || '') === username) {
      matched = candidate;
      matchedKey = String(key);
      return true;
    }
    return false;
  });

  if (!matched || String(matched.password || '') !== password ||
      matched.disabled === true || matched.active === false || matched.status === 'disabled') {
    return { ok: false, status: 401, error: 'Не удалось подтвердить логин и пароль. Войдите в EASY заново.' };
  }

  if (matched.role !== 'admin' && matched.role !== 'seller') {
    return { ok: false, status: 403, error: 'У этой учётной записи нет права загружать фото.' };
  }

  var isSuperAdmin = matched.isSuperAdmin === true ||
    String(matched.store || '') === 'all' ||
    matchedKey.indexOf('super_') === 0;
  var accountOrg = String(matched.org || 'mine');

  if (matched.role === 'seller') {
    var storeId = String(matched.store || '');
    if (!storeId) return { ok: false, status: 403, error: 'У продавца не назначен магазин.' };
    try {
      var storeResponse = await fetch(
        FIREBASE_DATABASE_URL + '/store_orgs_data/' + encodeURIComponent(storeId) + '.json',
        { headers: { 'Accept': 'application/json', 'Cache-Control': 'no-cache' } }
      );
      if (!storeResponse.ok) throw new Error('Firebase HTTP ' + storeResponse.status);
      accountOrg = String(await storeResponse.json() || 'mine');
    } catch (error) {
      return { ok: false, status: 503, error: 'Не удалось проверить организацию магазина в Firebase.' };
    }
  }

  var targetOrg = requestedOrg || accountOrg;
  if (!isSuperAdmin && targetOrg !== accountOrg) {
    return { ok: false, status: 403, error: 'Нет доступа к этой организации.' };
  }
  return { ok: true, userId: matchedKey, org: targetOrg };
}

exports.main = async function(event, context) {
  var origin = getHeader(event, 'origin');
  var method = String(event && event.httpMethod || 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    if (origin !== APP_ORIGIN) return jsonResponse(403, { error: 'Недопустимый источник запроса.' }, origin);
    return jsonResponse(204, {}, origin);
  }

  if (origin !== APP_ORIGIN) {
    return jsonResponse(403, { error: 'Недопустимый источник запроса.' }, origin);
  }

  if (method === 'GET') {
    return jsonResponse(200, { ok: true, service: 'easy-yandex-photo-api' }, origin);
  }

  if (method !== 'POST') {
    return jsonResponse(405, { error: 'Метод не поддерживается.' }, origin);
  }

  var payload;
  try {
    var requestBody = event && event.body ? String(event.body) : '';
    if (event && event.isBase64Encoded) requestBody = Buffer.from(requestBody, 'base64').toString('utf8');
    payload = JSON.parse(requestBody || '{}');
  } catch (error) {
    return jsonResponse(400, { error: 'Не удалось прочитать данные фотографии.' }, origin);
  }

  var contentType = String(payload.contentType || '').toLowerCase();
  var extension = MIME_EXTENSIONS[contentType];
  if (!extension) {
    return jsonResponse(415, { error: 'Поддерживаются JPEG, PNG и WebP. Выберите фотографию ещё раз.' }, origin);
  }

  var encoded = String(payload.fileData || '');
  if (!encoded || encoded.length > Math.ceil(MAX_FILE_BYTES * 4 / 3) + 8) {
    return jsonResponse(413, { error: 'После сжатия фотография должна быть не больше 2 МБ.' }, origin);
  }
  var file = Buffer.from(encoded, 'base64');
  if (file.length <= 0 || file.length > MAX_FILE_BYTES) {
    return jsonResponse(413, { error: 'После сжатия фотография должна быть не больше 2 МБ.' }, origin);
  }

  var auth = await authenticateUpload(payload);
  if (!auth.ok) return jsonResponse(auth.status, { error: auth.error }, origin);

  var productId = safeSegment(payload.productId, 'product');
  var org = safeSegment(auth.org, 'mine');
  var key = 'stock-products/' + org + '/' + productId + '/' + require('crypto').randomUUID() + '.' + extension;
  var accessToken = context && context.token && context.token.access_token;
  if (!accessToken) {
    return jsonResponse(503, { error: 'У Cloud Function не настроен сервисный аккаунт.' }, origin);
  }

  var uploadResponse;
  try {
    uploadResponse = await fetch(
      'https://storage.yandexcloud.net/' + BUCKET_NAME + '/' + key,
      {
        method: 'PUT',
        headers: {
          'Authorization': 'Bearer ' + accessToken,
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=31536000, immutable'
        },
        body: file
      }
    );
  } catch (error) {
    return jsonResponse(502, { error: 'Не удалось связаться с Yandex Object Storage.' }, origin);
  }

  if (!uploadResponse.ok) {
    var detail = '';
    try { detail = await uploadResponse.text(); } catch (error) {}
    console.error('Object Storage upload failed:', uploadResponse.status, detail.slice(0, 500));
    return jsonResponse(502, { error: 'Yandex Object Storage не смог сохранить фотографию (HTTP ' + uploadResponse.status + ').' }, origin);
  }

  return jsonResponse(201, {
    url: 'https://storage.yandexcloud.net/' + BUCKET_NAME + '/' + key,
    key: key,
    contentType: contentType,
    size: file.length,
    storage: 'yandex'
  }, origin);
};
