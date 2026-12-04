import { EasyApi, EasyApiError } from "./api.js";

const api = new EasyApi();
const loginView = document.querySelector("#loginView");
const workspaceView = document.querySelector("#workspaceView");
const loginForm = document.querySelector("#loginForm");
const loginButton = document.querySelector("#loginButton");
const loginMessage = document.querySelector("#loginMessage");
const navigation = document.querySelector("#mainNavigation");
const pageContent = document.querySelector("#pageContent");
const pageTitle = document.querySelector("#pageTitle");
const userName = document.querySelector("#userName");
const userRole = document.querySelector("#userRole");
const userAvatar = document.querySelector("#userAvatar");
const globalMessage = document.querySelector("#globalMessage");

const MODULES = [
  { id: "overview", title: "Обзор", icon: "⌂", description: "Сводка по вашему магазину" },
  { id: "sales", title: "Продажи", icon: "▤", description: "Чеки, возвраты и история продаж" },
  { id: "stock", title: "Склад", icon: "▦", description: "Остатки и движение товаров" },
  { id: "catalog", title: "Каталог", icon: "◇", description: "Товары, цены и фотографии" },
  { id: "cash", title: "Касса", icon: "▣", description: "Поступления и кассовые операции" },
  { id: "expenses", title: "Расходы", icon: "↗", description: "Расходы и регулярные платежи" },
  { id: "payroll", title: "Зарплата", icon: "₽", description: "Начисления и выплаты" },
  { id: "team", title: "Команда", icon: "♙", description: "Сотрудники, роли и магазины" },
  { id: "analytics", title: "Аналитика", icon: "⌁", description: "Показатели и отчёты" },
  { id: "settings", title: "Настройки", icon: "⚙", description: "Организация и параметры системы" }
];

const ROLE_NAMES = {
  admin: "Администратор",
  seller: "Продавец"
};

let activeModule = "overview";
let currentUser = null;

function setLoginMessage(message, isError = true) {
  loginMessage.textContent = message || "";
  loginMessage.classList.toggle("is-success", Boolean(message) && !isError);
}

function showLogin() {
  currentUser = null;
  workspaceView.classList.add("hidden");
  loginView.classList.remove("hidden");
  document.body.classList.remove("authenticated");
  document.querySelector("#password").value = "";
  document.querySelector("#username").focus({ preventScroll: true });
}

function showWorkspace(user) {
  currentUser = user;
  loginView.classList.add("hidden");
  workspaceView.classList.remove("hidden");
  document.body.classList.add("authenticated");
  const displayName = user.displayName || user.username || "Пользователь";
  userName.textContent = displayName;
  userRole.textContent = ROLE_NAMES[user.role] || "Сотрудник";
  userAvatar.textContent = displayName.trim().charAt(0).toLocaleUpperCase("ru-RU") || "E";
  renderNavigation();
  renderModule(activeModule);
}

function permittedModules() {
  if (currentUser?.role === "seller") {
    return MODULES.filter((module) => [
      "overview", "sales", "stock", "catalog", "cash"
    ].includes(module.id));
  }
  return MODULES;
}

function renderNavigation() {
  navigation.replaceChildren();
  for (const module of permittedModules()) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "nav-button";
    button.dataset.module = module.id;
    button.setAttribute("aria-current", module.id === activeModule ? "page" : "false");
    const icon = document.createElement("span");
    icon.className = "nav-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = module.icon;
    const text = document.createElement("span");
    text.textContent = module.title;
    button.append(icon, text);
    button.addEventListener("click", () => {
      activeModule = module.id;
      renderNavigation();
      renderModule(activeModule);
    });
    navigation.append(button);
  }
}

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function renderOverview() {
  const page = createElement("div");
  const welcome = createElement("section", "welcome-panel");
  const copy = createElement("div");
  copy.append(
    createElement("div", "eyebrow", "ЧИСТОЕ РАБОЧЕЕ ПРОСТРАНСТВО"),
    createElement("h2", "", "Начинаем с чистого листа"),
    createElement("p", "", "Новая версия Easy использует собственную базу YDB и закрытое хранилище Yandex Object Storage. Здесь не будет старых записей, тестовых цифр или автоматически перенесённых профилей.")
  );
  welcome.append(copy, createElement("div", "welcome-icon", "✦"));
  page.append(welcome);
  page.append(createElement("div", "section-label", "РАЗДЕЛЫ СИСТЕМЫ"));
  const grid = createElement("div", "module-grid");
  for (const module of permittedModules().filter((item) => item.id !== "overview")) {
    const card = createElement("button", "module-card");
    card.type = "button";
    card.append(
      createElement("span", "module-icon", module.icon),
      createElement("strong", "", module.title),
      createElement("small", "", module.description)
    );
    card.addEventListener("click", () => {
      activeModule = module.id;
      renderNavigation();
      renderModule(activeModule);
    });
    grid.append(card);
  }
  page.append(grid);
  return page;
}

function renderEmptyModule(module) {
  const page = createElement("div");
  const heading = createElement("div", "page-heading");
  heading.append(
    createElement("h2", "", module.title),
    createElement("p", "", module.description)
  );
  const panel = createElement("section", "empty-panel");
  panel.append(
    createElement("div", "empty-icon", module.icon),
    createElement("h2", "", "Новый раздел без старых записей"),
    createElement("p", "", "Этот раздел будет работать с отдельными таблицами YDB. Сначала подключаются проверка доступа и операции на сервере, затем интерфейс ввода и просмотра. Пока данные не загружены и не показываются демонстрационные значения."),
    createElement("div", "empty-meta", "Статус: подготовка API · Источник данных: Yandex Cloud")
  );
  page.append(heading, panel);
  return page;
}

function renderModule(moduleId) {
  const module = permittedModules().find((item) => item.id === moduleId) || MODULES[0];
  activeModule = module.id;
  pageTitle.textContent = module.title;
  pageContent.replaceChildren(module.id === "overview"
    ? renderOverview()
    : renderEmptyModule(module));
  pageContent.focus({ preventScroll: true });
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(loginForm);
  const username = String(form.get("username") || "").trim();
  const password = String(form.get("password") || "");
  loginButton.disabled = true;
  loginButton.textContent = "Входим…";
  setLoginMessage("");
  try {
    await api.login(username, password);
    const result = await api.me();
    showWorkspace(result.user);
  } catch (error) {
    setLoginMessage(error instanceof EasyApiError
      ? error.message
      : "Не удалось войти. Проверьте соединение и данные входа.");
  } finally {
    loginButton.disabled = false;
    loginButton.textContent = "Войти";
    document.querySelector("#password").value = "";
  }
});

document.querySelector("#logoutButton").addEventListener("click", async () => {
  try { await api.logout(); } catch { api.clearSession(); }
  activeModule = "overview";
  showLogin();
});

async function restoreSession() {
  if (!api.isConfigured) {
    setLoginMessage("API новой версии ещё не развёрнут. Старое приложение продолжает работать отдельно.");
    return;
  }
  if (!api.hasSession) return;
  try {
    const result = await api.me();
    showWorkspace(result.user);
  } catch {
    api.clearSession();
    showLogin();
  }
}

if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {});
  }, { once: true });
}

restoreSession();
