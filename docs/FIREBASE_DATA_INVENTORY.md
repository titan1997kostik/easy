# Firebase data inventory for EASY

Инвентаризация составлена по текущему исходному коду и экспортному JSON, который был сохранён в репозитории. Количества ниже относятся только к этому снимку, а не к текущей базе. Значения пользователей и паролей в документ не включены.

## Корни Firebase, обнаруженные в исходниках

| Firebase root | Целевое направление |
|---|---|
| users_data | users и таблицы credentials/sessions |
| orgs_data | organizations |
| stores_data | stores |
| store_orgs_data | store.organization_id |
| products_catalog_data | catalog_products |
| stock_products_data | stock_products |
| stock_balances_data | stock_balances |
| stock_movements_data | stock_movements |
| store_directions_data | store_directions |
| sales_data | sales |
| expenses_data | expenses |
| breaks_data | break_events |
| store_shifts_data | store_shifts |
| store_shifts_history | store_shift_history |
| cash_adjustments_data | cash_adjustments |
| cash_collections_data | cash_collections |
| return_events_data | return_events |
| salary_expenses_data | salary_expenses |
| salary_ledger_data | salary_ledger |
| salary_payments_data | salary_payments |
| recurring_expenses_data | recurring_expenses |
| tasks_data | tasks |
| sale_purchase_costs_data | sale_purchase_costs |
| purchase_journal_data | purchase_journal_entries / JSONB payload |
| audit_log_data | audit_events |
| deleted_stores_data | deletion_tombstones |
| store_reset_data | store_resets |
| deleted_sales_data | deletion_tombstones |
| deleted_expenses_data | deletion_tombstones |
| deleted_user_ids_data | deletion_tombstones |
| deleted_super_admins_data | deletion_tombstones |
| sales_plans_data | sales_plans |
| system_settings | store_settings / organization_settings |
| admin_personal_tasks_data | admin_personal_tasks |
| community_game_data | community_game_state (optional) |
| community_messages_data | community_messages (optional) |
| purchase_suppliers_data | purchase_suppliers (optional) |
| store_category_stock_thresholds | stock_category_thresholds (optional) |
| stock_move_queue_data | stock_move_queue_items (optional) |
| admins, sales, revenue, store_plans | legacy roots; usage review before mapping |

## Количества в закоммиченном экспорте

| Root | Записей в снимке |
|---|---:|
| audit_log_data | 3 089 |
| sales_data | 630 |
| sale_purchase_costs_data | 618 |
| breaks_data | 96 |
| salary_expenses_data | 88 |
| salary_ledger_data | 88 |
| expenses_data | 68 |
| deleted_user_ids_data | 69 |
| deleted_sales_data | 63 |
| products_catalog_data | 38 |
| deleted_expenses_data | 28 |
| cash_collections_data | 22 |
| return_events_data | 14 |
| tasks_data | 13 |
| recurring_expenses_data | 11 |
| store_reset_data | 9 |
| sales | 8 |
| stores_data | 6 |
| store_orgs_data | 6 |
| orgs_data | 2 |

В экспорте также имеются вложенные записи смен, зарплатных выплат, журнала закупок, планов, настроек и tombstones. Для production-миграции нужен свежий JSON-экспорт с рекурсивным подсчётом вложенных записей.

## Несовпадение исходников и экспорта

Текущий stock.js использует корни:
- stock_products_data
- stock_balances_data
- stock_movements_data
- store_directions_data

Эти корни отсутствуют в экспортном файле, который сейчас лежит в репозитории. Также текущий код использует дополнительные опциональные корни community_game_data, community_messages_data, purchase_suppliers_data, store_category_stock_thresholds и stock_move_queue_data. До импорта необходимо выгрузить актуальную базу и проверить наличие данных во всех используемых модулях. Отсутствие корня в старой копии не означает, что в production он пуст.



## Временные блокировки — не переносить

Исходный клиент использует эти RTDB roots для коротких transaction locks:
- return_operation_locks — сериализация возвратов/отмены возврата одной продажи.
- salary_operation_locks — защита от повторной выплаты/начисления зарплаты.
- stock_sale_locks — защита от повторного списания остатков при продаже.

Они специально удаляются sanitization-слоем импортёра и не попадают в staging. При финальном cutover все старые lock holders должны быть остановлены; новый backend начинает с пустого состояния блокировок, а корректность обеспечивается PostgreSQL transactions, уникальными mutation_id и idempotency keys.

## Замечание по безопасности

Экспорт в публичном репозитории содержит записи пользователей с непустыми password-полями. Клиентский index.html также содержит жёстко заданные учётные данные супер-администраторов и сохраняет объект текущей сессии в localStorage. Эти данные следует считать скомпрометированными: сменить пароли, удалить экспорт из текущего дерева репозитория, очистить историю Git и потребовать смену пароля в новом backend. Не переносить открытые пароли в PostgreSQL и staging.
