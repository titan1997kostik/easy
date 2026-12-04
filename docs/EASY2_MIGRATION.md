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

## Целевая инфраструктура

- **Yandex Object Storage** — статические файлы веб-приложения, фотографии товаров, выгрузки и архивы. Для публичного сайта публикуются только клиентские файлы; пользовательские данные и резервные копии хранятся в закрытом бакете.
- **Yandex Managed Service for PostgreSQL** — рабочие данные приложения и транзакции.
- **Backend Node.js** в Yandex Serverless Containers — API, бизнес-операции и серверная запись/чтение из БД.
- **Yandex API Gateway** — единая точка входа для веб- и Android-клиентов.
- **Синхронизация** — на первом этапе сохранить сценарии уведомлений и присутствия; не считать WebSocket в API Gateway обязательной частью первой поставки, поскольку документация Yandex Cloud помечает поддержку WebSocket как Preview.

Object Storage не используется как единственная база данных: он хранит объекты и файлы, а согласованные рабочие записи и транзакции находятся в PostgreSQL.

## Стратегия совместимости без потери функций

1. Сохранить текущий интерфейс и бизнес-логику насколько возможно.
2. Добавить единый клиентский адаптер данных. Он должен закрыть реально используемый в проекте поднабор Firebase RTDB API: чтение/запись, multi-location update, push IDs, транзакции, запросы и подписки.
3. На сервере реализовать эквивалентные атомарные операции средствами SQL-транзакций и версионирования.
4. На первом этапе хранить полный переносимый payload каждой записи в PostgreSQL JSONB с сохранением исходного пути/ключа. Не терять неизвестные поля. Для горячих сценариев постепенно добавлять колонки и индексы.
5. Для фотографий заменить Cloudflare R2 Worker на backend-выдачу краткоживущих upload/download URL для Yandex Object Storage.
6. Сохранить офлайн-outbox. Подтверждать операцию на устройстве только после серверного ACK; повторная отправка должна быть идемпотентной.
7. Заменить Firebase backup/restore на экспорт/восстановление из PostgreSQL и резервные копии Object Storage.
8. Обновить Android WebView URL и список доверенных доменов после появления рабочего домена Easy 2.0.

## Этапы выполнения

### Этап A — базовая копия и контроль функций
- Зафиксировать исходный commit и создать список экранов, кнопок, фоновых listeners и бизнес-операций.
- Поднять отдельную копию сайта без изменения production.
- Составить регрессионные сценарии для ролей admin/seller, магазинов и организаций.

### Этап B — API и PostgreSQL
- Описать структуру данных и миграции SQL.
- Реализовать адаптер/контракт API, чтение, запись, транзакции, запросы и подписки.
- Добавить журнал операций и идемпотентную обработку повторов.

### Этап C — Object Storage и файлы
- Перенести фотографии товаров.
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

New target: keep GitHub Pages frontend; API Gateway; Node.js 22 Cloud Functions without prepared instances; YDB Serverless without provisioned RCU; private Object Storage bucket capped at 1 GiB; one runtime service account. No Managed PostgreSQL, VM, NAT, VPC, Serverless Containers or Container Registry. The new Terraform contains only YDB, private Object Storage and IAM foundation; functions and gateway follow after the YDB backend code is tested.

Free-tier allowances are shared by all clouds attached to the billing account and are not a hard spend cap. Do not claim a guaranteed <=500 RUB invoice until actual Easy request/RU/storage usage is measured and remaining billing-account quotas are checked. The new Windows and shell scripts only run init/fmt/validate/plan; they do not apply infrastructure. Details: docs/EASY2_BUDGET_PLAN.md.


## Additional cost optimization — reuse the existing R2 integration

The repository already contains the Cloudflare Worker/R2 photo flow and wrangler configuration binding the bucket named `easy-stock-product-photos`. This integration's actual deployment and the user's current Cloudflare account plan have not been independently verified. Do not create a duplicate Yandex Object Storage bucket unless there is a demonstrated need.

Cloudflare R2 Standard currently includes 10 GB-month storage, 1 million Class A operations and 10 million Class B operations per month, with free egress. Workers Free currently includes 100,000 requests/day and 10 ms CPU per invocation. The Workers Paid plan has a $5/month minimum charge, which may be incompatible with the 500 RUB whole-app budget; verify the current Cloudflare plan and do not upgrade without approval. The latest official pricing docs are linked in the budget plan.

The current Worker still authenticates uploads by checking username/password against Firebase. Before Firebase is retired, replace that path with a short-lived signed upload token generated by the YDB backend. The Worker must validate signature, expiration, organization/store and key prefix; never pass raw Easy passwords to the Worker.
