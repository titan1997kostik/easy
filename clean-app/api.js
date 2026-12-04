const ACCESS_TOKEN_KEY = "easy.clean.access";
const REFRESH_TOKEN_KEY = "easy.clean.refresh";

export class EasyApiError extends Error {
  constructor(message, { code = "request_failed", status = 0 } = {}) {
    super(message);
    this.name = "EasyApiError";
    this.code = code;
    this.status = status;
  }
}

function readJson(response, fallback = {}) {
  return response.text().then((text) => {
    if (!text) return fallback;
    try {
      return JSON.parse(text);
    } catch {
      throw new EasyApiError("Сервер вернул некорректный ответ.", {
        code: "invalid_server_response",
        status: response.status
      });
    }
  });
}

export class EasyApi {
  constructor({
    baseUrl = globalThis.EASY_CLEAN_API_BASE_URL || "",
    fetchImpl = globalThis.fetch,
    storage = globalThis.sessionStorage
  } = {}) {
    this.baseUrl = String(baseUrl || "").trim().replace(/\/+$/u, "");
    this.fetchImpl = fetchImpl;
    this.storage = storage;
    if (typeof this.fetchImpl !== "function") {
      throw new TypeError("Fetch API is required.");
    }
    if (!this.storage || typeof this.storage.getItem !== "function" ||
        typeof this.storage.setItem !== "function" ||
        typeof this.storage.removeItem !== "function") {
      throw new TypeError("Session storage is required.");
    }
  }

  get isConfigured() {
    return Boolean(this.baseUrl);
  }

  get hasSession() {
    return Boolean(this.storage.getItem(ACCESS_TOKEN_KEY) ||
      this.storage.getItem(REFRESH_TOKEN_KEY));
  }

  #url(path) {
    if (!this.baseUrl) {
      throw new EasyApiError(
        "Адрес Yandex API Gateway ещё не настроен. Новая версия пока работает в режиме подготовки.",
        { code: "api_not_configured" }
      );
    }
    const url = new URL(path.replace(/^\/+/, ""), `${this.baseUrl}/`);
    if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      throw new EasyApiError("API должен использовать защищённое HTTPS-соединение.", {
        code: "https_required"
      });
    }
    return url.toString();
  }

  #saveTokens(session) {
    if (!session || typeof session.accessToken !== "string" ||
        typeof session.refreshToken !== "string") {
      throw new EasyApiError("Сервер не вернул данные новой сессии.", {
        code: "invalid_auth_response"
      });
    }
    this.storage.setItem(ACCESS_TOKEN_KEY, session.accessToken);
    this.storage.setItem(REFRESH_TOKEN_KEY, session.refreshToken);
  }

  clearSession() {
    this.storage.removeItem(ACCESS_TOKEN_KEY);
    this.storage.removeItem(REFRESH_TOKEN_KEY);
  }

  async #send(path, {
    method = "GET",
    body,
    auth = true,
    allowRefresh = true
  } = {}) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const accessToken = this.storage.getItem(ACCESS_TOKEN_KEY);
    if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;

    let response;
    try {
      response = await this.fetchImpl(this.#url(path), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: "omit",
        cache: "no-store",
        redirect: "error"
      });
    } catch (error) {
      if (error instanceof EasyApiError) throw error;
      throw new EasyApiError("Не удалось связаться с сервером. Проверьте интернет-соединение.", {
        code: "network_error"
      });
    }

    if (response.status === 401 && auth && allowRefresh &&
        this.storage.getItem(REFRESH_TOKEN_KEY) &&
        path !== "/api/v1/auth/login" &&
        path !== "/api/v1/auth/refresh") {
      await this.refresh();
      return this.#send(path, { method, body, auth, allowRefresh: false });
    }

    const result = await readJson(response);
    if (!response.ok) {
      const code = typeof result.error === "string" ? result.error : "request_failed";
      const message = response.status === 401
        ? "Сессия завершена. Войдите ещё раз."
        : response.status === 503
          ? "Новая система ещё не включена на сервере."
          : "Не удалось выполнить запрос.";
      if (response.status === 401) this.clearSession();
      throw new EasyApiError(message, { code, status: response.status });
    }
    return result;
  }

  async login(username, password) {
    const result = await this.#send("/api/v1/auth/login", {
      method: "POST",
      auth: false,
      body: { username, password }
    });
    this.#saveTokens(result);
    return result;
  }

  async refresh() {
    const refreshToken = this.storage.getItem(REFRESH_TOKEN_KEY);
    if (!refreshToken) {
      this.clearSession();
      throw new EasyApiError("Сессия завершена. Войдите ещё раз.", {
        code: "session_expired",
        status: 401
      });
    }
    try {
      const result = await this.#send("/api/v1/auth/refresh", {
        method: "POST",
        auth: false,
        allowRefresh: false,
        body: { refreshToken }
      });
      this.#saveTokens(result);
      return result;
    } catch (error) {
      this.clearSession();
      throw error;
    }
  }

  async me() {
    return this.#send("/api/v1/auth/me");
  }

  async logout() {
    try {
      if (this.storage.getItem(ACCESS_TOKEN_KEY)) {
        await this.#send("/api/v1/auth/logout", { method: "POST" });
      }
    } finally {
      this.clearSession();
    }
  }
}

export const cleanSessionKeys = Object.freeze({
  access: ACCESS_TOKEN_KEY,
  refresh: REFRESH_TOKEN_KEY
});
