# Easy 2.0 — перенос хранения на Yandex Cloud

## Цель

Сделать функциональный и визуальный клон текущего Easy. Не менять привычные экраны, навигацию, роли, бизнес-процессы и расчёты. Меняется инфраструктура хранения и синхронизации; старый Easy остаётся рабочей контрольной версией до завершения проверки.

Рабочая ветка: `easy-v2/yandex-cloud` (создана от `main`).

## Инвентаризация текущего приложения

- `index.html` — основное веб-приложение, около 14,8 тыс. строк.
- `stock.js` — склад, каталог, остатки, перемещения и работа с фотографиями.
- `backup-tools.js` — экспорт/восстановление Firebase RTDB и импорт исторических продаж.
- `business-advisor.js` — дополнительный аналитический модуль.
- `service-worker.js` — офлайн-кэш оболочки приложения и статических ресурсов.
- `r2-config.js` — настройка адреса Cloudflare Worker для фото товаров.
- Android — WebView-клиент в `app/`; текущий URL и доверенный origin заданы в `MainActivity.kt`.

### Текущие внешние зависимости

1. Firebase Realtime Database — основное хранилище. В коде есть операции `ref`, `set`, `update`, `remove`, `push`, `transaction`, `once`, `on/off`, `orderByChild`, `startAt` и `limitToLast`. Полная замена должна учитывать транзакции и подписки, а не только обычную запись JSON.
2. Cloudflare R2 через Worker — загрузка и получение фото складских товаров.
3. MQTT — сигналы обновления данных и присутствия сотрудников. В текущей реализации сообщения `refresh` уведомляют другие клиенты перечитать данные из основной БД.
4. IndexedDB/localStorage — локальные данные, кэш и устойчивые очереди офлайн-операций.
5. Android WebView — открывает веб-версию и предоставляет файловый мост для экспорта.

### Верхнеуровневые разделы текущей RTDB

`admin_personal_tasks_data`, `admins`, `audit_log_data`, `breaks_data`, `cash_collections_data`, `deleted_expenses_data`, `deleted_sales_data`, `deleted_stores_data`, `deleted_user_ids_data`, `expenses_data`, `orgs_data`, `products_catalog_data`, `purchase_journal_data`, `recurring_expenses_data`, `return_events_data`, `revenue`, `salary_expenses_data`, `salary_ledger_data`, `salary_payments_data`, `sale_purchase_costs_data`, `sales`, `sales_data`, `sales_plans_data`, `store_orgs_data`, `store_plans`, `store_reset_data`, `store_shifts_data`, `store_shifts_history`, `stores_data`, `system_settings`, `tasks_data`, `users_data`.

## Целевая инфраструктура (бюджетное решение 2026-12-04)

- **GitHub Pages** — оставить текущий статический frontend.
- **Yandex API Gateway** — HTTPS точка входа.
- **Yandex Cloud Functions, Node.js 22** — backend on-demand, без prepared/minimum instances.
- **Yandex Managed Service for YDB, Serverless** — транзакционная БД, on-demand RU, без provisioned RCU.
- **Yandex Object Storage STANDARD** — все фотографии товаров, вложения, экспорты и файлы.
- **Runtime service account + отдельный storage-signer service account** — runtime использует YDB/logging и выпускает краткоживущие ключи для фиксированного signer; signer имеет bucket-scoped Storage права.

Не использовать Managed PostgreSQL, Compute VM, NAT Gateway, пользовательскую VPC, Serverless Containers, Container Registry, постоянно работающие экземпляры или Cloudflare R2.

В репозитории остался legacy Cloudflare R2/Worker код, но он не является целевой частью Easy 2.0. Фотографии и файлы нужно перенести в единый Yandex Object Storage bucket. Старый Worker/R2 не удалять до экспорта, проверки SHA-256 и подтверждения, что приложение полностью читает и пишет в Yandex.

## Стратегия совместимости без потери функций

1. Сохранить текущий интерфейс и бизнес-логику насколько возможно.
2. Добавить единый клиентский адаптер данных. Он должен закрыть реально используемый в проекте поднабор Firebase RTDB API: чтение/запись, multi-location update, push IDs, транзакции, запросы и подписки.
3. На сервере реализовать эквивалентные атомарные операции средствами транзакций YDB и версионирования.
4. В YDB хранить данные по root/entity keys, сохраняя исходный путь/ключ и JSON payload для неизвестных полей. Не хранить всю горячую RTDB root в одной строке/документе; подобрать ключи партиционирования для продаж, остатков, кассы и смен.
5. Перевести фото и вложения в Yandex Object Storage. Backend выдаёт краткоживущие presigned POST/GET с IAM ephemeral access keys и exact-object session policy после проверки пользователя/org/store. IAM-токен и S3 secret не передавать браузеру.
6. Сохранить офлайн-outbox. Подтверждать операцию на устройстве только после серверного ACK; повторная отправка должна быть идемпотентной.
7. Заменить Firebase backup/restore на YDB export/reconciliation; автоматически доступные YDB backups использовать для короткого восстановления, долгосрочные архивы согласовать отдельно.
8. Обновить Android WebView URL и список доверенных доменов после появления рабочего домена Easy 2.0.

## Этапы выполнения

