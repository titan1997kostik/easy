const config = window.EASY2_CONFIG || { apiBaseUrl: "", apiEnabled: false };
const state = {
  session: null,
  activePage: "dashboard",
  accessToken: "",
  refreshToken: "",
  workspace: null,
  products: [],
  productPhotoUrls: {},
  users: [],
  stock: [],
  sales: [],
  finance: null,
  shifts: [],
  shiftReport: null,
  selectedStoreId: "",
  dashboardStoreFilter: "all",
  dashboardSales: [],
  dashboardExpenses: [],
  dashboardShifts: [],
  dashboardCalendarMonth: "",
  dashboardSelectedDate: "",
  dashboardLoadError: ""
};

const $ = (selector) => document.querySelector(selector);
const authScreen = $("#auth-screen");
const workspaceScreen = $("#workspace-screen");
const authStatus = $("#auth-status");
const loginButton = $("#login-button");
const overviewPage = $("#overview-page");
const placeholderPage = $("#placeholder-page");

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

async function readResponse(response) {
  try {
    return await response.json();
  } catch {
    throw new Error("Сервер вернул некорректный ответ.");
  }
}

function messageForStatus(status, payload) {
  if (payload?.error === "active_shift_exists") {
    return "В этом магазине уже открыта смена другого сотрудника. Обратитесь к администратору.";
  }
  const messages = {
    400: "Проверьте введённые данные.",
    401: "Сессия завершена. Войдите ещё раз.",
    403: "У этого аккаунта нет доступа к выбранному разделу.",
    404: "Запрошенный раздел не найден.",
    409: "Такая запись уже существует.",
    413: "Слишком большой запрос.",
    503: "Сервис Yandex Cloud ещё не включён или временно недоступен."
  };
  return messages[status] || payload?.error || "Не удалось выполнить запрос.";
}

async function sendApi(path, { method = "GET", body, token = "", auth = true } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const bearer = token || (auth ? state.accessToken : "");
  if (bearer) headers.Authorization = `Bearer ${bearer}`;

  let response;
  try {
    response = await fetch(apiUrl(path), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "omit",
      cache: "no-store",
      redirect: "error"
    });
  } catch {
    throw new Error("Не удалось связаться с сервером. Проверьте подключение.");
  }
  const payload = await readResponse(response);
  return { response, payload };
}

async function refreshSession() {
  if (!state.refreshToken) throw new Error("Сессия завершена. Войдите ещё раз.");
  const { response, payload } = await sendApi("/api/v1/auth/refresh", {
    method: "POST",
    body: { refreshToken: state.refreshToken },
    auth: false
  });
  if (!response.ok || !payload.accessToken || !payload.refreshToken) {
    state.accessToken = "";
    state.refreshToken = "";
    state.session = null;
    throw new Error("Сессия завершена. Войдите ещё раз.");
  }
  state.accessToken = payload.accessToken;
  state.refreshToken = payload.refreshToken;
  return payload;
}

async function apiRequest(path, { method = "GET", body, auth = true, retry = true } = {}) {
  const { response, payload } = await sendApi(path, { method, body, auth });
  if (response.status === 401 && auth && retry &&
      state.refreshToken && path !== "/api/v1/auth/refresh" &&
      path !== "/api/v1/auth/login") {
    try {
      await refreshSession();
    } catch (error) {
      if (state.session) closeWorkspace();
      throw error;
    }
    return apiRequest(path, { method, body, auth, retry: false });
  }
  if (!response.ok) {
    if (response.status === 401) {
      state.accessToken = "";
      state.refreshToken = "";
      state.session = null;
    }
    throw new Error(messageForStatus(response.status, payload));
  }
  return payload;
}

function createElement(tag, className = "", text = "") {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined && text !== null) element.textContent = String(text);
  return element;
}

function parseKopecks(value) {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!/^\\d+(?:\\.\\d{1,2})?$/u.test(text)) return null;
  const [rubles, kopecks = ""] = text.split(".");
  const result = Number(rubles) * 100 + Number(kopecks.padEnd(2, "0"));
  return Number.isSafeInteger(result) && result >= 0 ? result : null;
}

function createField(labelText, input, helpText = "") {
  const wrapper = createElement("label", "form-field");
  wrapper.append(createElement("span", "field-label", labelText), input);
  if (helpText) wrapper.append(createElement("small", "field-help", helpText));
  return wrapper;
}

function createInput({ name, type = "text", placeholder = "", required = false, maxLength, value = "" }) {
  const input = createElement("input", "form-input");
  input.name = name;
  input.type = type;
  input.placeholder = placeholder;
  input.required = required;
  if (maxLength) input.maxLength = maxLength;
  if (value !== undefined) input.value = value;
  if (type === "password") input.autocomplete = "new-password";
  return input;
}

function createActionButton(text, variant = "primary") {
  const button = createElement("button", `action-button ${variant}`, text);
  button.type = "submit";
  return button;
}

function setStatus(target, text, type = "") {
  target.textContent = text || "";
  target.className = `inline-status ${type}`.trim();
}

function formatToday() {
  return new Intl.DateTimeFormat("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(new Date());
}

const navigationItems = [
  { id: "dashboard", label: "Главная", icon: "⌂", group: "РАБОТА" },
  { id: "sale", label: "Новая продажа", icon: "＋" },
  { id: "sales", label: "История продаж", icon: "🛍" },
  { id: "expenses", label: "Расходы", icon: "↘" },
  { id: "cash", label: "Касса магазинов", icon: "▤" },
  { id: "analytics", label: "Аналитика", icon: "▥" },
  { id: "tasks", label: "Задания", icon: "✓" },
  { id: "achievements", label: "Достижения", icon: "🏆", group: "МОИ РЕЗУЛЬТАТЫ" },
  { id: "breaks", label: "Перерывы", icon: "☕" },
  { id: "audit", label: "Журнал действий", icon: "◷" },
  { id: "staff", label: "Сотрудники", icon: "♙", group: "УПРАВЛЕНИЕ" },
  { id: "stores", label: "Магазины", icon: "⌂" },
  { id: "salary", label: "Зарплата и ставки", icon: "₽" },
  { id: "purchase", label: "План закупки", icon: "📦" },
  { id: "costs", label: "Себестоимость", icon: "₽" },
  { id: "orgs", label: "Организации", icon: "▦" },
  { id: "stock", label: "Склад", icon: "📦" }
];

const pageDetails = {
  dashboard: ["Обзор магазина", "Обзор магазина", "Easy App Sync · EASY outfit", "⌂"],
  sale: ["Новая продажа", "Запись продажи", "Создание нового чека.", "＋"],
  sales: ["История продаж", "История продаж", "История чеков и возвратов.", "🛍"],
  expenses: ["Расходы", "Расходы", "Расходы организации и кассовые операции.", "↘"],
  cash: ["Касса магазинов", "Касса магазинов", "Кассовый остаток, смены и отчёты.", "▤"],
  analytics: ["Аналитика", "Аналитика", "Показатели магазинов, продаж и сотрудников.", "▥"],
  tasks: ["Задания", "Задания", "Рабочие задачи и поручения.", "✓"],
  achievements: ["Достижения", "Достижения", "Личные достижения и награды.", "🏆"],
  breaks: ["Перерывы", "Журнал перерывов", "Начало, окончание и история перерывов.", "☕"],
  audit: ["Журнал действий", "Журнал действий", "История действий в организации.", "◷"],
  staff: ["Сотрудники", "Сотрудники", "Управление сотрудниками и их показателями.", "♙"],
  stores: ["Магазины", "Магазины", "Управление магазинами организации.", "⌂"],
  salary: ["Зарплата и ставки", "Зарплата и ставки", "Оклады, ставки и планы продаж.", "₽"],
  purchase: ["План закупки", "План закупки", "Рекомендации и журнал закупок.", "📦"],
  costs: ["Себестоимость", "Себестоимость товаров", "Закупочная стоимость каждой продажи.", "₽"],
  orgs: ["Организации", "Организации", "Управление организациями.", "▦"],
  stock: ["Склад", "Склад", "Карточки товаров и остатки магазина.", "📦"]
};

const sellerHiddenPages = new Set(["audit", "staff", "stores", "salary", "purchase", "costs", "orgs"]);

function isPageVisibleForUser(page, user) {
  if (!user) return false;
  if (user.role === "seller" && sellerHiddenPages.has(page)) return false;
  if (page === "orgs" && !user.isSuperAdmin) return false;
  return true;
}

function renderNavigation(user) {
  const desktop = $("#main-nav");
  const mobile = $("#mobile-nav");
  desktop.replaceChildren();
  mobile.replaceChildren();

  for (const item of navigationItems) {
    if (!isPageVisibleForUser(item.id, user)) continue;

    if (item.group) {
      const groupLabel = createElement("div", "side-nav-label", item.group);
      desktop.append(groupLabel);
    }

    for (const nav of [desktop, mobile]) {
      const button = createElement("button", "nav-link", "");
      button.type = "button";
      button.dataset.page = item.id;
      const icon = createElement("span", "nav-icon", item.icon);
      const label = createElement("span", "nav-label", item.label);
      button.append(icon, label);
      nav.append(button);
    }
  }
}

function renderHeaderContext() {
  const user = state.session;
  const stores = state.workspace?.stores || [];
  const organizationName = state.workspace?.organization?.name || "Организация";
  $("#org-name").textContent = organizationName;

  const storeSelect = $("#store-switcher");
  const storeContainer = $("#storeSwitcherContainer");
  storeSelect.replaceChildren();

  for (const store of stores) {
    const option = createElement("option", "", store.name);
    option.value = store.id;
    storeSelect.append(option);
  }

  if (user?.role === "seller") {
    state.selectedStoreId = user.storeId || stores[0]?.id || "";
    storeContainer.hidden = true;
  } else {
    if (!stores.some((store) => store.id === state.selectedStoreId)) {
      state.selectedStoreId = stores[0]?.id || "";
    }
    storeContainer.hidden = stores.length < 2;
  }

  storeSelect.value = state.selectedStoreId;
  const selectedStore = stores.find((store) => store.id === state.selectedStoreId);
  const storeName = selectedStore?.name || user?.storeName || "Магазин не указан";
  $("#userStore").textContent = storeName;

  const displayName = user?.displayName || user?.username || "Пользователь";
  $("#user-name").textContent = displayName;
  $("#user-role").textContent = user?.isSuperAdmin ? "Главный администратор"
    : user?.role === "admin" ? "Администратор" : "Продавец";
  $("#user-role").className = "role-badge " + (user?.role || "");
  $("#user-avatar").textContent = displayName.slice(0, 1).toUpperCase();
}

function updateConnectionIndicators() {
  const online = typeof navigator === "undefined" || navigator.onLine !== false;
  const internet = $("#syncIndicator");
  const internetDot = internet.querySelector(".sync-dot");
  internet.classList.toggle("online", online);
  internet.classList.toggle("offline", !online);
  internet.classList.remove("connecting");
  internetDot.classList.toggle("online", online);
  internetDot.classList.toggle("offline", !online);
  internetDot.classList.remove("connecting");
  $("#syncText").textContent = online ? "Интернет: подключено" : "Интернет: нет подключения";

  const cloud = $("#cloudSyncIndicator");
  const cloudDot = cloud.querySelector(".sync-dot");
  const connected = apiReady() && Boolean(state.session);
  cloud.classList.toggle("online", connected);
  cloud.classList.toggle("connecting", !connected);
  cloudDot.classList.toggle("online", connected);
  cloudDot.classList.toggle("connecting", !connected);
  $("#cloud-status-text").textContent = !apiReady()
    ? "Yandex Cloud: API выключен"
    : connected ? "Yandex Cloud: сессия активна" : "Yandex Cloud: не подключён";
}

function openWorkspace(user, workspace) {
  state.session = user;
  state.workspace = workspace;
  const validStores = (workspace?.stores || []).map((store) => store.id);
  if (user.role === "seller") {
    state.selectedStoreId = user.storeId || "";
    state.dashboardStoreFilter = user.storeId || "";
  } else {
    if (!validStores.includes(state.selectedStoreId)) state.selectedStoreId = validStores[0] || "";
    if (validStores.length === 1 && state.dashboardStoreFilter === "all") {
      state.dashboardStoreFilter = validStores[0];
    } else if (state.dashboardStoreFilter !== "all" && !validStores.includes(state.dashboardStoreFilter)) {
      state.dashboardStoreFilter = "all";
    }
  }
  if (!isPageVisibleForUser(state.activePage, user)) state.activePage = "dashboard";

  authScreen.hidden = true;
  workspaceScreen.hidden = false;
  renderNavigation(user);
  renderHeaderContext();
  document.body.classList.toggle("seller-mode", user.role === "seller");
  updateConnectionIndicators();
  renderCurrentPage();
}

function closeWorkspace() {
  state.session = null;
  state.workspace = null;
  state.products = [];
  state.users = [];
  state.shifts = [];
  state.shiftReport = null;
  state.selectedStoreId = "";
  state.dashboardStoreFilter = "all";
  state.dashboardSales = [];
  state.dashboardExpenses = [];
  state.dashboardShifts = [];
  state.dashboardCalendarMonth = "";
  state.dashboardSelectedDate = "";
  state.dashboardLoadError = "";
  document.body.classList.remove("seller-mode");
  workspaceScreen.hidden = true;
  authScreen.hidden = false;
  $("#password").value = "";
  renderHeaderContext();
  updateConnectionIndicators();
  setAuthMessage(apiReady()
    ? "Введите данные учётной записи."
    : "Подключение к новой базе Yandex Cloud ещё не включено.");
}

function selectNavigation(page) {
  state.activePage = page;
  const details = pageDetails[page] || pageDetails.dashboard;
  $("#page-heading").textContent = details[0];
  $("#page-subheading").textContent = "Easy App Sync · EASY outfit";

  document.querySelectorAll("#main-nav [data-page], #mobile-nav [data-page]").forEach((button) => {
    button.classList.toggle("active", button.dataset.page === page);
    button.setAttribute("aria-current", button.dataset.page === page ? "page" : "false");
  });
}

function renderStoreCard(store) {
  const card = createElement("article", "record-card");
  card.append(
    createElement("strong", "", store.name),
    createElement("span", "record-meta", store.address || "Адрес не указан")
  );
  return card;
}

function formatDashboardDateKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.getFullYear() + "-" +
    String(date.getMonth() + 1).padStart(2, "0") + "-" +
    String(date.getDate()).padStart(2, "0");
}

