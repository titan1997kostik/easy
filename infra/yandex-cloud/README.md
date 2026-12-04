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
- Runtime service account — YDB editor, logging writer и выдача короткоживущих Object Storage credentials.
- Отдельный storage-signer service account — `storage.editor` только на Easy assets bucket.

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
- CORS разрешает GitHub Pages и localhost dev origins; upload идёт browser → Object Storage напрямую по подписанной POST-форме.
- Runtime service account получает `ydb.editor` на Easy database и `logging.writer` на folder.
- Runtime service account получает `iam.serviceAccounts.ephemeralAccessKeyAdmin` на folder для выпуска временных ключей для заранее заданного signer service account.
- Отдельный storage-signer service account получает `storage.editor` на конкретный Easy bucket. У него нет прав на YDB.
- Эфемерная IAM session policy ограничивает каждый upload/download точным ключом объекта и конкретным действием. Секрет эфемерного ключа не передаётся в браузер; браузер получает только короткоживущую подписанную форму/URL.
- Не создаются Managed PostgreSQL, VPC, NAT, VM, Serverless Containers, Container Registry.

**Права ephemeral key:** Yandex требует folder-level роль `iam.serviceAccounts.ephemeralAccessKeyAdmin` для выпуска временных ключей сервисных аккаунтов. Это разрешение шире, чем права на конкретный bucket: поэтому ID signer SA фиксируется в конфигурации Function и не принимается из пользовательского запроса. Сам signer имеет доступ только к Easy bucket, а IAM session policy допускает только точный object key/action. Эфемерный ключ автоматически истекает; досрочно отозвать уже выпущенный ключ нельзя.

Ограничение bucket предотвращает рост объёма хранимых объектов выше лимита, но не ограничивает количество операций/трафик. Следить за usage обязательно.

## Безопасный поток фотографий

1. Backend проверяет access token, роль, организацию и продукт.
2. Для продавца организация определяется по `store_orgs_data/<storeId>`, а не из произвольного поля запроса.
3. Backend выпускает эфемерный ключ для signer SA с разрешением `s3:PutObject` только на новый ключ `stock-products/<org>/<product>/<uuid>.<ext>`.
4. Backend возвращает presigned POST форму на 5 минут с ограничением 8 MiB и разрешённым MIME JPEG/PNG/WebP.
5. Браузер загружает файл напрямую в закрытый Yandex bucket. API Gateway не проксирует байты фотографии.
6. Для чтения backend проверяет объект и stock product в той же организации и выдаёт presigned GET URL на 3 минуты. Одновременно подписывается не более пяти ключей.

Bucket не делать публичным. Не создавать static S3 access keys и не помещать секреты в frontend или GitHub.

Перед переключением:
1. Экспортировать старые R2 фото и файлы.
2. Скопировать объекты в Yandex Object Storage, сохранив исходные keys.
3. Проверить counts и SHA-256.
4. Обновить записи товаров на `photoKey` + `photoStorage: "yandex"` и переключить frontend.
5. Только после smoke/regression tests отключать legacy Worker/R2.

## Запуск проверки

Windows: `deploy.ps1` из каталога `infra/yandex-cloud`.

Скрипт выполняет только `terraform init`, `terraform fmt`, `terraform validate`, `terraform plan`. Он не запускает `terraform apply`. Не применять инфраструктуру, пока план и актуальная оценка расходов не показаны пользователю и не получено отдельное согласие.

Документы:
- [Serverless free tier](https://yandex.cloud/ru/docs/billing/concepts/serverless-free-tier)
- [Object Storage pricing](https://yandex.cloud/ru/docs/storage/pricing)
- [YDB Serverless pricing](https://yandex.cloud/ru/docs/ydb/pricing/serverless)
- [Cloud Functions pricing](https://yandex.cloud/ru/docs/functions/pricing)
- [API Gateway pricing](https://yandex.cloud/ru/docs/api-gateway/pricing)
- [Ephemeral access keys](https://yandex.cloud/ru/docs/iam/operations/authentication/manage-ephemeral-keys)
- [TemporaryAccessKey.CreateEphemeral API](https://yandex.cloud/ru/docs/iam/awscompatibility/api-ref/TemporaryAccessKey/createEphemeral)
