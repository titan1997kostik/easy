const config = window.EASY2_CONFIG || { apiBaseUrl: "", apiEnabled: false };
const state = {
  session: null,
  activePage: "overview",
  accessToken: "",
  refreshToken: "",
  workspace: null,
  products: [],
  users: [],
  stock: [],
  sales: [],
  finance: null,
  selectedStoreId: ""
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

function openWorkspace(user, workspace) {
  state.session = user;
  state.workspace = workspace;
  const validStores = (workspace?.stores || []).map((store) => store.id);
  if (user.role === "seller") {
    state.selectedStoreId = user.storeId || "";
  } else if (!validStores.includes(state.selectedStoreId)) {
    state.selectedStoreId = validStores[0] || "";
  }
  authScreen.hidden = true;
  workspaceScreen.hidden = false;
  const displayName = user.displayName || user.username || "Пользователь";
  $("#user-name").textContent = displayName;
  $("#user-role").textContent = user.isSuperAdmin ? "Главный администратор"
    : user.role === "admin" ? "Администратор" : "Продавец";
  $("#user-avatar").textContent = displayName.slice(0, 1).toUpperCase();
  const sellerRestrictedPages = new Set(["finance", "team", "settings"]);
  $("#main-nav").querySelectorAll(".nav-item").forEach((button) => {
    button.hidden = user.role === "seller" && sellerRestrictedPages.has(button.dataset.page);
  });
  if (user.role === "seller" && sellerRestrictedPages.has(state.activePage)) {
    state.activePage = "overview";
  }
  $("#welcome-heading").textContent = `Здравствуйте, ${displayName}!`;
  $("#current-date").textContent = formatToday();
  $("#cloud-status-text").textContent = "Сессия активна";
  $("#cloud-status-text").previousElementSibling.classList.add("connected");
  renderCurrentPage();
}

function closeWorkspace() {
  state.session = null;
  state.workspace = null;
  state.products = [];
  state.users = [];
  state.selectedStoreId = "";
  workspaceScreen.hidden = true;
  authScreen.hidden = false;
  $("#password").value = "";
  $("#cloud-status-text").textContent = "Ожидает подключения";
  $("#cloud-status-text").previousElementSibling.classList.remove("connected");
  setAuthMessage(apiReady()
    ? "Введите данные учётной записи."
    : "Подключение к новой базе Yandex Cloud ещё не включено.");
}

const pageDetails = {
  overview: ["Обзор", "Добро пожаловать!", "Начните с настройки своей организации и первого магазина.", "✦"],
  sales: ["Продажи", "Продажи", "Продажи и кассовые операции появятся после реализации транзакционного API.", "↗"],
  products: ["Товары", "Каталог товаров", "Создайте каталог товаров своей организации.", "▦"],
  stock: ["Склад", "Склад и остатки", "Остатки и перемещения будут подключены после готовности складских транзакций.", "▤"],
  finance: ["Финансы", "Финансы", "Касса, расходы и зарплата появятся после реализации финансовых операций.", "₽"],
  team: ["Сотрудники", "Команда", "Добавляйте сотрудников и назначайте им магазины.", "♙"],
  settings: ["Настройки", "Настройки пространства", "Настройки организации и магазинов.", "⚙"]
};

function selectNavigation(page) {
  state.activePage = page;
  $("#page-heading").textContent = pageDetails[page][0];
  $("#main-nav").querySelectorAll(".nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.page === page);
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

function renderOverview() {
  overviewPage.replaceChildren();
  const banner = createElement("div", "setup-banner");
  banner.append(
    createElement("div", "setup-icon", "✦"),
    (() => {
      const copy = createElement("div");
      copy.append(
        createElement("b", "", "Чистое рабочее пространство"),
        createElement("p", "", "Это новая база без старых записей и аккаунтов. Всё, что вы создадите здесь, будет храниться отдельно в Yandex Cloud.")
      );
      return copy;
    })(),
    createElement("span", "setup-step", "НОВАЯ БАЗА")
  );
  overviewPage.append(banner);

  const organization = state.workspace?.organization;
  const section = createElement("div", "section-heading");
  const heading = createElement("div");
  heading.append(
    createElement("h2", "", organization?.name || "Моя организация"),
    createElement("p", "", `Валюта: ${organization?.currency || "RUB"} · ${state.workspace?.stores?.length || 0} магазинов`)
  );
  section.append(heading);
  overviewPage.append(section);

  const storesPanel = createElement("section", "module-data-card");
  const storesHeader = createElement("div", "module-card-header");
  storesHeader.append(
    createElement("h3", "", "Магазины"),
    createElement("span", "record-count", String(state.workspace?.stores?.length || 0))
  );
  storesPanel.append(storesHeader);

  const storeList = createElement("div", "record-list");
  for (const store of state.workspace?.stores || []) storeList.append(renderStoreCard(store));
  if (!storeList.children.length) {
    storeList.append(createElement("p", "empty-copy", "Пока нет магазинов. Добавьте первый магазин, чтобы настроить рабочее пространство."));
  }
  storesPanel.append(storeList);

  if (state.session?.role === "admin") {
    const form = createElement("form", "inline-create-form");
    const storeName = createInput({ name: "name", placeholder: "Название магазина", required: true, maxLength: 100 });
    const address = createInput({ name: "address", placeholder: "Адрес (необязательно)", maxLength: 200 });
    const status = createElement("p", "inline-status");
    const submit = createActionButton("Добавить магазин");
    form.append(
      createField("Новый магазин", storeName),
      createField("Адрес", address),
      submit,
      status
    );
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
        renderCurrentPage();
      } catch (error) {
        setStatus(status, error.message || "Не удалось добавить магазин.", "error");
      } finally {
        submit.disabled = false;
      }
    });
    storesPanel.append(form);
  }
  overviewPage.append(storesPanel);

  const guide = createElement("div", "empty-info");
  guide.append(
    createElement("span", "empty-info-icon", "i"),
    createElement("span", "", "Сначала настройте магазины, затем добавьте товары и сотрудников. Старые данные сюда не переносятся.")
  );
  overviewPage.append(guide);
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
    const amount = (product.priceKopecks / 100).toLocaleString("ru-RU", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    card.append(
      createElement("strong", "", product.name),
      createElement("span", "record-meta", [product.sku, product.category, product.unit].filter(Boolean).join(" · ")),
      createElement("b", "record-price", `${amount} ₽`)
    );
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
    createElement("p", "", "Чек, оплата и списание товара сохраняются одной транзакцией.")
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
  const productSelect = createElement("select", "form-input");
  for (const product of state.products) {
    const stock = stockByProduct.get(product.id)?.quantity ?? 0;
    const label = `${product.name} · ${formatKopecks(product.priceKopecks)} · остаток ${stock}`;
    const option = createElement("option", "", label);
    option.value = product.id;
    option.disabled = stock < 1;
    productSelect.append(option);
  }
  const quantity = createInput({ name: "quantity", type: "number", value: "1", required: true });
  quantity.min = "1";
  quantity.step = "1";
  quantity.max = String(stockByProduct.get(productSelect.value)?.quantity ?? 0);

  const paymentMethod = createElement("select", "form-input");
  for (const [value, label] of [
    ["cash", "Наличные"],
    ["card", "Банковская карта"],
    ["transfer", "Перевод"]
  ]) {
    const option = createElement("option", "", label);
    option.value = value;
    paymentMethod.append(option);
  }

  const totalLabel = createElement("div", "sale-total", "Итого: —");
  const status = createElement("p", "inline-status");
  const submit = createActionButton("Провести продажу");

  const currentTotal = () => {
    const product = state.products.find((item) => item.id === productSelect.value);
    const qty = Number(quantity.value);
    if (!product || !Number.isSafeInteger(qty) || qty < 1) return null;
    return product.priceKopecks * qty;
  };
  const updateTotal = () => {
    const total = currentTotal();
    totalLabel.textContent = total === null
      ? "Итого: —"
      : `Итого: ${formatKopecks(total)}`;
  };
  productSelect.addEventListener("change", () => {
    quantity.max = String(stockByProduct.get(productSelect.value)?.quantity ?? 0);
    updateTotal();
  });
  quantity.addEventListener("input", updateTotal);
  storeSelect.addEventListener("change", async () => {
    state.selectedStoreId = storeSelect.value;
    await renderCurrentPage();
  });

  form.append(
    createField("Магазин", storeSelect),
    createField("Товар", productSelect),
    createField("Количество", quantity),
    createField("Способ оплаты", paymentMethod),
    totalLabel,
    submit,
    status
  );
  updateTotal();

  if (!state.products.length) {
    setStatus(status, "Сначала добавьте товары в каталог.");
    submit.disabled = true;
  } else if (!state.stock.some((item) => item.quantity > 0)) {
    setStatus(status, "На складе пока нет товаров. Сначала внесите начальные остатки.");
    submit.disabled = true;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const product = state.products.find((item) => item.id === productSelect.value);
    const qty = Number(quantity.value);
    const available = stockByProduct.get(productSelect.value)?.quantity ?? 0;
    const total = currentTotal();
    if (!product || !Number.isSafeInteger(qty) || qty < 1 || qty > available || total === null) {
      setStatus(status, "Проверьте товар, количество и доступный остаток.", "error");
      return;
    }
    if (typeof crypto?.randomUUID !== "function") {
      setStatus(status, "Браузер не поддерживает безопасный ID продажи.", "error");
      return;
    }

    submit.disabled = true;
    setStatus(status, "Проводим продажу…");
    try {
      await apiRequest("/api/v1/sales", {
        method: "POST",
        body: {
          saleId: crypto.randomUUID(),
          storeId: storeSelect.value,
          items: [{ productId: product.id, quantity: qty }],
          discountKopecks: 0,
          payments: [{ paymentMethod: paymentMethod.value, amountKopecks: total }]
        }
      });
      await renderCurrentPage();
    } catch (error) {
      setStatus(status, error.message || "Не удалось провести продажу.", "error");
    } finally {
      submit.disabled = false;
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
    info.append(
      createElement("strong", "", `Чек ${sale.id.slice(0, 8)}`),
      createElement("span", "record-meta", sale.createdAt
        ? new Date(sale.createdAt).toLocaleString("ru-RU")
        : "Дата сохранения")
    );
    card.append(info,
      createElement("b", "record-price", formatKopecks(sale.totalKopecks, sale.currency)),
      createElement("span", "record-meta", sale.status === "paid" ? "Оплачен" : sale.status)
    );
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
  placeholderPage.classList.add("placeholder-panel");
  placeholderPage.replaceChildren();
  const [heading, title, description, icon] = pageDetails[page];
  const iconNode = createElement("div", "placeholder-icon", icon);
  const titleNode = createElement("h2", "", title);
  const descriptionNode = createElement("p", "", description);
  placeholderPage.classList.add("placeholder-panel");
  placeholderPage.append(iconNode, titleNode, descriptionNode,
    createElement("span", "coming-soon", "ЭТАП РАЗРАБОТКИ"));
}

async function renderCurrentPage() {
  selectNavigation(state.activePage);
  overviewPage.hidden = state.activePage !== "overview";
  placeholderPage.hidden = state.activePage === "overview";
  if (state.activePage === "overview") {
    renderOverview();
    $("#welcome-heading").textContent = `Здравствуйте, ${state.session?.displayName || "администратор"}!`;
    $("#welcome-description").textContent = "Организация и магазины новой системы.";
    return;
  }
  if (state.activePage === "products") {
    try {
      state.products = (await apiRequest("/api/v1/products")).products || [];
      renderProducts();
    } catch (error) {
      renderPlaceholder("products");
      placeholderPage.append(createElement("p", "inline-status error", error.message));
    }
    return;
  }
  if (state.activePage === "sales") {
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
      renderPlaceholder("sales");
      placeholderPage.append(createElement("p", "inline-status error", error.message));
    }
    return;
  }
  if (state.activePage === "finance") {
    try {
      const storeId = state.selectedStoreId ||
        (state.session?.role === "seller" ? state.session.storeId : state.workspace?.stores?.[0]?.id) || "";
      state.selectedStoreId = storeId;
      state.finance = storeId
        ? await apiRequest(`/api/v1/finance?storeId=${encodeURIComponent(storeId)}`)
        : null;
      renderFinance();
    } catch (error) {
      renderPlaceholder("finance");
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
  if (state.activePage === "team") {
    try {
      state.users = (await apiRequest("/api/v1/users")).users || [];
      renderTeam();
    } catch (error) {
      renderPlaceholder("team");
      placeholderPage.append(createElement("p", "inline-status error", error.message));
    }
    return;
  }
  renderPlaceholder(state.activePage);
  $("#welcome-heading").textContent = pageDetails[state.activePage][1];
  $("#welcome-description").textContent = pageDetails[state.activePage][2];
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

$("#main-nav").addEventListener("click", (event) => {
  const button = event.target.closest("[data-page]");
  if (!button || !pageDetails[button.dataset.page]) return;
  state.activePage = button.dataset.page;
  renderCurrentPage();
});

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
  placeholderPage.classList.add("placeholder-panel");
  placeholderPage.replaceChildren();
  const [heading, title, description, icon] = pageDetails[page];
  const iconNode = createElement("div", "placeholder-icon", icon);
  const titleNode = createElement("h2", "", title);
  const descriptionNode = createElement("p", "", description);
  placeholderPage.classList.add("placeholder-panel");
  placeholderPage.append(iconNode, titleNode, descriptionNode,
    createElement("span", "coming-soon", "ЭТАП РАЗРАБОТКИ"));
}

async function renderCurrentPage() {
  selectNavigation(state.activePage);
  overviewPage.hidden = state.activePage !== "overview";
  placeholderPage.hidden = state.activePage === "overview";
  if (state.activePage === "overview") {
    renderOverview();
    $("#welcome-heading").textContent = `Здравствуйте, ${state.session?.displayName || "администратор"}!`;
    $("#welcome-description").textContent = "Организация и магазины новой системы.";
    return;
  }
  if (state.activePage === "products") {
    try {
      state.products = (await apiRequest("/api/v1/products")).products || [];
      renderProducts();
    } catch (error) {
      renderPlaceholder("products");
      placeholderPage.append(createElement("p", "inline-status error", error.message));
    }
    return;
  }
  if (state.activePage === "sales") {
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
      renderPlaceholder("sales");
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
  if (state.activePage === "team") {
    try {
      state.users = (await apiRequest("/api/v1/users")).users || [];
      renderTeam();
    } catch (error) {
      renderPlaceholder("team");
      placeholderPage.append(createElement("p", "inline-status error", error.message));
    }
    return;
  }
  renderPlaceholder(state.activePage);
  $("#welcome-heading").textContent = pageDetails[state.activePage][1];
  $("#welcome-description").textContent = pageDetails[state.activePage][2];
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

$("#main-nav").addEventListener("click", (event) => {
  const button = event.target.closest("[data-page]");
  if (!button || !pageDetails[button.dataset.page]) return;
  state.activePage = button.dataset.page;
  renderCurrentPage();
});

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