function loadDashboardDate(value) {
  const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(value)
    ? new Date(value + "T12:00:00")
    : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit", month: "long", year: "numeric"
  }).format(date);
}

async function loadDashboardData() {
  const stores = state.workspace?.stores || [];
  const isSeller = state.session?.role === "seller";
  const visibleStores = isSeller
    ? stores.filter((store) => store.id === state.session.storeId)
    : (state.dashboardStoreFilter === "all"
      ? stores
      : stores.filter((store) => store.id === state.dashboardStoreFilter));
  state.dashboardSales = [];
  state.dashboardExpenses = [];
  state.dashboardShifts = [];
  state.dashboardLoadError = "";

  if (!visibleStores.length) return;

  const failures = [];
  if (!isSeller) {
    try {
      state.users = (await apiRequest("/api/v1/users")).users || [];
    } catch {
      state.users = [];
      failures.push("список сотрудников");
    }
  }

  await Promise.all(visibleStores.map(async (store) => {
    const queryStoreId = encodeURIComponent(store.id);
    const [salesResult, financeResult, shiftsResult] = await Promise.allSettled([
      apiRequest("/api/v1/sales?storeId=" + queryStoreId + "&limit=100"),
      apiRequest("/api/v1/finance?storeId=" + queryStoreId),
      apiRequest("/api/v1/shifts?storeId=" + queryStoreId + "&limit=30")
    ]);

    if (salesResult.status === "fulfilled") {
      state.dashboardSales.push(...(salesResult.value.sales || []).map((sale) => ({
        ...sale, storeId: store.id, storeName: store.name
      })));
    } else {
      failures.push("продажи · " + store.name);
    }

    if (financeResult.status === "fulfilled") {
      state.dashboardExpenses.push(...(financeResult.value.expenses || []).map((expense) => ({
        ...expense, storeId: store.id, storeName: store.name
      })));
    } else {
      failures.push("расходы · " + store.name);
    }

    if (shiftsResult.status === "fulfilled") {
      state.dashboardShifts.push(...(shiftsResult.value.shifts || []).map((shift) => ({
        ...shift, storeId: store.id, storeName: store.name
      })));
    } else {
      failures.push("смены · " + store.name);
    }
  }));

  if (failures.length) {
    state.dashboardLoadError = "Не удалось загрузить часть данных: " + failures.join(", ") + ".";
  }
}

function renderDashboardCalendar(container) {
  const today = new Date();
  if (!state.dashboardCalendarMonth) {
    state.dashboardCalendarMonth = formatDashboardDateKey(new Date(today.getFullYear(), today.getMonth(), 1));
  }
  const monthDate = new Date(state.dashboardCalendarMonth + "T12:00:00");
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const monthLabel = new Intl.DateTimeFormat("ru-RU", {
    month: "long", year: "numeric"
  }).format(monthDate);
  const firstDay = new Date(year, month, 1).getDay() || 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const salesDays = new Set(state.dashboardSales
    .map((sale) => formatDashboardDateKey(sale.createdAt))
    .filter(Boolean));

  const calendarHeader = createElement("div", "dashboard-calendar-header");
  const previous = createElement("button", "dashboard-calendar-nav", "‹");
  previous.type = "button";
  previous.setAttribute("aria-label", "Предыдущий месяц");
  previous.addEventListener("click", () => {
    state.dashboardCalendarMonth = formatDashboardDateKey(new Date(year, month - 1, 1));
    renderOverview();
  });
  const monthTitle = createElement("strong", "", monthLabel);
  const next = createElement("button", "dashboard-calendar-nav", "›");
  next.type = "button";
  next.setAttribute("aria-label", "Следующий месяц");
  next.addEventListener("click", () => {
    state.dashboardCalendarMonth = formatDashboardDateKey(new Date(year, month + 1, 1));
    renderOverview();
  });
  calendarHeader.append(previous, monthTitle, next);
  container.append(calendarHeader);

  const grid = createElement("div", "dashboard-calendar-grid");
  ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].forEach((day) => {
    grid.append(createElement("span", "dashboard-calendar-weekday", day));
  });
  for (let blank = 1; blank < firstDay; blank += 1) {
    grid.append(createElement("span", "dashboard-calendar-blank"));
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateKey = formatDashboardDateKey(new Date(year, month, day));
    const classes = ["dashboard-calendar-day"];
    if (dateKey === formatDashboardDateKey(today)) classes.push("is-today");
    if (dateKey === state.dashboardSelectedDate) classes.push("is-selected");
    if (salesDays.has(dateKey)) classes.push("has-sales");
    const button = createElement("button", classes.join(" "), String(day));
    button.type = "button";
    button.setAttribute("aria-label", loadDashboardDate(dateKey));
    button.setAttribute("aria-pressed", dateKey === state.dashboardSelectedDate ? "true" : "false");
    button.addEventListener("click", () => {
      state.dashboardSelectedDate = dateKey;
      renderOverview();
    });
    grid.append(button);
  }
  container.append(grid);

  const footer = createElement("div", "dashboard-calendar-footer");
  const todayButton = createElement("button", "dashboard-calendar-today", "Сегодня");
  todayButton.type = "button";
  todayButton.addEventListener("click", () => {
    state.dashboardCalendarMonth = formatDashboardDateKey(new Date(today.getFullYear(), today.getMonth(), 1));
    state.dashboardSelectedDate = formatDashboardDateKey(today);
    renderOverview();
  });
  footer.append(todayButton);
  container.append(footer);

  container.append(createElement("p", "dashboard-data-note",
    "Календарь использует последние загруженные записи: до 100 продаж и 100 расходов на магазин."));

  if (!state.dashboardSelectedDate) return;
  const detail = createElement("section", "dashboard-calendar-detail");
  detail.append(createElement("h4", "", loadDashboardDate(state.dashboardSelectedDate)));
  const salesForDate = state.dashboardSales.filter((sale) =>
    formatDashboardDateKey(sale.createdAt) === state.dashboardSelectedDate
  );
  const expensesForDate = state.dashboardExpenses.filter((expense) =>
    formatDashboardDateKey(expense.createdAt) === state.dashboardSelectedDate
  );

  if (!salesForDate.length && !expensesForDate.length) {
    detail.append(createElement("p", "empty-copy", "В этот день продаж и расходов не было"));
  } else {
    if (salesForDate.length) {
      detail.append(createElement("h5", "dashboard-calendar-section-title", "Продажи"));
      for (const sale of salesForDate) {
        const productNames = (sale.items || []).map((item) =>
          String(item.productName || "Товар") + " × " + String(item.quantity || 0)
        ).join(", ");
        const row = createElement("article", "dashboard-operation-row");
        const info = createElement("div");
        info.append(
          createElement("strong", "", productNames || "Продажа"),
          createElement("span", "record-meta", sale.storeName || "")
        );
        row.append(info, createElement("strong", "dashboard-operation-amount",
          formatKopecks(sale.totalKopecks, sale.currency || state.workspace?.organization?.currency || "RUB")));
        detail.append(row);
      }
    }
    if (expensesForDate.length) {
      detail.append(createElement("h5", "dashboard-calendar-section-title", "Расходы"));
      for (const expense of expensesForDate) {
        const row = createElement("article", "dashboard-operation-row");
        const info = createElement("div");
        info.append(
          createElement("strong", "", expense.category || "Расход из кассы"),
          createElement("span", "record-meta", [expense.storeName, expense.note].filter(Boolean).join(" · "))
        );
        row.append(info, createElement("strong", "dashboard-operation-amount is-expense",
          "−" + formatKopecks(expense.amountKopecks, expense.currency || state.workspace?.organization?.currency || "RUB")));
        detail.append(row);
      }
    }
  }
  container.append(detail);
}

