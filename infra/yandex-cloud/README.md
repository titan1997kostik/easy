# Бюджетная инфраструктура Easy 2.0 в Yandex Cloud

> **Единый облачный провайдер и файловое хранилище — Yandex Cloud.**
> **Целевой общий расход — не более 500 ₽/месяц.**
> Managed PostgreSQL с оценкой 11 882,88 ₽/месяц отклонён.

## Что использует Easy 2.0

- GitHub Pages — frontend на переходном этапе.
- Yandex API Gateway — HTTPS API entry point.
- Yandex Cloud Functions Node.js 22 — backend on-demand, без prepared/minimum instances.
- Yandex Managed Service for YDB Serverless — транзакционная БД, on-demand RU, без provisioned RCU.
- Yandex Object Storage STANDARD — единственное файловое хранилище: фотографии, вложения, экспорты.
- Один runtime service account с узкими ролями на YDB, конкретный bucket и Cloud Logging.

Все облачные данные и файлы Easy 2.0 хранятся в Yandex Cloud. Cloudflare R2 не используется в целевой архитектуре. Старый R2/Worker код остаётся legacy до завершения безопасного переноса файлов и затем отключается.

## Free tier (ежемесячно)

| Сервис | Бесплатный объём |
|---|---:|
| API Gateway | 100 000 запросов |
| Cloud Functions | 1 000 000 вызовов + 10 ГБ×час |
| YDB Serverless | 1 000 000 RU + 1 ГБ хранения |
| Object Storage STANDARD | 1 ГБ + 10 000 PUT/POST/PATCH/LIST + 100 000 GET/HEAD/OPTIONS |
| Object Storage исходящий трафик | первые 100 ГБ |
| Cloud Logging | 5 ГБ записи + 1 ГБ хранения |

Free tier общий для всех облаков/организаций, подключённых к billing account. Превышение лимитов тарифицируется, неиспользованный объём сбрасывается в конце месяца. Это не hard spending cap.

Текущие цены для России: STANDARD Object Storage — 2,376 ₽/ГБ-месяц сверх первого бесплатного ГБ; GET — 0,46 ₽ за 10 000 операций сверх бесплатных 100 000. Другие операции и трафик оплачиваются по текущему прайс-листу.

## Лимиты, заданные в Terraform

- YDB Serverless: `storage_size_limit = 1` ГБ, `provisioned_rcu_limit = 0`.
- Object Storage: private bucket с `max_size = 1073741824` байт (1 GiB), без versioning.
- CORS разрешает только GitHub Pages и localhost origins, необходимые текущему dev workflow.
- Runtime service account получает `ydb.editor` на Easy database и `storage.editor` на конкретный bucket; logging writer — на folder.
- Не создаются Managed PostgreSQL, VPC, NAT, VM, Serverless Containers, Container Registry.

Ограничение bucket предотвращает рост объёма хранимых объектов выше лимита, но не ограничивает количество операций/трафик. Следить за usage обязательно.

## Безопасная работа с Object Storage

Bucket закрытый. Не делать публичный доступ для всего бакета. Backend проверяет роль пользователя, org/store, тип и размер файла и предоставляет доступ к конкретному объекту. Yandex Object Storage S3 API поддерживает IAM-token authentication; предпочтителен IAM-token auth от service account, без отправки токена в браузер. Прямые pre-signed URL требуют статический ключ по документации Yandex; не использовать их до реализации безопасного хранения/ротации ключей. На первом этапе использовать backend proxy с IAM-token auth либо проверить другой краткоживущий механизм Yandex.

Перед переключением:
1. Экспортировать старые фото и файлы.
2. Загрузить в Yandex Object Storage, сохранив ключи/пути либо таблицу соответствий.
3. Проверить counts и SHA-256.
4. Переключить URL/загрузку на Yandex.
5. Только после smoke/regression tests отключать legacy Worker/R2.

## Запуск проверки

Windows: `.deploy.ps1` из каталога `infra/yandex-cloud`.

Скрипт выполняет только `terraform init`, `terraform fmt`, `terraform validate`, `terraform plan`. Он не запускает `terraform apply`. Не применять инфраструктуру, пока план и актуальная оценка расходов не показаны пользователю и не получено отдельное согласие.

Документы тарифов:
- https://yandex.cloud/ru/docs/billing/concepts/serverless-free-tier
- https://yandex.cloud/ru/docs/storage/pricing
- https://yandex.cloud/ru/docs/ydb/pricing/serverless
- https://yandex.cloud/ru/docs/functions/pricing
- https://yandex.cloud/ru/docs/api-gateway/pricing
- https://yandex.cloud/ru/docs/storage/api-ref/authentication
