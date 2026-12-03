const APP_ORIGIN = "https://titan1997kostik.github.io";
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MIME_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
};

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": APP_ORIGIN,
    "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function safeSegment(value, fallback) {
  const cleaned = String(value || "")
    .normalize("NFKC")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
  return cleaned || fallback;
}

async function authenticateUpload(form, env) {
  const username = String(form.get("username") || "").trim();
  const password = String(form.get("password") || "");
  const requestedOrg = String(form.get("org") || "mine").trim();

  if (!username || !password || username.length > 100 || password.length > 300) {
    return { ok: false, status: 401, error: "Нужно заново войти в приложение." };
  }

  const databaseUrl = String(env.FIREBASE_DATABASE_URL || "").replace(/\/+$/, "");
  if (!databaseUrl) {
    return { ok: false, status: 503, error: "На Worker не настроен адрес Firebase." };
  }

  let response;
  let users;
  try {
    response = await fetch(databaseUrl + "/users_data.json", {
      headers: { "Accept": "application/json", "Cache-Control": "no-cache" }
    });
    if (!response.ok) throw new Error("Firebase HTTP " + response.status);
    users = await response.json();
  } catch (error) {
    return { ok: false, status: 503, error: "Не удалось проверить пользователя через Firebase." };
  }

  if (!users || typeof users !== "object") {
    return { ok: false, status: 503, error: "Firebase не вернул список пользователей." };
  }

  let matched = null;
  let matchedKey = "";
  for (const [key, candidate] of Object.entries(users)) {
    if (candidate && String(candidate.username || "") === username) {
      matched = candidate;
      matchedKey = String(key);
      break;
    }
  }

  if (!matched || String(matched.password || "") !== password ||
      matched.disabled === true || matched.active === false || matched.status === "disabled") {
    return { ok: false, status: 401, error: "Не удалось подтвердить логин и пароль. Войдите в EASY заново." };
  }

  if (matched.role !== "admin" && matched.role !== "seller") {
    return { ok: false, status: 403, error: "У этой учётной записи нет права загружать фото." };
  }

  const isSuperAdmin = matched.isSuperAdmin === true ||
    String(matched.store || "") === "all" ||
    matchedKey.indexOf("super_") === 0;

  let accountOrg = String(matched.org || "mine");
  if (matched.role === "seller") {
    const storeId = String(matched.store || "");
    if (!storeId) {
      return { ok: false, status: 403, error: "У продавца не назначен магазин." };
    }
    try {
      const storeResponse = await fetch(
        databaseUrl + "/store_orgs_data/" + encodeURIComponent(storeId) + ".json",
        { headers: { "Accept": "application/json", "Cache-Control": "no-cache" } }
      );
      if (!storeResponse.ok) throw new Error("Firebase HTTP " + storeResponse.status);
      accountOrg = String(await storeResponse.json() || "mine");
    } catch (error) {
      return { ok: false, status: 503, error: "Не удалось проверить организацию магазина в Firebase." };
    }
  }

  const targetOrg = requestedOrg || accountOrg;
  if (!isSuperAdmin && targetOrg !== accountOrg) {
    return { ok: false, status: 403, error: "Нет доступа к этой организации." };
  }

  return { ok: true, userId: matchedKey, org: targetOrg };
}

async function uploadPhoto(request, env) {
  if (request.headers.get("Origin") !== APP_ORIGIN) {
    return jsonResponse({ error: "Недопустимый источник запроса." }, 403);
  }
  if (!env.PRODUCT_PHOTOS) {
    return jsonResponse({ error: "Не настроена привязка R2 PRODUCT_PHOTOS." }, 503);
  }

  let form;
  try {
    form = await request.formData();
  } catch (error) {
    return jsonResponse({ error: "Не удалось прочитать файл фотографии." }, 400);
  }

  const file = form.get("file");
  if (!file || typeof file.stream !== "function" || typeof file.size !== "number") {
    return jsonResponse({ error: "Файл фотографии не передан." }, 400);
  }
  if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
    return jsonResponse({ error: "Размер фотографии должен быть от 1 байта до 8 МБ." }, 413);
  }

  const contentType = String(file.type || "").toLowerCase();
  const extension = MIME_EXTENSIONS[contentType];
  if (!extension) {
    return jsonResponse({ error: "Поддерживаются JPEG, PNG и WebP. Выберите фотографию ещё раз." }, 415);
  }

  const auth = await authenticateUpload(form, env);
  if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status);

  const productId = safeSegment(form.get("productId"), "product");
  const org = safeSegment(auth.org, "mine");
  const key = "stock-products/" + org + "/" + productId + "/" + crypto.randomUUID() + "." + extension;

  try {
    await env.PRODUCT_PHOTOS.put(key, file.stream(), {
      httpMetadata: {
        contentType,
        cacheControl: "public, max-age=31536000, immutable"
      },
      customMetadata: {
        org,
        productId,
        uploadedBy: auth.userId,
        uploadedAt: new Date().toISOString()
      }
    });
  } catch (error) {
    return jsonResponse({ error: "R2 не смог сохранить фотографию. Повторите загрузку." }, 502);
  }

  const publicUrl = new URL(request.url);
  publicUrl.pathname = "/" + key;
  publicUrl.search = "";
  publicUrl.hash = "";

  return jsonResponse({
    url: publicUrl.toString(),
    key,
    contentType,
    size: file.size
  }, 201);
}

async function servePhoto(request, env, url) {
  if (!env.PRODUCT_PHOTOS) {
    return new Response("R2 binding is not configured", {
      status: 503,
      headers: corsHeaders()
    });
  }

  const key = url.pathname.replace(/^\//, "");
  if (!key.startsWith("stock-products/") || key.includes("..")) {
    return new Response("Not found", { status: 404, headers: corsHeaders() });
  }

  const object = await env.PRODUCT_PHOTOS.get(key);
  if (!object) {
    return new Response("Not found", { status: 404, headers: corsHeaders() });
  }

  const headers = new Headers(corsHeaders());
  object.writeHttpMetadata(headers);
  headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  headers.set("X-Content-Type-Options", "nosniff");

  return new Response(request.method === "HEAD" ? null : object.body, {
    status: 200,
    headers
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      if (request.headers.get("Origin") !== APP_ORIGIN) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return jsonResponse({ ok: true, service: "easy-r2-photos" });
    }

    if (url.pathname === "/api/upload" && request.method === "POST") {
      return uploadPhoto(request, env);
    }

    if (url.pathname.startsWith("/stock-products/") &&
        (request.method === "GET" || request.method === "HEAD")) {
      return servePhoto(request, env, url);
    }

    return new Response("Not found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  }
};