function renderOverview() {
  overviewPage.replaceChildren();

  const stores = state.workspace?.stores || [];
  const isAdmin = state.session?.role === "admin";
  const isSeller = state.session?.role === "seller";
  const isSuperAdmin = isAdmin && state.session?.isSuperAdmin === true;
  const selectedStoreId = isSeller ? state.session.storeId : state.dashboardStoreFilter;
  const selectedShift = state.dashboardShifts.find((shift) =>
    shift.storeId === selectedStoreId && shift.status === "open"
  );

  const quickActions = createElement("div", "quick-actions");
  const actions = [
    { target: "purchaseJournal", icon: "📦", label: "Закупка товара", restricted: true },
    { target: "sale", icon: "＋", label: "Записать продажу" },
    { target: "expense", icon: "↘", label: "Записать расход" },
    { target: "cash", icon: "▤", label: "Проверить кассу" },
    { target: "tasks", icon: "✓", label: "Задания", badge: "task-notice-count" },
    { target: "costs", icon: "🧾", label: "Без себестоимости", restricted: true, badge: "cost-notice-count" }
  ];
  for (const action of actions) {
    if (action.restricted && !isSuperAdmin) continue;
    const button = createElement("button", "quick-action");
    button.type = "button";
    button.dataset.jump = action.target;
    button.append(createElement("span", "quick-action-icon", action.icon));
    button.append(createElement("span", "quick-action-label", action.label));
    if (action.badge) {
      const badge = createElement("span", action.badge);
      badge.hidden = true;
      badge.setAttribute("aria-hidden", "true");
      button.append(badge);
    }
    button.addEventListener("click", async () => {
      if (action.target === "expense") {
        const expenseAmount = $("#dashboard-expense-amount");
        expenseAmount?.focus();
        expenseAmount?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      if (action.target === "sale") {
        state.activePage = "sale";
        await renderCurrentPage();
        const productSelect = $("#sale-product-select");
        productSelect?.focus();
        return;
      }
      if (action.target === "purchaseJournal") {
        if (!isSuperAdmin) return;
        const status = $("#dashboard-quick-action-status");
        if (status) {
          status.textContent = "Журнал закупок по магазинам ещё не подключён к новой базе.";
          status.hidden = false;
          status.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
        return;
      } else if (action.target === "costs") {
        if (!isSuperAdmin) return;
        state.activePage = "costs";
      } else {
        state.activePage = action.target;
      }
      await renderCurrentPage();
    });
    quickActions.append(button);
  }
  overviewPage.append(quickActions);
  const quickActionStatus = createElement("p", "inline-status warning dashboard-quick-action-status");
  quickActionStatus.id = "dashboard-quick-action-status";
  quickActionStatus.hidden = true;
  quickActionStatus.setAttribute("role", "status");
  overviewPage.append(quickActionStatus);

  if (isSeller) {
    const monthLabel = new Intl.DateTimeFormat("ru-RU", {
      month: "long", year: "numeric"
    }).format(new Date());
    const storeName = stores.find((store) => store.id === state.session.storeId)?.name || "Ваш магазин";
    const plan = createElement("section", "card seller-plan-widget");
    const toggle = createElement("button", "seller-plan-toggle");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", "false");
    const toggleRow = createElement("span", "seller-plan-toggle-row");
    const titleGroup = createElement("span", "seller-plan-toggle-copy");
    titleGroup.append(
      createElement("span", "seller-plan-toggle-title", "План продаж"),
      createElement("span", "seller-plan-toggle-subtitle", storeName + " · " + monthLabel)
    );
    const score = createElement("span", "seller-plan-toggle-score", "—");
    toggleRow.append(titleGroup, score);
    const track = createElement("span", "seller-plan-toggle-track");
    track.append(createElement("span", "seller-plan-toggle-fill"));
    toggle.append(toggleRow, track);
    const detail = createElement("div", "seller-plan-details");
    detail.hidden = true;
    detail.append(createElement("p", "sales-plan-empty",
      "Планы продаж ещё не перенесены в новую базу. Процент выполнения не рассчитывается."));
    toggle.addEventListener("click", () => {
      const open = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      detail.hidden = !open;
    });
    plan.append(toggle, detail);
    overviewPage.append(plan);
  }

  const toolbar = createElement("div", "dashboard-toolbar card");
  const filterField = createElement("label", "dashboard-store-filter");
  filterField.append(createElement("span", "", "Фильтр магазинов:"));
  const filter = createElement("select", "form-input");
  filter.id = "storeFilter";
  if (isAdmin) {
    const allOption = createElement("option", "", "Все магазины");
    allOption.value = "all";
    filter.append(allOption);
  }
  for (const store of stores) {
    const option = createElement("option", "", store.name);
    option.value = store.id;
    filter.append(option);
  }
  filter.value = selectedStoreId || (isAdmin ? "all" : state.session?.storeId || "");
  filter.disabled = !isAdmin || stores.length < 2;
  filter.addEventListener("change", async () => {
    state.dashboardStoreFilter = isAdmin ? filter.value : state.session.storeId;
    if (isAdmin && filter.value !== "all") {
      state.selectedStoreId = filter.value;
      $("#store-switcher").value = filter.value;
      renderHeaderContext();
    }
    await loadDashboardData();
    renderOverview();
  });
  filterField.append(filter);

  const shiftButton = createElement("button", "action-button dashboard-shift-button",
    selectedShift
      ? "Закрыть смену (" + (formatShiftUser(selectedShift.openedBy) || "сотрудник") + ")"
      : "Открыть смену");
  shiftButton.type = "button";
  const ownsSelectedShift = !!selectedShift &&
    String(selectedShift.openedBy) === String(state.session?.id || "");
  shiftButton.disabled = !!selectedShift && !isAdmin && !ownsSelectedShift;
  if (shiftButton.disabled) {
    shiftButton.textContent = "Смена открыта: " + (formatShiftUser(selectedShift.openedBy) || "сотрудник");
    shiftButton.title = "Закрыть эту смену может только её владелец или администратор.";
  }
  const shiftStatus = createElement("p", "dashboard-toolbar-status");
  shiftButton.addEventListener("click", async () => {
    if (state.dashboardStoreFilter === "all") {
      setStatus(shiftStatus, "Выберите конкретный магазин!", "error");
      return;
    }
    state.selectedStoreId = state.dashboardStoreFilter;
    state.activePage = "cash";
    await renderCurrentPage();
  });
  const reportButton = createElement("button", "action-button dashboard-report-button", "Отчёт по смене");
  reportButton.type = "button";
  reportButton.addEventListener("click", async () => {
    if (state.dashboardStoreFilter !== "all") state.selectedStoreId = state.dashboardStoreFilter;
    state.activePage = "cash";
    await renderCurrentPage();
  });
  const reopenButton = createElement("button", "action-button dashboard-reopen-button", "🔑 Разрешить повторное открытие");
  reopenButton.type = "button";
  reopenButton.hidden = true;
  reopenButton.disabled = true;
  reopenButton.title = "Повторное открытие смены пока не поддерживается новой базой.";
  toolbar.append(filterField, shiftButton, reportButton, reopenButton, shiftStatus);
  overviewPage.append(toolbar);

  const grid = createElement("div", "dashboard-grid " + (isAdmin ? "is-admin" : "is-seller"));
  const expenseCard = createElement("section", "card dashboard-expense-card");
  expenseCard.append(createElement("h3", "", "Расход из кассы"));
  const expenseForm = createElement("form", "dashboard-expense-form");
  const amount = createInput({ name: "amount", type: "number", placeholder: "0", required: true });
  amount.id = "dashboard-expense-amount";
  amount.min = "0.01";
  amount.step = "0.01";
  const reason = createInput({
    name: "reason", placeholder: "Аренда, закупка, хозяйственные расходы",
    required: true, maxLength: 80
  });
  reason.id = "dashboard-expense-reason";
  const expenseStatus = createElement("p", "inline-status");
  const saveExpense = createActionButton("Записать расход", "warning");
  saveExpense.id = "saveExpenseButton";
  expenseForm.append(
    createField("Сумма (руб.)", amount),
    createField("Причина", reason),
    saveExpense,
    expenseStatus
  );
  expenseForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const storeId = isSeller ? state.session.storeId : state.dashboardStoreFilter;
    if (!storeId || storeId === "all") {
      setStatus(expenseStatus, "Выберите конкретный доступный магазин для записи расхода!", "error");
      return;
    }
    if (isSeller) {
      const ownOpenShift = state.dashboardShifts.some((shift) =>
        shift.storeId === storeId && shift.status === "open" &&
        String(shift.openedBy) === String(state.session.id || "")
      );
      if (!ownOpenShift) {
        setStatus(expenseStatus, "Откройте свою смену перед записью расхода.", "error");
        return;
      }
    }
    const amountKopecks = parseKopecks(amount.value);
    if (!Number.isSafeInteger(amountKopecks) || amountKopecks <= 0) {
      setStatus(expenseStatus, "Введите положительную сумму расхода.", "error");
      amount.focus();
      return;
    }
    if (!reason.value.trim()) {
      setStatus(expenseStatus, "Укажите причину расхода.", "error");
      reason.focus();
      return;
    }
    if (typeof crypto?.randomUUID !== "function") {
      setStatus(expenseStatus, "Браузер не поддерживает безопасный ID расхода.", "error");
      return;
    }
    saveExpense.disabled = true;
    setStatus(expenseStatus, "Сохраняем расход…");
    try {
      await apiRequest("/api/v1/expenses", {
        method: "POST",
        body: {
          expenseId: crypto.randomUUID(),
          storeId,
          category: reason.value.trim(),
          amountKopecks,
          paymentMethod: "cash",
          note: ""
        }
      });
      amount.value = "";
      reason.value = "";
      await loadDashboardData();
      renderOverview();
    } catch (error) {
      setStatus(expenseStatus, error.message || "Не удалось записать расход.", "error");
    } finally {
      saveExpense.disabled = false;
    }
  });
  expenseCard.append(expenseForm);

  const salaryCard = createElement("section", "card dashboard-salary-card");
  salaryCard.id = "salaryCard";
  salaryCard.append(createElement("h3", "", "Зарплата"));
  if (isSeller) {
    const salaryContent = createElement("div", "");
    salaryContent.id = "salaryBlockContent";
    salaryContent.append(createElement("p", "dashboard-module-unavailable",
      "Расчёт зарплаты ещё не перенесён: ставки, начисления, отложенные суммы и выдача зарплаты пока не подключены к новой базе."));
    salaryCard.append(salaryContent);
  } else {
    salaryCard.hidden = true;
  }

  const calendarCard = createElement("section", "card dashboard-calendar-card");
  calendarCard.append(createElement("h3", "", "Календарь операций"));
  const calendar = createElement("div", "dashboard-calendar");
  calendar.id = "calendarWidget";
  renderDashboardCalendar(calendar);
  calendarCard.append(calendar);
  grid.append(expenseCard, salaryCard, calendarCard);
  overviewPage.append(grid);

  if (isSeller) {
    const breakButton = createElement("button", "action-button dashboard-break-button", "☕ Перерыв (10:00)");
    breakButton.type = "button";
    breakButton.disabled = true;
    breakButton.title = "Управление перерывами ещё не перенесено в новую базу.";
    const breakWrap = createElement("div", "dashboard-break-wrap");
    breakWrap.append(breakButton);
    overviewPage.append(breakWrap);
  }

  if (isAdmin) {
    const setup = createElement("details", "dashboard-setup-details");
    setup.open = stores.length === 0;
    setup.append(
      createElement("summary", "", "Настройка новой базы"),
      createElement("p", "dashboard-setup-copy",
        "Новая база пустая: старые записи и пользователи сюда не переносятся.")
    );
    const storesPanel = createElement("section", "module-data-card");
    const storesHeader = createElement("div", "module-card-header");
    storesHeader.append(
      createElement("h3", "", state.workspace?.organization?.name || "Магазины"),
      createElement("span", "record-count", String(stores.length))
    );
    storesPanel.append(storesHeader);
    const storeList = createElement("div", "record-list");
    for (const store of stores) storeList.append(renderStoreCard(store));
    if (!storeList.children.length) {
      storeList.append(createElement("p", "empty-copy", "Пока нет магазинов. Добавьте первый магазин, чтобы настроить рабочее пространство."));
    }
    storesPanel.append(storeList);

    const form = createElement("form", "inline-create-form");
    const storeName = createInput({ name: "name", placeholder: "Название магазина", required: true, maxLength: 100 });
    const address = createInput({ name: "address", placeholder: "Адрес (необязательно)", maxLength: 200 });
    const status = createElement("p", "inline-status");
    const submit = createActionButton("Добавить магазин");
    form.append(createField("Новый магазин", storeName), createField("Адрес", address), submit, status);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      submit.disabled = true;
      setStatus(status, "Сохраняем магазин…");
      try {
        await apiRequest("/api/v1/stores", {
          method: "POST",
          body: { name: storeName.value.trim(), address: address.value.trim() }
        });
        state.workspace = await apiRequest("/api/v1/workspace");
        state.dashboardStoreFilter = state.workspace?.stores?.length === 1
          ? state.workspace.stores[0].id
          : "all";
        state.selectedStoreId = state.workspace?.stores?.[0]?.id || "";
        renderHeaderContext();
        await loadDashboardData();
        renderOverview();
      } catch (error) {
        setStatus(status, error.message || "Не удалось добавить магазин.", "error");
      } finally {
        submit.disabled = false;
      }
    });
    storesPanel.append(form);
    setup.append(storesPanel);
    overviewPage.append(setup);
  }

  if (state.dashboardLoadError) {
    overviewPage.prepend(createElement("p", "inline-status error dashboard-load-error", state.dashboardLoadError));
  }
  if (!stores.length) {
    overviewPage.prepend(createElement("p", "empty-copy dashboard-no-stores",
      "Для работы сначала создайте магазин в разделе «Настройка новой базы» ниже."));
  }
}
async function loadProductPhotoUrls(products) {
  const keys = (products || []).map((product) => product.photoKey).filter(Boolean);
  const urls = {};
  for (let index = 0; index < keys.length; index += 5) {
    const batch = keys.slice(index, index + 5);
    try {
      const result = await apiRequest("/api/v1/files/download-urls", {
        method: "POST",
        body: { keys: batch }
      });
      Object.assign(urls, result.urls || {});
    } catch {
      // Keep product cards usable even when one photo is missing or temporarily unavailable.
    }
  }
  state.productPhotoUrls = urls;
}

