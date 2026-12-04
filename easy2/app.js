const config = window.EASY2_CONFIG || { apiBaseUrl: "", apiEnabled: false };
const state = { session: null, activePage: "overview" };

const $ = (selector) => document.querySelector(selector);
const authScreen = $("#auth-screen");
const workspaceScreen = $("#workspace-screen");
const authStatus = $("#auth-status");
const loginButton = $("#login-button");

function setAuthMessage(message, type = "") {
  authStatus.textContent = message;
  authStatus.className = `status-message ${type}`.trim();
}

function apiReady() {
  return config.apiEnabled === true &&
    typeof config.apiBaseUrl === "string" &&
    /^https:\/\//iu.test(config.apiBaseUrl);
}

function apiUrl(path) {
  if (!apiReady()) throw new Error("API Yandex Cloud не настроен в config.js.");
  return `${config.apiBaseUrl.replace(/\/+$/u, "")}${path}`;
}

async function apiRequest(path, { method = "GET", body, token } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(apiUrl(path), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "omit",
      cache: "no-store"
    });
  } catch {
    throw new Error("Не удалось связаться с сервером. Проверьте подключение.");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Сервер вернул некорректный ответ.");
  }
  if (!response.ok) {
    const messages = {
      401: "Неверный логин или пароль.",
      403: "У этого аккаунта нет доступа.",
      503: "Сервис ещё не включён или временно недоступен."
    };
    throw new Error(messages[response.status] || payload.error || "Ошибка запроса.");
  }
  return payload;
}

function formatToday() {
  return new Intl.DateTimeFormat("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(new Date());
}

function openWorkspace(user) {
  state.session = user;
  authScreen.hidden = true;
  workspaceScreen.hidden = false;
  const displayName = user.displayName || user.username || "Пользователь";
  $("#user-name").textContent = displayName;
  $("#user-role").textContent = user.isSuperAdmin ? "Главный администратор"
    : user.role === "admin" ? "Администратор" : "Сотрудник";
  $("#user-avatar").textContent = displayName.slice(0, 1).toUpperCase();
  $("#welcome-heading").textContent = `Здравствуйте, ${displayName}!`;
  $("#current-date").textContent = formatToday();
  $("#cloud-status-text").textContent = "Сессия активна";
  $("#cloud-status-text").previousElementSibling.classList.add("connected");
}

function closeWorkspace() {
  state.session = null;
  workspaceScreen.hidden = true;
  authScreen.hidden = false;
  $("#password").value = "";
  setAuthMessage(apiReady()
    ? "Введите данные учётной записи."
    : "Подключение к новой базе Yandex Cloud ещё не включено.");
}

const pageDetails = {
  overview: ["Обзор", "Добро пожаловать!", "Начните с настройки своей организации и первого магазина.", "✦"],
  sales: ["Продажи", "Продажи", "После настройки магазина здесь появятся продажи и история операций.", "↗"],
  products: ["Товары", "Каталог товаров", "Создайте каталог товаров для новой организации.", "▦"],
  stock: ["Склад", "Склад и остатки", "Добавьте магазины и внесите начальные остатки.", "▤"],
  finance: ["Финансы", "Финансы", "Доходы, расходы, касса и отчёты будут в этом разделе.", "₽"],
  team: ["Сотрудники", "Команда", "Создайте учётные записи и настройте доступ сотрудников.", "♙"],
  settings: ["Настройки", "Настройки пространства", "Здесь появятся настройки организации, магазинов и прав пользователей.", "⚙"]
};

function selectPage(page) {
  if (!pageDetails[page]) return;
  state.activePage = page;
  const [heading, title, description, icon] = pageDetails[page];
  $("#page-heading").textContent = heading;
  $("#welcome-heading").textContent = page === "overview"
    ? `Здравствуйте, ${state.session?.displayName || "администратор"}!`
    : title;
  $("#welcome-description").textContent = description;
  $("#main-nav").querySelectorAll(".nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.page === page);
  });
  $("#overview-page").hidden = page !== "overview";
  $("#placeholder-page").hidden = page === "overview";
  $("#placeholder-title").textContent = title;
  $("#placeholder-description").textContent = description;
  $("#placeholder-icon").textContent = icon;
}

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!apiReady()) {
    setAuthMessage("Сервер Yandex Cloud пока не подключён. Вход станет доступен после настройки API.", "error");
    return;
  }

  loginButton.disabled = true;
  loginButton.textContent = "Проверяем данные…";
  setAuthMessage("Подключаемся к новой базе…");
  try {
    const result = await apiRequest("/api/v1/auth/login", {
      method: "POST",
      body: {
        username: $("#username").value.trim(),
        password: $("#password").value
      }
    });
    // Tokens are held in memory only in this initial shell. Do not persist them in localStorage.
    state.accessToken = result.accessToken;
    state.refreshToken = result.refreshToken;
    openWorkspace(result.user);
  } catch (error) {
    setAuthMessage(error.message || "Не удалось войти.", "error");
  } finally {
    loginButton.disabled = false;
    loginButton.innerHTML = 'Войти <span aria-hidden="true">→</span>';
  }
});

$("#main-nav").addEventListener("click", (event) => {
  const button = event.target.closest("[data-page]");
  if (button) selectPage(button.dataset.page);
});

$("#logout-button").addEventListener("click", async () => {
  try {
    if (state.accessToken) {
      await apiRequest("/api/v1/auth/logout", {
        method: "POST",
        token: state.accessToken
      });
    }
  } catch {
    // Clear the local session even when the network is unavailable.
  }
  state.accessToken = "";
  state.refreshToken = "";
  closeWorkspace();
});

if (!apiReady()) {
  loginButton.disabled = true;
  setAuthMessage("Новая база и API ещё не развёрнуты. Старое приложение и его данные не затрагиваются.");
} else {
  setAuthMessage("Введите логин и пароль администратора новой системы.");
}

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {});
  });
}