### Этап A — базовая копия и контроль функций
- Зафиксировать исходный commit и создать список экранов, кнопок, фоновых listeners и бизнес-операций.
- Поднять отдельную копию сайта без изменения production.
- Составить регрессионные сценарии для ролей admin/seller, магазинов и организаций.

### Этап B — API и YDB
- Описать ключи/таблицы YDB и YQL schema setup.
- Реализовать адаптер/контракт API, чтение, запись, транзакции, запросы и подписки.
- Добавить журнал операций и идемпотентную обработку повторов.

### Этап C — Yandex Object Storage и файлы
- Реализовать приватный bucket, отдельный signer SA, узкие ephemeral IAM policies и backend endpoints на Yandex Object Storage.
- Перенести старые R2 объекты в Yandex, сохранив прежние `stock-products/<org>/<product>/<uuid>.<ext>` keys, сверить counts и SHA-256.
- Заменить legacy photo upload/read flow: POST на /v1/files/upload-policy → прямой POST браузер-to-Object Storage; batch POST на /v1/files/download-urls → короткоживущие GET URLs.
- Переключить фото upload/download; только затем вывести legacy Worker/R2 из эксплуатации.
- Перенести/заменить механизм резервных копий.
- Опубликовать статику и проверить PWA/service worker.

### Этап D — миграция данных
- Получить свежий полный экспорт из действующей Firebase-базы.
- Импортировать все разделы с сохранением исходных ID, ключей и полей.
- Сверить количества, суммы продаж/расходов, остатки, выплаты и контрольные хеши.
- Учесть локальные офлайн-очереди перед финальным переключением.

### Этап E — проверка и запуск
- Параллельный тест старой и новой версии на одной выборке операций.
- Проверка одновременных продаж, возвратов, кассы, зарплаты, перемещений склада и аналитики.
- Проверка потери сети, повторного подключения и повторной отправки операций.
- Только после успешной сверки переключить веб- и Android-клиенты.

## Критерии готовности

- Визуально совпадают ключевые экраны и навигация.
- Все существующие роли и разделы работают.
- Финансовые расчёты совпадают со старой версией на контрольных данных.
- Два и более устройства могут одновременно работать без потери или двойного применения операций.
- Офлайн-операции не теряются и не дублируются.
- Фото, экспорт, импорт, PWA и Android WebView работают.
- Есть проверенная процедура резервного копирования и восстановления.

## Важные ограничения текущего этапа

- Ветка содержит исходную копию текущего приложения; перенос на Yandex Cloud ещё не выполнен.
- Для миграции нужен свежий экспорт из действующей Firebase RTDB. Старый JSON-файл в репозитории нельзя считать доказательством актуальности данных.
- Нельзя выкладывать в репозиторий service-account keys, пароли, токены или реальные резервные копии.
- Настройка ресурсов в Yandex Cloud потребует доступа владельца к его облаку и согласования платных ресурсов.


## Authoritative budget decision — 2026-12-04

The user explicitly requires total recurring cloud costs to remain at or below 500 RUB/month. The earlier PostgreSQL + Serverless Containers target described in this document is superseded. Managed PostgreSQL was checked in the target folder and shown at 11,882.88 RUB/month including VAT for the smallest standard two-host configuration; it is rejected and must not be reintroduced as the default.

New target: keep GitHub Pages frontend; API Gateway; Node.js 22 Cloud Functions without prepared instances; YDB Serverless without provisioned RCU; Yandex Object Storage STANDARD as the only file store; one runtime service account. No Managed PostgreSQL, VM, NAT, VPC, Serverless Containers, Cloudflare R2 or Container Registry. Terraform creates YDB + private Yandex Object Storage + IAM; functions and gateway follow after the backend code is tested.

Free-tier allowances are shared by all clouds attached to the billing account and are not a hard spend cap. Do not claim a guaranteed <=500 RUB invoice until actual Easy request/RU/storage usage is measured and remaining billing-account quotas are checked. The new Windows and shell scripts only run init/fmt/validate/plan; they do not apply infrastructure. Details: docs/EASY2_BUDGET_PLAN.md.


## Legacy file migration — retire the old R2 integration

The repository contains legacy Cloudflare Worker/R2 code and a binding named `easy-stock-product-photos`. This is the source of the old photo archive only, not the target storage. Export the objects, record counts and SHA-256 hashes, upload them to the Yandex Object Storage bucket, compare the results and switch the app to Yandex. Do not remove the legacy source until a rollback window and verification have passed. The latest official pricing docs are linked in the budget plan.

The current Worker still authenticates uploads by checking username/password against Firebase. Before Firebase is retired, replace that path with a short-lived signed upload token generated by the YDB backend. The Worker must validate signature, expiration, organization/store and key prefix; never pass raw Easy passwords to the Worker.


**Важно:** актуальное решение — единая платформа Yandex Cloud. YDB Serverless хранит структурированные данные; Yandex Object Storage — файлы. Cloudflare R2 не использовать, старые файлы перенести и затем отключить legacy integration.


## Final correction — single Yandex storage provider

The user explicitly confirmed that they do not want R2. All persistent Easy 2.0 data and files must be stored in Yandex Cloud only: YDB Serverless for structured/transactional data and Yandex Object Storage for photos/attachments/exports. The old Cloudflare R2/Worker is a legacy source to migrate away from, not part of the target design. This decision supersedes the immediately preceding R2 reuse note.