async function uploadProductPhoto(productId, file, status, control) {
  if (!file || file.size < 1 || file.size > 8 * 1024 * 1024) {
    throw new Error("Фото должно занимать не более 8 МиБ.");
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Поддерживаются только JPEG, PNG и WebP.");
  }

  control.disabled = true;
  setStatus(status, "Получаем разрешение на загрузку…");
  try {
    const policy = await apiRequest("/api/v1/files/upload-policy", {
      method: "POST",
      body: { productId, contentType: file.type }
    });

    const formData = new FormData();
    for (const [key, value] of Object.entries(policy.fields || {})) {
      formData.append(key, String(value));
    }
    formData.append("file", file, file.name || "photo");

    let uploadResponse;
    try {
      uploadResponse = await fetch(policy.url, {
        method: "POST",
        body: formData,
        credentials: "omit",
        cache: "no-store",
        redirect: "error"
      });
    } catch {
      throw new Error("Не удалось загрузить фото в Yandex Object Storage. Проверьте соединение и CORS.");
    }
    if (!uploadResponse.ok) {
      throw new Error("Object Storage отклонил загрузку фотографии.");
    }

    setStatus(status, "Проверяем загруженный файл…");
    await apiRequest("/api/v1/products/photo", {
      method: "POST",
      body: { productId, key: policy.objectKey }
    });
    setStatus(status, "Фото сохранено в Yandex Object Storage.", "success");
  } finally {
    control.disabled = false;
  }
}

function renderProducts() {
  placeholderPage.classList.remove("placeholder-panel");
  placeholderPage.replaceChildren();
  const heading = createElement("div", "section-heading");
  const title = createElement("div");
  title.append(
    createElement("h2", "", "Каталог товаров"),
    createElement("p", "", "Новые товары сохраняются отдельно от старого приложения.")
  );
  heading.append(title, createElement("span", "record-count", String(state.products.length)));
  placeholderPage.append(heading);

  if (state.session?.role === "admin") {
    const form = createElement("form", "inline-create-form product-form");
    const sku = createInput({ name: "sku", placeholder: "Артикул (необязательно)", maxLength: 64 });
    const name = createInput({ name: "name", placeholder: "Название товара", required: true, maxLength: 160 });
    const category = createInput({ name: "category", placeholder: "Категория", maxLength: 80, value: "Без категории" });
    const unit = createInput({ name: "unit", placeholder: "Единица измерения", maxLength: 16, value: "шт" });
    const price = createInput({ name: "price", type: "number", placeholder: "0,00", required: true });
    price.min = "0";
    price.step = "0.01";
    const description = createElement("textarea", "form-input");
    description.name = "description";
    description.placeholder = "Описание";
    description.maxLength = 1000;
    description.rows = 2;
    const status = createElement("p", "inline-status");
    const submit = createActionButton("Сохранить товар");
    form.append(
      createField("Артикул", sku),
      createField("Название", name),
      createField("Категория", category),
      createField("Единица", unit),
      createField("Цена, ₽", price),
      createField("Описание", description),
      submit,
      status
    );
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const priceKopecks = parseKopecks(price.value);
      if (priceKopecks === null) {
        setStatus(status, "Цена должна быть неотрицательной и указана с точностью до копеек.", "error");
        return;
      }
      submit.disabled = true;
      setStatus(status, "Сохраняем товар…");
      try {
        await apiRequest("/api/v1/products", {
          method: "POST",
          body: {
            sku: sku.value.trim(),
            name: name.value.trim(),
            category: category.value.trim() || "Без категории",
            unit: unit.value.trim() || "шт",
            description: description.value.trim(),
            priceKopecks
          }
        });
        state.products = (await apiRequest("/api/v1/products")).products || [];
        renderCurrentPage();
      } catch (error) {
        setStatus(status, error.message || "Не удалось сохранить товар.", "error");
      } finally {
        submit.disabled = false;
      }
    });
    placeholderPage.append(form);
  }

  const list = createElement("div", "record-list product-list");
  for (const product of state.products) {
    const card = createElement("article", "record-card product-record");
    const copy = createElement("div", "product-copy");
    const amount = (product.priceKopecks / 100).toLocaleString("ru-RU", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    copy.append(
      createElement("strong", "", product.name),
      createElement("span", "record-meta", [product.sku, product.category, product.unit].filter(Boolean).join(" · ")),
      createElement("b", "record-price", `${amount} ₽`)
    );
    if (product.photoKey && state.productPhotoUrls[product.photoKey]) {
      const image = createElement("img", "product-photo");
      image.src = state.productPhotoUrls[product.photoKey];
      image.alt = product.name;
      image.loading = "lazy";
      image.referrerPolicy = "no-referrer";
      card.append(image);
    }
    card.append(copy);

    if (state.session?.role === "admin") {
      const photoForm = createElement("div", "product-photo-controls");
      const fileInput = createElement("input", "product-photo-input");
      fileInput.type = "file";
      fileInput.accept = "image/jpeg,image/png,image/webp";
      fileInput.setAttribute("aria-label", `Фотография товара ${product.name}`);
      const uploadStatus = createElement("span", "inline-status");
      fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try {
          await uploadProductPhoto(product.id, file, uploadStatus, fileInput);
          state.products = (await apiRequest("/api/v1/products")).products || [];
          await loadProductPhotoUrls(state.products);
          renderCurrentPage();
        } catch (error) {
          setStatus(uploadStatus, error.message || "Не удалось сохранить фото.", "error");
        } finally {
          fileInput.value = "";
        }
      });
      photoForm.append(
        createElement("span", "field-label", product.photoKey ? "Заменить фото" : "Добавить фото"),
        fileInput,
        uploadStatus
      );
      card.append(photoForm);
    }
    list.append(card);
  }
  if (!state.products.length) list.append(createElement("p", "empty-copy", "Каталог пока пуст. Здесь появятся только товары, добавленные в новую систему."));
  placeholderPage.append(list);
}

function formatKopecks(amount, currency = "RUB") {
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(amount || 0) / 100);
}

