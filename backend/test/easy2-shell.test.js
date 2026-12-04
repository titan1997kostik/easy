import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const readRepoFile = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const htmlSource = readRepoFile("../../easy2/index.html");
const appSource = readRepoFile("../../easy2/app.js");
const cssSource = readRepoFile("../../easy2/styles.css");

const expectedNavigation = [
  ["dashboard", "Главная"],
  ["sale", "Новая продажа"],
  ["sales", "История продаж"],
  ["expenses", "Расходы"],
  ["cash", "Касса магазинов"],
  ["analytics", "Аналитика"],
  ["tasks", "Задания"],
  ["achievements", "Достижения"],
  ["breaks", "Перерывы"],
  ["audit", "Журнал действий"],
  ["staff", "Сотрудники"],
  ["stores", "Магазины"],
  ["salary", "Зарплата и ставки"],
  ["purchase", "План закупки"],
  ["costs", "Себестоимость"],
  ["orgs", "Организации"],
  ["stock", "Склад"]
];

test("legacy Easy navigation is present in the original order", () => {
  const sourceBlock = appSource.match(/const navigationItems = \[([\s\S]*?)\n\];/u)?.[1];
  assert.ok(sourceBlock, "navigationItems definition must exist");

  const actual = [...sourceBlock.matchAll(/\{\s*id:\s*"([^"]+)"\s*,\s*label:\s*"([^"]+)"/gu)]
    .map((match) => [match[1], match[2]]);
  assert.deepEqual(actual, expectedNavigation);
});

test("both desktop and mobile menus are rendered from the same navigation model", () => {
  assert.match(htmlSource, /id="main-nav"/u);
  assert.match(htmlSource, /id="mobile-nav"/u);
  assert.match(appSource, /function renderNavigation\(user\)/u);
  assert.match(appSource, /for \(const nav of \[desktop, mobile\]\)/u);
  assert.match(appSource, /nav\.append\(button\)/u);
});

test("legacy login, connection indicators, organization and store context exist", () => {
  for (const id of [
    "auth-screen", "username", "password", "login-button", "auth-status",
    "syncIndicator", "syncText", "cloudSyncIndicator", "cloud-status-text",
    "org-name", "store-switcher", "user-name", "user-role", "userStore",
    "user-avatar", "logout-button"
  ]) {
    assert.ok(htmlSource.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.match(htmlSource, /<h2>Вход в систему<\/h2>/u);
  assert.match(htmlSource, /placeholder="Введите логин"/u);
  assert.match(htmlSource, /placeholder="Введите пароль"/u);
});

test("legacy shell palette and responsive navigation tokens are restored", () => {
  assert.match(cssSource, /--primary:#d75d8a/u);
  assert.match(cssSource, /--bg:#fff7fa/u);
  assert.match(cssSource, /--nav-width:238px/u);
  assert.match(cssSource, /\.mobile-nav\{position:fixed/u);
  assert.match(cssSource, /@media\(max-width:680px\)/u);
});

test("seller navigation hides legacy admin-only destinations", () => {
  assert.match(appSource, /const sellerHiddenPages = new Set\(\["audit", "staff", "stores", "salary", "purchase", "costs", "orgs"\]\)/u);
  assert.match(appSource, /if \(page === "orgs" && !user\.isSuperAdmin\) return false/u);
});

test("dashboard restores legacy quick actions, operation form and calendar labels", () => {
  for (const label of [
    "Закупка товара", "Записать продажу", "Записать расход",
    "Проверить кассу", "Задания", "Без себестоимости",
    "Расход из кассы", "Зарплата", "Календарь операций",
    "Отчёт по смене", "Открыть смену"
  ]) {
    assert.ok(appSource.includes(label), "missing dashboard element: " + label);
  }
  for (const target of ["purchaseJournal", "sale", "expense", "cash", "tasks", "costs"]) {
    assert.ok(appSource.includes('target: "' + target + '"'), "missing quick action: " + target);
  }
  assert.match(appSource, /function renderDashboardCalendar\(container\)/u);
  assert.match(appSource, /function loadDashboardData\(\)/u);
  assert.match(appSource, /label: "Закупка товара", restricted: true/u);
  assert.match(appSource, /sale-product-select/u);
  assert.match(appSource, /Журнал закупок по магазинам ещё не подключён/u);
  assert.ok(!appSource.includes("dashboard-break-button"), "break action belongs inside the sale-entry card in legacy");
});

test("dashboard loads store-scoped sales, finance and shift data from the clean API", () => {
  assert.match(appSource, /\/api\/v1\/sales\?storeId=/u);
  assert.match(appSource, /\/api\/v1\/finance\?storeId=/u);
  assert.match(appSource, /\/api\/v1\/shifts\?storeId=/u);
  assert.match(appSource, /dashboardStoreFilter/u);
});

test("dashboard does not invent salary or sales-plan numbers before their APIs exist", () => {
  assert.match(appSource, /Планы продаж ещё не перенесены/u);
  assert.match(appSource, /Расчёт зарплаты ещё не перенесён/u);
  assert.match(appSource, /Откройте свою смену перед записью расхода/u);
});

test("dashboard styles include responsive quick actions, toolbar and calendar", () => {
  assert.match(cssSource, /\.quick-actions/u);
  assert.match(cssSource, /\.dashboard-toolbar/u);
  assert.match(cssSource, /\.dashboard-calendar-grid/u);
  assert.match(cssSource, /@media\(max-width:680px\)/u);
});