function renderSales() {
  placeholderPage.classList.remove("placeholder-panel");
  placeholderPage.replaceChildren();

  const heading = createElement("div", "section-heading");
  const title = createElement("div");
  title.append(
    createElement("h2", "", "Новая продажа"),
    createElement("p", "", "Соберите чек из нескольких товаров. Оплата и списание сохраняются одной транзакцией.")
  );
  heading.append(title);
  placeholderPage.append(heading);

  const form = createElement("form", "inline-create-form sale-form");
  const storeSelect = createElement("select", "form-input");
  for (const store of state.workspace?.stores || []) {
    const option = createElement("option", "", store.name);
    option.value = store.id;
    storeSelect.append(option);
  }
  storeSelect.value = state.selectedStoreId;

  const stockByProduct = new Map(state.stock.map((item) => [item.productId, item]));
  const productById = new Map(state.products.map((product) => [product.id, product]));
  const cart = new Map();

  const productSelect = createElement("select", "form-input");
  productSelect.id = "sale-product-select";
  for (const product of state.products) {
    const stock = Number(stockByProduct.get(product.id)?.quantity ?? 0);
    const label = product.name + " · " + formatKopecks(product.priceKopecks) +
      " · остаток " + stock;
    const option = createElement("option", "", label);
    option.value = product.id;
    option.disabled = stock < 1;
    productSelect.append(option);
  }

  const addQuantity = createInput({ name: "quantity", type: "number", value: "1", required: true });
  addQuantity.min = "1";
  addQuantity.step = "1";
  addQuantity.max = String(stockByProduct.get(productSelect.value)?.quantity ?? 0);

  const addButton = createActionButton("Добавить товар");
  addButton.type = "button";

  const cartPanel = createElement("section", "sale-cart");
  const cartHeading = createElement("div", "sale-cart-heading");
  cartHeading.append(
    createElement("h3", "", "Товары в чеке"),
    createElement("span", "record-count", "0")
  );
  const cartLines = createElement("div", "sale-cart-lines");
  const cartEmpty = createElement("p", "empty-copy", "Добавьте товары — они появятся здесь.");
  cartPanel.append(cartHeading, cartLines, cartEmpty);

  const discountInput = createInput({
    name: "discount",
    type: "number",
    value: "0.00",
    placeholder: "0.00"
  });
  discountInput.min = "0";
  discountInput.step = "0.01";

  const paymentMethods = [
    ["cash_check", "Наличные с чеком"],
    ["cash_no_check", "Наличные без чека"],
    ["card", "Карта"],
    ["sbp", "СБП"],
    ["transfer", "Перевод"]
  ];
  function makePaymentMethodSelect(name) {
    const select = createElement("select", "form-input");
    select.name = name;
    for (const [value, label] of paymentMethods) {
      const option = createElement("option", "", label);
      option.value = value;
      select.append(option);
    }
    return select;
  }

  const paymentMethod = createElement("select", "form-input");
  for (const [value, label] of [...paymentMethods, ["split", "Раздельная оплата"]]) {
    const option = createElement("option", "", label);
    option.value = value;
    paymentMethod.append(option);
  }

  const splitPanel = createElement("section", "sale-split-payments");
  splitPanel.hidden = true;
  splitPanel.append(createElement("h3", "", "Разделить сумму между двумя способами оплаты"));
  const splitMethod1 = makePaymentMethodSelect("paymentMethod1");
  const splitMethod2 = makePaymentMethodSelect("paymentMethod2");
  const splitAmount1 = createInput({
    name: "paymentAmount1", type: "number", value: "", placeholder: "Сумма, ₽", required: false
  });
  const splitAmount2 = createInput({
    name: "paymentAmount2", type: "number", value: "", placeholder: "Сумма, ₽", required: false
  });
  for (const input of [splitAmount1, splitAmount2]) {
    input.min = "0.01";
    input.step = "0.01";
  }
  const splitSummary = createElement("p", "sale-split-summary", "Укажите обе части оплаты.");
  splitPanel.append(
    createField("Первый способ", splitMethod1),
    createField("Сумма первой части, ₽", splitAmount1),
    createField("Второй способ", splitMethod2),
    createField("Сумма второй части, ₽", splitAmount2),
    splitSummary
  );
  let splitAmountsTouched = false;

  const subtotalLabel = createElement("div", "sale-subtotal", "Сумма товаров: —");
  const totalLabel = createElement("div", "sale-total", "К оплате: —");
  const status = createElement("p", "inline-status");
  const submit = createActionButton("Провести продажу");

  function getTotals() {
    const items = [...cart.values()];
    const subtotal = items.reduce((sum, item) => {
      const product = productById.get(item.productId);
      return sum + Number(product?.priceKopecks || 0) * item.quantity;
    }, 0);
    const discount = parseKopecks(discountInput.value);
    const valid = Number.isSafeInteger(subtotal) &&
      Number.isSafeInteger(discount) &&
      discount <= subtotal &&
      subtotal - discount > 0;
    return { items, subtotal, discount, total: valid ? subtotal - discount : null, valid };
  }

  function inputRublesFromKopecks(value) {
    return (value / 100).toFixed(2);
  }

  function getPaymentLines(totalKopecks) {
    if (!Number.isSafeInteger(totalKopecks) || totalKopecks <= 0) return null;
    if (paymentMethod.value !== "split") {
      return [{ paymentMethod: paymentMethod.value, amountKopecks: totalKopecks }];
    }
    const firstAmount = parseKopecks(splitAmount1.value);
    const secondAmount = parseKopecks(splitAmount2.value);
    if (!Number.isSafeInteger(firstAmount) || firstAmount <= 0 ||
        !Number.isSafeInteger(secondAmount) || secondAmount <= 0 ||
        firstAmount + secondAmount !== totalKopecks) {
      return null;
    }
    return [
      { paymentMethod: splitMethod1.value, amountKopecks: firstAmount },
      { paymentMethod: splitMethod2.value, amountKopecks: secondAmount }
    ];
  }

  function updateTotals() {
    const totals = getTotals();
    splitPanel.hidden = paymentMethod.value !== "split";
    if (paymentMethod.value === "split" && !splitAmountsTouched && totals.total !== null) {
      const firstAmount = Math.floor(totals.total / 2);
      splitAmount1.value = inputRublesFromKopecks(firstAmount);
      splitAmount2.value = inputRublesFromKopecks(totals.total - firstAmount);
    }
    const payments = totals.total === null ? null : getPaymentLines(totals.total);
    subtotalLabel.textContent = "Сумма товаров: " + formatKopecks(totals.subtotal);
    if (totals.items.length === 0) {
      totalLabel.textContent = "К оплате: —";
    } else if (totals.discount === null || totals.discount > totals.subtotal) {
      totalLabel.textContent = "Проверьте размер скидки";
    } else if (totals.total === null) {
      totalLabel.textContent = "Итоговая сумма должна быть больше нуля";
    } else {
      totalLabel.textContent = "К оплате: " + formatKopecks(totals.total);
    }
    if (paymentMethod.value === "split") {
      splitSummary.textContent = payments
        ? "Части оплаты совпадают с суммой чека."
        : "Сумма двух частей должна точно совпадать с итогом чека.";
      splitSummary.classList.toggle("error", !payments);
      splitSummary.classList.toggle("success", !!payments);
    }
    cartHeading.lastElementChild.textContent = String(totals.items.length);
    submit.disabled = totals.items.length === 0 || !totals.valid || !payments;
  }

  function renderCart() {
    cartLines.replaceChildren();
    cartEmpty.hidden = cart.size > 0;
    for (const item of cart.values()) {
      const product = productById.get(item.productId);
      if (!product) continue;
      const available = Number(stockByProduct.get(item.productId)?.quantity ?? 0);
      const row = createElement("article", "sale-cart-line");
      const copy = createElement("div", "sale-cart-copy");
      copy.append(
        createElement("strong", "", product.name),
        createElement("span", "record-meta",
          formatKopecks(product.priceKopecks) + " за единицу · доступно " + available)
      );
      const controls = createElement("div", "sale-line-controls");
      const quantity = createInput({
        name: "cart-quantity-" + item.productId,
        type: "number",
        value: String(item.quantity),
        required: true
      });
      quantity.min = "1";
      quantity.step = "1";
      quantity.max = String(available);
      quantity.setAttribute("aria-label", "Количество: " + product.name);
      quantity.addEventListener("change", () => {
        const next = Number(quantity.value);
        if (!Number.isSafeInteger(next) || next < 1 || next > available) {
          setStatus(status, "Количество для «" + product.name + "» должно быть от 1 до " + available + ".", "error");
          quantity.value = String(item.quantity);
          return;
        }
        item.quantity = next;
        setStatus(status, "");
        renderCart();
      });
      const remove = createElement("button", "sale-remove", "Убрать");
      remove.type = "button";
      remove.addEventListener("click", () => {
        cart.delete(item.productId);
        setStatus(status, "");
        renderCart();
      });
      controls.append(quantity, remove);
      row.append(copy, controls);
      cartLines.append(row);
    }
    updateTotals();
  }

  productSelect.addEventListener("change", () => {
    addQuantity.max = String(stockByProduct.get(productSelect.value)?.quantity ?? 0);
  });

  addButton.addEventListener("click", () => {
    const product = productById.get(productSelect.value);
    const quantity = Number(addQuantity.value);
    const available = Number(stockByProduct.get(productSelect.value)?.quantity ?? 0);
    const alreadyInCart = cart.get(productSelect.value)?.quantity ?? 0;
    if (!product || !Number.isSafeInteger(quantity) || quantity < 1 ||
        alreadyInCart + quantity > available) {
      setStatus(status, "Проверьте товар и количество: доступно " + Math.max(0, available - alreadyInCart) + ".", "error");
      return;
    }
    cart.set(product.id, {
      productId: product.id,
      quantity: alreadyInCart + quantity
    });
    addQuantity.value = "1";
    setStatus(status, "");
    renderCart();
  });

  discountInput.addEventListener("input", updateTotals);
  paymentMethod.addEventListener("change", () => {
    if (paymentMethod.value === "split") splitAmountsTouched = false;
    updateTotals();
  });
  for (const input of [splitAmount1, splitAmount2]) {
    input.addEventListener("input", () => {
      splitAmountsTouched = true;
      updateTotals();
    });
  }
  storeSelect.addEventListener("change", async () => {
    state.selectedStoreId = storeSelect.value;
    await renderCurrentPage();
  });

  form.append(
    createField("Магазин", storeSelect),
    createField("Добавить товар", productSelect),
    createField("Количество", addQuantity),
    addButton,
    cartPanel,
    createField("Скидка, ₽", discountInput),
    createField("Способ оплаты", paymentMethod),
    splitPanel,
    subtotalLabel,
    totalLabel,
    submit,
    status
  );
  renderCart();

  if (!state.products.length) {
    setStatus(status, "Сначала добавьте товары в каталог.");
    submit.disabled = true;
    addButton.disabled = true;
  } else if (!state.stock.some((item) => Number(item.quantity) > 0)) {
    setStatus(status, "На складе пока нет товаров. Сначала внесите начальные остатки.");
    submit.disabled = true;
    addButton.disabled = true;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const totals = getTotals();
    const payments = totals.total === null ? null : getPaymentLines(totals.total);
    if (!totals.items.length || !totals.valid || !payments ||
        totals.items.some((item) => {
          const available = Number(stockByProduct.get(item.productId)?.quantity ?? 0);
          return !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > available;
        })) {
      setStatus(status, paymentMethod.value === "split"
        ? "Проверьте товары, остатки и суммы двух способов оплаты."
        : "Проверьте товары, количество, остатки и скидку.", "error");
      return;
    }
    if (typeof crypto?.randomUUID !== "function") {
      setStatus(status, "Браузер не поддерживает безопасный ID продажи.", "error");
      return;
    }

    submit.disabled = true;
    addButton.disabled = true;
    setStatus(status, "Проводим продажу…");
    try {
      await apiRequest("/api/v1/sales", {
        method: "POST",
        body: {
          saleId: crypto.randomUUID(),
          storeId: storeSelect.value,
          items: totals.items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity
          })),
          discountKopecks: totals.discount,
          payments
        }
      });
      await renderCurrentPage();
    } catch (error) {
      setStatus(status, error.message || "Не удалось провести продажу.", "error");
    } finally {
      submit.disabled = false;
      addButton.disabled = false;
    }
  });

  placeholderPage.append(form);

  const historyHeading = createElement("div", "section-heading sale-history-heading");
  historyHeading.append(createElement("h2", "", "Последние продажи"));
  placeholderPage.append(historyHeading);


  const salesList = createElement("div", "record-list sales-list");
  for (const sale of state.sales) {
    const card = createElement("article", "record-card sale-record");
    const info = createElement("div");
    const statusLabel = sale.status === "returned"
      ? "Чек возвращён полностью"
      : (sale.status === "partially_returned"
        ? "Есть частичный возврат"
        : (sale.status === "paid" ? "Оплачен" : sale.status));
    info.append(
      createElement("strong", "", "Чек " + sale.id.slice(0, 8)),
      createElement("span", "record-meta", sale.createdAt
        ? new Date(sale.createdAt).toLocaleString("ru-RU")
        : "Дата сохранения"),
      createElement("span", "record-meta", statusLabel)
    );
    card.append(info,
      createElement("b", "record-price", formatKopecks(sale.totalKopecks, sale.currency))
    );

    const saleItems = Array.isArray(sale.items) ? sale.items : [];
    const returnInputs = [];
    if (saleItems.length) {
      const itemsPanel = createElement("div", "sale-return-items");
      for (const item of saleItems) {
        const row = createElement("div", "sale-return-item");
        const copy = createElement("div", "sale-return-item-copy");
        copy.append(
          createElement("strong", "", item.productName),
          createElement("span", "record-meta",
            "Продано: " + item.quantity +
            " · Возвращено: " + item.returnedQuantity +
            " · Осталось: " + item.remainingQuantity)
        );
        const quantity = createInput({
          name: "return-quantity-" + item.productId,
          type: "number",
          value: "0",
          required: false
        });
        quantity.min = "0";
        quantity.max = String(item.remainingQuantity);
        quantity.step = "1";
        quantity.setAttribute("aria-label", "Количество к возврату: " + item.productName);
        quantity.disabled = Number(item.remainingQuantity) < 1 ||
          !["paid", "partially_returned"].includes(sale.status);
        returnInputs.push({ item, input: quantity });
        row.append(copy, quantity);
        itemsPanel.append(row);
      }
      card.append(itemsPanel);
    }

    const canReturn = ["paid", "partially_returned"].includes(sale.status) &&
      saleItems.some((item) => Number(item.remainingQuantity) > 0);
    const canCancel = Boolean(sale.returnId) &&
      ["partially_returned", "returned"].includes(sale.status);
    if (canReturn || canCancel) {
      const actions = createElement("div", "sale-record-actions");

      async function submitReturn(items, button) {
        if (typeof crypto?.randomUUID !== "function") {
          setStatus(status, "Браузер не поддерживает безопасный ID возврата.", "error");
          return;
        }
        if (!items.length || items.some((item) =>
          !Number.isSafeInteger(item.quantity) || item.quantity < 1)) {
          setStatus(status, "Выберите хотя бы одно количество для возврата.", "error");
          return;
        }
        button.disabled = true;
        setStatus(status, "Оформляем возврат выбранных товаров…");
        try {
          await apiRequest("/api/v1/sales/returns", {
            method: "POST",
            body: {
              returnId: crypto.randomUUID(),
              saleId: sale.id,
              storeId: storeSelect.value,
              items,
              reason: "Частичный возврат чека"
            }
          });
          await renderCurrentPage();
        } catch (error) {
          setStatus(status, error.message || "Не удалось выполнить возврат.", "error");
          button.disabled = false;
        }
      }

      if (canReturn) {
        const selectedButton = createElement("button", "sale-return-button", "Вернуть выбранное");
        selectedButton.type = "button";
        selectedButton.addEventListener("click", async () => {
          const items = returnInputs.map(({ item, input }) => ({
            productId: item.productId,
            quantity: Number(input.value)
          })).filter((item) => item.quantity > 0);
          await submitReturn(items, selectedButton);
        });
        actions.append(selectedButton);

        const allButton = createElement("button", "sale-return-button sale-return-all", "Вернуть всё оставшееся");
        allButton.type = "button";
        allButton.addEventListener("click", async () => {
          const items = saleItems.filter((item) => Number(item.remainingQuantity) > 0)
            .map((item) => ({
              productId: item.productId,
              quantity: Number(item.remainingQuantity)
            }));
          await submitReturn(items, allButton);
        });
        actions.append(allButton);
      }

      if (canCancel) {
        const cancelButton = createElement("button", "sale-return-button sale-return-cancel", "Отменить последний возврат");
        cancelButton.type = "button";
        cancelButton.addEventListener("click", async () => {
          cancelButton.disabled = true;
          setStatus(status, "Отменяем последний возврат…");
          try {
            await apiRequest("/api/v1/sales/returns/cancel", {
              method: "POST",
              body: { returnId: sale.returnId, storeId: storeSelect.value }
            });
            await renderCurrentPage();
          } catch (error) {
            setStatus(status, error.message || "Не удалось отменить возврат.", "error");
            cancelButton.disabled = false;
          }
        });
        actions.append(cancelButton);
      }
      card.append(actions);
    }
    salesList.append(card);
  }
  if (!state.sales.length) {
    salesList.append(createElement("p", "empty-copy", "Продаж пока нет. Первый чек появится здесь после успешного проведения."));
  }
  placeholderPage.append(salesList);
}
function renderFinance() {
  placeholderPage.classList.remove("placeholder-panel");
  placeholderPage.replaceChildren();

  const heading = createElement("div", "section-heading");
  const title = createElement("div");
  title.append(
    createElement("h2", "", "Финансы и касса"),
    createElement("p", "", "Кассовый остаток считается по журналу наличных операций. Расходы по карте и переводу не меняют кассу.")
  );
  heading.append(title);
  placeholderPage.append(heading);

  const storeSelect = createElement("select", "form-input");
  for (const store of state.workspace?.stores || []) {
    const option = createElement("option", "", store.name);
    option.value = store.id;
    storeSelect.append(option);
  }
  storeSelect.value = state.selectedStoreId;

  const storeField = createElement("label", "form-field finance-store-filter");
  storeField.append(createElement("span", "field-label", "Магазин"), storeSelect);
  placeholderPage.append(storeField);
  storeSelect.addEventListener("change", async () => {
    state.selectedStoreId = storeSelect.value;
    await renderCurrentPage();
  });

  const summary = createElement("section", "finance-summary");
  summary.append(
    createElement("span", "finance-summary-label", "ОСТАТОК НАЛИЧНЫХ"),
    createElement("strong", "finance-summary-value",
      formatKopecks(state.finance?.cashBalanceKopecks || 0, state.finance?.currency || "RUB")),
    createElement("small", "", "Только наличные платежи по продажам и расходы, оплаченные из кассы.")
  );
  placeholderPage.append(summary);

  const expensesHeading = createElement("div", "section-heading expense-list-heading");
  expensesHeading.append(createElement("h2", "", "Последние расходы"));
  placeholderPage.append(expensesHeading);

  const list = createElement("div", "record-list expenses-list");
  for (const expense of state.finance?.expenses || []) {
    const card = createElement("article", "record-card expense-record");
    const info = createElement("div");
    info.append(
      createElement("strong", "", expense.category),
      createElement("span", "record-meta", [
        expense.paymentMethod === "cash" ? "Наличные"
          : expense.paymentMethod === "card" ? "Карта" : "Перевод",
        expense.note
      ].filter(Boolean).join(" · "))
    );
    card.append(
      info,
      createElement("b", "record-price", formatKopecks(expense.amountKopecks, expense.currency))
    );
    list.append(card);
  }
  if (!(state.finance?.expenses || []).length) {
    list.append(createElement("p", "empty-copy", "В новой системе пока нет расходов."));
  }
  placeholderPage.append(list);

  if (state.session?.role === "admin") {
    const form = createElement("form", "inline-create-form expense-form");
    const category = createInput({ name: "category", placeholder: "Например, аренда", required: true, maxLength: 80 });
    const amount = createInput({ name: "amount", type: "number", placeholder: "0,00", required: true });
    amount.min = "0.01";
    amount.step = "0.01";
    const method = createElement("select", "form-input");
    for (const [value, label] of [
      ["cash", "Наличные"],
      ["card", "Банковская карта"],
      ["transfer", "Перевод"]
    ]) {
      const option = createElement("option", "", label);
      option.value = value;
      method.append(option);
    }
    const note = createInput({ name: "note", placeholder: "Комментарий (необязательно)", maxLength: 500 });
    const status = createElement("p", "inline-status");
    const submit = createActionButton("Сохранить расход");
    form.append(
      createField("Категория", category),
      createField("Сумма, ₽", amount),
      createField("Оплата", method),
      createField("Комментарий", note),
      submit,
      status
    );
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const amountKopecks = parseKopecks(amount.value);
      if (amountKopecks === null || amountKopecks < 1) {
        setStatus(status, "Укажите положительную сумму с точностью до копеек.", "error");
        return;
      }
      if (typeof crypto?.randomUUID !== "function") {
        setStatus(status, "Браузер не поддерживает безопасный ID расхода.", "error");
        return;
      }
      submit.disabled = true;
      setStatus(status, "Сохраняем расход…");
      try {
        await apiRequest("/api/v1/expenses", {
          method: "POST",
          body: {
            expenseId: crypto.randomUUID(),
            storeId: storeSelect.value,
            category: category.value.trim(),
            amountKopecks,
            paymentMethod: method.value,
            note: note.value.trim()
          }
        });
        await renderCurrentPage();
      } catch (error) {
        setStatus(status, error.message || "Не удалось сохранить расход.", "error");
      } finally {
        submit.disabled = false;
      }
    });
    placeholderPage.append(form);
  }
}


function formatShiftDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit"
  }).format(date);
}

function formatShiftUser(userId) {
  const id = String(userId || "");
  if (id && id === String(state.session?.id || "")) {
    return "Вы · " + (state.session?.displayName || "текущий сотрудник");
  }
  const user = (state.users || []).find((item) => String(item.id) === id);
  return user?.displayName || id || "Неизвестный сотрудник";
}

function shiftMovementLabel(type) {
  const labels = {
    sale_payment: "Наличные продажи",
    sale_return: "Возвраты",
    sale_return_cancel: "Отмены возвратов",
    expense_payment: "Наличные расходы",
    cash_collection: "Инкассация",
    cash_adjustment: "Корректировки",
    opening_balance: "Начальный остаток"
  };
  return labels[type] || type;
}

function renderCashReport(report, titleText = "Отчёт по смене") {
  const panel = createElement("section", "cash-report-panel");
  const heading = createElement("div", "cash-report-heading");
  const title = createElement("div");
  title.append(
    createElement("h3", "", titleText),
    createElement("span", "record-meta", "Смена · " + formatShiftDate(report.openedAt))
  );
  const close = createElement("button", "cash-report-close", "Скрыть");
  close.type = "button";
  close.addEventListener("click", () => {
    state.shiftReport = null;
    renderCashRegister();
  });
  heading.append(title, close);
  panel.append(heading);

  const stats = createElement("div", "cash-report-stats");
  const rows = [
    ["Факт при открытии", report.openingCashKopecks],
    ["Ожидалось при открытии", report.openingExpectedCashKopecks],
    ["Расхождение при открытии", report.openingVarianceKopecks],
    ["Ожидается сейчас / при закрытии", report.expectedCashKopecks]
  ];
  if (report.status === "closed") {
    rows.splice(3, 0, ["Факт при закрытии", report.closingCashKopecks]);
    rows.push(["Расхождение при закрытии", report.varianceKopecks]);
  }
  for (const [label, value] of rows) {
    const item = createElement("div", "cash-report-stat");
    item.append(
      createElement("span", "", label),
      createElement("strong", "", formatKopecks(value, state.workspace?.organization?.currency || "RUB"))
    );
    stats.append(item);
  }
  panel.append(stats);

  const movementHeading = createElement("h4", "cash-movements-heading", "Движение наличных за смену");
  panel.append(movementHeading);
  const list = createElement("div", "cash-movement-list");
  for (const movement of report.cashMovements || []) {
    const row = createElement("div", "cash-movement-row");
    const amount = Number(movement.amountKopecks || 0);
    row.append(
      createElement("span", "", shiftMovementLabel(movement.entryType)),
      createElement("strong", amount < 0 ? "cash-movement-negative" : "cash-movement-positive",
        formatKopecks(amount, state.workspace?.organization?.currency || "RUB"))
    );
    list.append(row);
  }
  if (!(report.cashMovements || []).length) {
    list.append(createElement("p", "empty-copy", "За эту смену пока нет движений наличных."));
  }
  panel.append(list);
  const footer = createElement("div", "cash-report-total");
  footer.append(
    createElement("span", "", "Итого движение кассы"),
    createElement("strong", "", formatKopecks(
      report.cashMovementTotalKopecks || 0,
      state.workspace?.organization?.currency || "RUB"
    ))
  );
  panel.append(footer);
  return panel;
}

function renderCashRegister() {
  placeholderPage.classList.remove("placeholder-panel");
  placeholderPage.replaceChildren();

  const heading = createElement("div", "section-heading");
  const title = createElement("div");
  title.append(
    createElement("h2", "", "Касса и смены"),
    createElement("p", "", "Пересчитайте наличность при открытии и закрытии. Система покажет ожидаемый остаток и расхождение.")
  );
  heading.append(title);
  placeholderPage.append(heading);

  const stores = state.workspace?.stores || [];
  if (!stores.length) {
    placeholderPage.append(createElement("p", "empty-copy", "Для аккаунта пока не назначен магазин."));
    return;
  }

  const storeSelect = createElement("select", "form-input");
  for (const store of stores) {
    const option = createElement("option", "", store.name);
    option.value = store.id;
    storeSelect.append(option);
  }
  storeSelect.value = state.selectedStoreId;
  const storeField = createElement("label", "form-field cash-store-filter");
  storeField.append(createElement("span", "field-label", "Магазин"), storeSelect);
  placeholderPage.append(storeField);

  storeSelect.disabled = state.session?.role === "seller" || stores.length < 2;
  storeSelect.addEventListener("change", async () => {
    state.selectedStoreId = storeSelect.value;
    state.shifts = [];
    state.shiftReport = null;
    await renderCurrentPage();
  });

  const selectedStore = stores.find((store) => store.id === state.selectedStoreId);
  const storeName = selectedStore?.name || "Магазин";
  const openShift = state.shifts.find((shift) => shift.status === "open") || null;
  const currency = state.workspace?.organization?.currency || "RUB";

  const currentPanel = createElement("section", "cash-current-panel");
  const currentHeading = createElement("div", "cash-panel-heading");
  currentHeading.append(
    createElement("div", "cash-state-indicator" + (openShift ? " is-open" : ""), ""),
    createElement("div", "cash-current-title", openShift ? "Смена открыта" : "Смена не открыта")
  );
  currentPanel.append(currentHeading);

  if (openShift) {
    const currentReport = state.shiftReport?.id === openShift.id ? state.shiftReport : null;
    const info = createElement("div", "cash-current-meta");
    info.append(
      createElement("span", "", storeName + " · " + formatShiftDate(openShift.openedAt)),
      createElement("span", "", "Открыл: " + formatShiftUser(openShift.openedBy))
    );
    currentPanel.append(info);

    const values = createElement("div", "cash-current-values");
    const expected = currentReport?.expectedCashKopecks;
    const valueRows = [
      ["Факт при открытии", openShift.openingCashKopecks],
      ["Учётный остаток при открытии", openShift.openingExpectedCashKopecks],
      ["Расхождение при открытии", openShift.openingVarianceKopecks]
    ];
    if (expected !== undefined) valueRows.push(["Ожидается сейчас", expected]);
    for (const [label, value] of valueRows) {
      const item = createElement("div", "cash-current-value");
      item.append(
        createElement("span", "", label),
        createElement("strong", "", formatKopecks(value, currency))
      );
      values.append(item);
    }
    currentPanel.append(values);

    const closeForm = createElement("form", "cash-operation-form");
    const amount = createInput({
      name: "closingCash",
      type: "number",
      placeholder: "0,00",
      required: true
    });
    amount.min = "0";
    amount.step = "0.01";
    const note = createInput({
      name: "note", placeholder: "Комментарий (необязательно)", maxLength: 500
    });
    const status = createElement("p", "inline-status");
    const submit = createActionButton("Закрыть смену", "cash-close-button");
    closeForm.append(
      createField("Пересчитано в кассе, ₽", amount, "Укажите фактическую сумму наличных на момент закрытия."),
      createField("Комментарий", note),
      submit,
      status
    );
    closeForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const closingCashKopecks = parseKopecks(amount.value);
      if (closingCashKopecks === null) {
        setStatus(status, "Укажите корректную сумму с точностью до копеек.", "error");
        return;
      }
      submit.disabled = true;
      setStatus(status, "Закрываем смену…");
      try {
        await apiRequest("/api/v1/shifts/close", {
          method: "POST",
          body: {
            shiftId: openShift.id,
            storeId: state.selectedStoreId,
            closingCashKopecks,
            note: note.value.trim()
          }
        });
        state.shiftReport = null;
        await renderCurrentPage();
      } catch (error) {
        setStatus(status, error.message || "Не удалось закрыть смену.", "error");
        submit.disabled = false;
      }
    });
    currentPanel.append(closeForm);
    if (currentReport) {
      currentPanel.append(renderCashReport(currentReport, "Текущая сверка"));
    } else {
      const reportButton = createElement("button", "cash-report-button", "Обновить сверку");
      reportButton.type = "button";
      reportButton.addEventListener("click", async () => {
        reportButton.disabled = true;
        try {
          state.shiftReport = await apiRequest(
            "/api/v1/shifts/report?storeId=" + encodeURIComponent(state.selectedStoreId) +
            "&shiftId=" + encodeURIComponent(openShift.id)
          );
          renderCashRegister();
        } catch (error) {
          setStatus(currentPanel, error.message || "Не удалось загрузить сверку.", "error");
        } finally {
          reportButton.disabled = false;
        }
      });
      currentPanel.append(reportButton);
    }
  } else {
    const openForm = createElement("form", "cash-operation-form");
    const amount = createInput({
      name: "openingCash", type: "number", placeholder: "0,00", required: true
    });
    amount.min = "0";
    amount.step = "0.01";
    const note = createInput({
      name: "note", placeholder: "Комментарий (необязательно)", maxLength: 500
    });
    const status = createElement("p", "inline-status");
    const submit = createActionButton("Открыть смену", "cash-open-button");
    openForm.append(
      createField("Пересчитано в кассе, ₽", amount, "Введите фактический остаток наличных перед началом работы."),
      createField("Комментарий", note),
      submit,
      status
    );
    openForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const openingCashKopecks = parseKopecks(amount.value);
      if (openingCashKopecks === null) {
        setStatus(status, "Укажите корректную сумму с точностью до копеек.", "error");
        return;
      }
      if (typeof crypto?.randomUUID !== "function") {
        setStatus(status, "Браузер не поддерживает безопасную генерацию ID смены.", "error");
        return;
      }
      submit.disabled = true;
      setStatus(status, "Открываем смену…");
      try {
        await apiRequest("/api/v1/shifts/open", {
          method: "POST",
          body: {
            shiftId: crypto.randomUUID(),
            storeId: state.selectedStoreId,
            openingCashKopecks,
            note: note.value.trim()
          }
        });
        state.shiftReport = null;
        await renderCurrentPage();
      } catch (error) {
        setStatus(status, error.message || "Не удалось открыть смену.", "error");
        submit.disabled = false;
      }
    });
    currentPanel.append(openForm);
  }
  placeholderPage.append(currentPanel);

  const historyHeading = createElement("div", "section-heading cash-history-heading");
  historyHeading.append(
    createElement("h2", "", "История смен"),
    createElement("span", "record-count", String(state.shifts.length))
  );
  placeholderPage.append(historyHeading);

  const history = createElement("div", "record-list cash-history-list");
  for (const shift of state.shifts) {
    const card = createElement("article", "record-card cash-history-card");
    const info = createElement("div", "cash-history-info");
    const statusLabel = shift.status === "open" ? "Открыта" : "Закрыта";
    info.append(
      createElement("strong", "", statusLabel + " · " + formatShiftDate(shift.openedAt)),
      createElement("span", "record-meta", [
        "Открыл: " + formatShiftUser(shift.openedBy),
        shift.closedAt ? "Закрыл: " + formatShiftUser(shift.closedBy) + " · " + formatShiftDate(shift.closedAt) : ""
      ].filter(Boolean).join(" · ")),
      createElement("span", "record-meta", "Открытие: " + formatKopecks(shift.openingCashKopecks, currency) +
        " · Отклонение: " + formatKopecks(shift.openingVarianceKopecks, currency)),
      shift.status === "closed"
        ? createElement("span", "record-meta", "Закрытие: " + formatKopecks(shift.closingCashKopecks, currency) +
          " · Расхождение: " + formatKopecks(shift.varianceKopecks, currency))
        : createElement("span", "record-meta", "Смена ещё активна")
    );
    const actions = createElement("div", "cash-history-actions");
    const reportButton = createElement("button", "cash-report-button", "Отчёт");
    reportButton.type = "button";
    reportButton.addEventListener("click", async () => {
      reportButton.disabled = true;
      try {
        state.shiftReport = await apiRequest(
          "/api/v1/shifts/report?storeId=" + encodeURIComponent(state.selectedStoreId) +
          "&shiftId=" + encodeURIComponent(shift.id)
        );
        renderCashRegister();
      } catch (error) {
        setStatus(card, error.message || "Не удалось загрузить отчёт.", "error");
      } finally {
        reportButton.disabled = false;
      }
    });
    actions.append(reportButton);
    card.append(info, actions);
    history.append(card);
  }
  if (!state.shifts.length) {
    history.append(createElement("p", "empty-copy", "История смен пока пуста. Откройте первую смену выше."));
  }
  placeholderPage.append(history);

  if (state.shiftReport && (!openShift || state.shiftReport.id !== openShift.id)) {
    placeholderPage.append(renderCashReport(state.shiftReport));
  }
}

function renderStock() {
  placeholderPage.classList.remove("placeholder-panel");
  placeholderPage.replaceChildren();

  const heading = createElement("div", "section-heading");
  const title = createElement("div");
  title.append(
    createElement("h2", "", "Остатки по магазину"),
    createElement("p", "", "Корректировки отражаются в журнале движений и пересчитывают остаток атомарно.")
  );
  heading.append(title);
  placeholderPage.append(heading);

  const storeSelect = createElement("select", "form-input");
  for (const store of state.workspace?.stores || []) {
    const option = createElement("option", "", store.name);
    option.value = store.id;
    storeSelect.append(option);
  }
  const selected = state.selectedStoreId ||
    (state.session?.role === "seller" ? state.session.storeId : state.workspace?.stores?.[0]?.id) || "";
  state.selectedStoreId = selected;
  storeSelect.value = selected;

  const storeField = createElement("label", "form-field stock-store-filter");
  storeField.append(createElement("span", "field-label", "Магазин"), storeSelect);
  placeholderPage.append(storeField);

  storeSelect.addEventListener("change", async () => {
    state.selectedStoreId = storeSelect.value;
    await renderCurrentPage();
  });

  const inventoryList = createElement("div", "record-list stock-list");
  const productsById = new Map(state.products.map((product) => [product.id, product]));
  for (const item of state.stock) {
    const card = createElement("article", "record-card stock-record");
    const amount = createElement("strong", "", `${item.quantity} ${item.unit}`);
    const info = createElement("div");
    info.append(
      createElement("strong", "", item.name),
      createElement("span", "record-meta", [item.sku, item.category].filter(Boolean).join(" · "))
    );
    card.append(info, amount);
    inventoryList.append(card);
  }
  if (!state.stock.length) {
    inventoryList.append(createElement("p", "empty-copy", "Для этого магазина пока нет остатков. Добавьте начальный остаток ниже."));
  }
  placeholderPage.append(inventoryList);

  if (state.session?.role === "admin") {
    const form = createElement("form", "inline-create-form stock-form");
    const productSelect = createElement("select", "form-input");
    for (const product of state.products) {
      const option = createElement("option", "", product.name);
      option.value = product.id;
      productSelect.append(option);
    }
    const quantity = createInput({
      name: "quantityDelta",
      type: "number",
      placeholder: "Например, 10 или -2",
      required: true
    });
    quantity.step = "1";
    quantity.min = "-1000000";
    quantity.max = "1000000";
    const reason = createInput({
      name: "reason",
      placeholder: "Начальный остаток / корректировка",
      required: true,
      maxLength: 240
    });
    const status = createElement("p", "inline-status");
    const submit = createActionButton("Сохранить движение");
    form.append(
      createField("Товар", productSelect),
      createField("Изменение количества", quantity, "Положительное число добавляет товар, отрицательное уменьшает остаток."),
      createField("Причина", reason),
      submit,
      status
    );
    submit.disabled = !state.products.length || !selected;
    if (!state.products.length) setStatus(status, "Сначала добавьте товары в каталог.");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const delta = Number(quantity.value);
      if (!Number.isSafeInteger(delta) || delta === 0) {
        setStatus(status, "Введите ненулевое целое количество.", "error");
        return;
      }
      if (typeof crypto?.randomUUID !== "function") {
        setStatus(status, "Браузер не поддерживает безопасную генерацию ключа операции.", "error");
        return;
      }
      submit.disabled = true;
      setStatus(status, "Сохраняем движение…");
      try {
        await apiRequest("/api/v1/stock/movements", {
          method: "POST",
          body: {
            storeId: selected,
            productId: productSelect.value,
            quantityDelta: delta,
            reason: reason.value.trim(),
            idempotencyKey: crypto.randomUUID()
          }
        });
        await renderCurrentPage();
      } catch (error) {
        setStatus(status, error.message || "Не удалось изменить остаток.", "error");
      } finally {
        submit.disabled = false;
      }
    });
    placeholderPage.append(form);
  }
}

function renderTeam() {
  placeholderPage.classList.remove("placeholder-panel");
  placeholderPage.replaceChildren();
  const heading = createElement("div", "section-heading");
  const title = createElement("div");
  title.append(
    createElement("h2", "", "Сотрудники"),
    createElement("p", "", "Каждому сотруднику назначается отдельный логин и один магазин.")
  );
  heading.append(title, createElement("span", "record-count", String(state.users.length)));
  placeholderPage.append(heading);

  if (state.session?.role === "admin") {
    const form = createElement("form", "inline-create-form team-form");
    const username = createInput({ name: "username", placeholder: "Логин", required: true, maxLength: 128 });
    username.autocapitalize = "none";
    const displayName = createInput({ name: "displayName", placeholder: "Имя сотрудника", required: true, maxLength: 100 });
    const password = createInput({ name: "password", type: "password", placeholder: "Не менее 12 символов", required: true, maxLength: 1024 });
    const role = createElement("select", "form-input");
    const sellerOption = createElement("option", "", "Продавец");
    sellerOption.value = "seller";
    role.append(sellerOption);
    if (state.session.isSuperAdmin) {
      const adminOption = createElement("option", "", "Администратор");
      adminOption.value = "admin";
      role.append(adminOption);
    }
    const store = createElement("select", "form-input");
    store.required = true;
    for (const item of state.workspace?.stores || []) {
      const option = createElement("option", "", item.name);
      option.value = item.id;
      store.append(option);
    }
    const status = createElement("p", "inline-status");
    const submit = createActionButton("Создать учётную запись");
    form.append(
      createField("Логин", username),
      createField("Имя", displayName),
      createField("Пароль", password, "Минимум 12 символов. Пароль не будет показан в списке сотрудников."),
      createField("Роль", role),
      createField("Магазин", store),
      submit,
      status
    );
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!store.value) {
        setStatus(status, "Сначала добавьте магазин.", "error");
        return;
      }
      submit.disabled = true;
      setStatus(status, "Создаём учётную запись…");
      try {
        await apiRequest("/api/v1/users", {
          method: "POST",
          body: {
            username: username.value.trim(),
            displayName: displayName.value.trim(),
            password: password.value,
            role: role.value,
            storeId: store.value
          }
        });
        state.users = (await apiRequest("/api/v1/users")).users || [];
        renderCurrentPage();
      } catch (error) {
        setStatus(status, error.message || "Не удалось создать учётную запись.", "error");
      } finally {
        submit.disabled = false;
        password.value = "";
      }
    });
    placeholderPage.append(form);
  }

  const list = createElement("div", "record-list");
  for (const user of state.users) {
    const card = createElement("article", "record-card");
    card.append(
      createElement("strong", "", user.displayName),
      createElement("span", "record-meta", `${user.username} · ${user.role === "admin" ? "Администратор" : "Продавец"} · ${user.storeId}`)
    );
    list.append(card);
  }
  if (!state.users.length) list.append(createElement("p", "empty-copy", "Пока кроме вас нет сотрудников новой системы."));
  placeholderPage.append(list);
}

function renderPlaceholder(page) {
  placeholderPage.classList.remove("placeholder-panel");
  placeholderPage.replaceChildren();
  const [heading, title, description, icon] = pageDetails[page] || pageDetails.dashboard;
  const iconNode = createElement("div", "placeholder-icon", icon);
  const titleNode = createElement("h2", "", title);
  const descriptionNode = createElement("p", "", description);
  const statusNode = createElement("span", "coming-soon", "ЭТАП ПЕРЕНОСА");
  placeholderPage.classList.add("placeholder-panel");
  placeholderPage.append(iconNode, titleNode, descriptionNode, statusNode);
}

async function renderCurrentPage() {
  if (!isPageVisibleForUser(state.activePage, state.session)) {
    state.activePage = "dashboard";
  }
  selectNavigation(state.activePage);
  overviewPage.hidden = state.activePage !== "dashboard";
  placeholderPage.hidden = state.activePage === "dashboard";

  if (state.activePage === "dashboard") {
    try {
      await loadDashboardData();
    } catch (error) {
      state.dashboardLoadError = error.message || "Не удалось загрузить данные главной страницы.";
    }
    renderOverview();
    return;
  }

  if (state.activePage === "sale" || state.activePage === "sales") {
    try {
      state.products = (await apiRequest("/api/v1/products")).products || [];
      const storeId = state.selectedStoreId ||
        (state.session?.role === "seller" ? state.session.storeId : state.workspace?.stores?.[0]?.id) || "";
      state.selectedStoreId = storeId;
      state.stock = storeId
        ? (await apiRequest(`/api/v1/stock?storeId=${encodeURIComponent(storeId)}`)).items || []
        : [];
      state.sales = storeId
        ? (await apiRequest(`/api/v1/sales?storeId=${encodeURIComponent(storeId)}`)).sales || []
        : [];
      renderSales();
    } catch (error) {
      renderPlaceholder(state.activePage);
      placeholderPage.append(createElement("p", "inline-status error", error.message));
    }
    return;
  }

  if (state.activePage === "expenses") {
    try {
      const storeId = state.selectedStoreId ||
        (state.session?.role === "seller" ? state.session.storeId : state.workspace?.stores?.[0]?.id) || "";
      state.selectedStoreId = storeId;
      state.finance = storeId
        ? await apiRequest(`/api/v1/finance?storeId=${encodeURIComponent(storeId)}`)
        : null;
      renderFinance();
    } catch (error) {
      renderPlaceholder("expenses");
      placeholderPage.append(createElement("p", "inline-status error", error.message));
    }
    return;
  }

  if (state.activePage === "cash") {
    try {
      const storeId = state.selectedStoreId ||
        (state.session?.role === "seller" ? state.session.storeId : state.workspace?.stores?.[0]?.id) || "";
      state.selectedStoreId = storeId;
      if (state.session?.role === "admin") {
        state.users = (await apiRequest("/api/v1/users")).users || [];
      } else {
        state.users = [];
      }
      state.shifts = storeId
        ? (await apiRequest("/api/v1/shifts?storeId=" + encodeURIComponent(storeId) + "&limit=30")).shifts || []
        : [];
      const activeShift = state.shifts.find((shift) => shift.status === "open");
      if (activeShift) {
        state.shiftReport = await apiRequest(
          "/api/v1/shifts/report?storeId=" + encodeURIComponent(storeId) +
          "&shiftId=" + encodeURIComponent(activeShift.id)
        );
      } else if (state.shiftReport?.status === "open") {
        state.shiftReport = null;
      }
      renderCashRegister();
    } catch (error) {
      renderPlaceholder("cash");
      placeholderPage.append(createElement("p", "inline-status error", error.message));
    }
    return;
  }

  if (state.activePage === "stock") {
    try {
      state.products = (await apiRequest("/api/v1/products")).products || [];
      const storeId = state.selectedStoreId ||
        (state.session?.role === "seller" ? state.session.storeId : state.workspace?.stores?.[0]?.id) || "";
      state.selectedStoreId = storeId;
      state.stock = storeId
        ? (await apiRequest(`/api/v1/stock?storeId=${encodeURIComponent(storeId)}`)).items || []
        : [];
      renderStock();
    } catch (error) {
      renderPlaceholder("stock");
      placeholderPage.append(createElement("p", "inline-status error", error.message));
    }
    return;
  }

  if (state.activePage === "staff") {
    try {
      state.users = (await apiRequest("/api/v1/users")).users || [];
      renderTeam();
    } catch (error) {
      renderPlaceholder("staff");
      placeholderPage.append(createElement("p", "inline-status error", error.message));
    }
    return;
  }

  renderPlaceholder(state.activePage);
}

async function login(username, password) {
  const result = await apiRequest("/api/v1/auth/login", {
    method: "POST",
    body: { username, password },
    auth: false
  });
  state.accessToken = result.accessToken;
  state.refreshToken = result.refreshToken;
  const workspace = await apiRequest("/api/v1/workspace");
  openWorkspace(result.user, workspace);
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
    await login($("#username").value.trim(), $("#password").value);
  } catch (error) {
    state.accessToken = "";
    state.refreshToken = "";
    setAuthMessage(error.message || "Не удалось войти.", "error");
  } finally {
    $("#password").value = "";
    loginButton.disabled = false;
    loginButton.innerHTML = 'Войти <span aria-hidden="true">→</span>';
  }
});

function handleNavigationClick(event) {
  const button = event.target.closest("[data-page]");
  if (!button || !pageDetails[button.dataset.page] || !isPageVisibleForUser(button.dataset.page, state.session)) return;
  state.activePage = button.dataset.page;
  renderCurrentPage();
}

$("#main-nav").addEventListener("click", handleNavigationClick);
$("#mobile-nav").addEventListener("click", handleNavigationClick);

$("#store-switcher").addEventListener("change", () => {
  if (!state.session || state.session.role !== "admin") return;
  state.selectedStoreId = $("#store-switcher").value;
  if (state.session.role === "admin") state.dashboardStoreFilter = state.selectedStoreId;
  renderHeaderContext();
  renderCurrentPage();
});

window.addEventListener("online", updateConnectionIndicators);
window.addEventListener("offline", updateConnectionIndicators);

$("#logout-button").addEventListener("click", async () => {
  try {
    if (state.accessToken) {
      await apiRequest("/api/v1/auth/logout", { method: "POST" });
    }
  } catch {
    // Clear in-memory session even if the network is unavailable.
  }
  state.accessToken = "";
  state.refreshToken = "";
  closeWorkspace();
});

updateConnectionIndicators();

if (!apiReady()) {
  loginButton.disabled = true;
  setAuthMessage("Новая база и API ещё не развёрнуты. Старое приложение и его данные не затрагиваются.");
} else {
  setAuthMessage("Введите логин и пароль администратора новой системы.");
}

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {});
  }, { once: true });
}
