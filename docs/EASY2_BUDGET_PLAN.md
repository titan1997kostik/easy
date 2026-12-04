# Easy 2.0 — единая инфраструктура Yandex Cloud, бюджет до 500 ₽/месяц

Дата проверки тарифов: 4 декабря 2026 г.  
**Обязательное решение пользователя:** всё облачное хранение приложения должно быть в Yandex Cloud; R2 не использовать. Целевой регулярный расход — не выше 500 ₽/месяц.

## Единая платформа хранения

У Easy будет один облачный провайдер — Yandex Cloud, с двумя сервисами хранения по назначению:

- **Yandex Managed Service for YDB Serverless** — рабочие данные, пользователи, продажи, склад, финансы, операции и realtime change log.
- **Yandex Object Storage Standard** — фотографии товаров, вложения, экспорты и файлы.

Это не один сервис БД: Object Storage хранит файлы и объекты, а YDB обеспечивает транзакционную работу с данными. Оба сервиса и backend находятся в Yandex Cloud. Не использовать Cloudflare R2 и не проектировать гибридное хранение.

Frontend остаётся на GitHub Pages на переходный период. Backend — Yandex Cloud Functions Node.js 22 за Yandex API Gateway.

## Почему отклонён Managed PostgreSQL

В консоли Yandex Cloud для выбранного каталога минимальный Standard Managed PostgreSQL был показан как двухузловой кластер с preset `s3-c2-m8`, SSD 20 GB и оценкой **11 882,88 ₽/месяц с НДС**. Это выше бюджетного потолка в 23,8 раза. Managed PostgreSQL удалён из активного Terraform и не должен снова предлагаться как базовый вариант.

## Бесплатные объёмы Yandex Cloud

По актуальной документации Yandex Cloud:

| Сервис | Бесплатно в месяц | После превышения |
|---|---:|---|
| YDB Serverless | 1 000 000 RU + 1 ГБ хранения; 2 последние полные автоматические резервные копии | 24,64 ₽ за 1 млн RU; хранение сверх 1 ГБ — по тарифу |
| Object Storage STANDARD | 1 ГБ хранения + 10 000 PUT/POST/PATCH/LIST + 100 000 GET/HEAD/OPTIONS | STANDARD хранение сверх 1 ГБ — 2,376 ₽/ГБ-месяц; GET сверх 100 000 — 0,46 ₽ за 10 000 операций |
| Object Storage egress | первые 100 ГБ исходящего трафика | дальше по региональному тарифу |
| Cloud Functions | 1 000 000 вызовов + 10 ГБ×час выполнения | 18,97 ₽/млн вызовов + 6,48 ₽/ГБ×час |
| API Gateway | 100 000 запросов | по текущему тарифу API Gateway |
| Cloud Logging | 5 ГБ записи + 1 ГБ хранения | по тарифу |

Все цены в рублях в официальной документации Yandex указаны с НДС. Free tier применяется на уровне платёжного аккаунта: если к нему привязано несколько облаков/организаций, они совместно расходуют бесплатные лимиты. Неиспользованный объём сбрасывается в конце месяца.

Официальные источники:
- Free tier: https://yandex.cloud/ru/docs/billing/concepts/serverless-free-tier
- Object Storage pricing: https://yandex.cloud/ru/docs/storage/pricing
- YDB Serverless pricing: https://yandex.cloud/ru/docs/ydb/pricing/serverless
- Cloud Functions pricing: https://yandex.cloud/ru/docs/functions/pricing
- API Gateway pricing: https://yandex.cloud/ru/docs/api-gateway/pricing
- Object Storage IAM/S3 API authentication: https://yandex.cloud/ru/docs/storage/api-ref/authentication
- Ephemeral access keys: https://yandex.cloud/ru/docs/iam/operations/authentication/manage-ephemeral-keys
- IAM ephemeral-key API: https://yandex.cloud/ru/docs/iam/awscompatibility/api-ref/TemporaryAccessKey/createEphemeral
- API Gateway limits (2.5 MB request/response): https://yandex.cloud/ru/docs/api-gateway/concepts/limits

## Целевые внутренние лимиты проекта

Чтобы иметь запас до бесплатных лимитов, использовать следующие проектные пороги (это не системные квоты Yandex):

- YDB: до 700 000 RU и до 0,7 ГБ данных за месяц.
- Object Storage: до 0,7 ГБ среднего хранения за месяц.
- Object Storage: до 7 000 операций записи/list и до 70 000 чтений в месяц.
- Исходящий трафик Object Storage: до 70 ГБ/месяц.
- API Gateway: до 70 000 запросов/месяц.
- Cloud Functions: до 700 000 вызовов и до 7 ГБ×час в месяц.
- Cloud Logging: до 3,5 ГБ записи и до 0,7 ГБ хранения.

Оценить реальный размер старого архива фотографий, число активных магазинов/устройств и частоту обновлений до импорта. Если фотоархив не помещается в 0,7 ГБ, заранее провести дедупликацию, ресайз/сжатие изображений и удаление недействующих файлов с согласованием; не подключать второй storage provider.

## Меры экономии

1. Только YDB Serverless, без provisioned RCU и постоянно выделенных узлов.
2. В Terraform: YDB storage ceiling 1 ГБ; Object Storage bucket `max_size = 1 GiB`.
3. Bucket закрытый; versioning не включать, чтобы не удваивать затраты на версии файлов.
4. Большие фотографии перед загрузкой уменьшать по размеру и сжимать на клиенте; хранить thumbnails и originals только если это действительно нужно.
5. Использовать пакетные загрузки/чтения и кэширование фотографий; не запрашивать LIST на каждую отрисовку.
6. Не вызывать Cloud Function отдельно для каждого Firebase listener; использовать пакетный change feed и курсор.
7. Измерять API requests, Function calls/GB-hour, YDB RU, Object Storage bytes/requests и outgoing traffic.
8. Настроить уведомления бюджета на 250 ₽, 350 ₽ и 450 ₽. Это уведомления, не автоматическая блокировка трат.

**Важно:** free tier не является жёстким пределом списаний. При превышении бесплатных лимитов оплата продолжится. Ограничение размера bucket не ограничивает количество платных операций и исходящего трафика. Поэтому до публичного запуска нужны мониторинг, application-level throttling, контроль размера и проверка остатка free tier на всём billing account. Нельзя честно обещать гарантированный счёт ≤500 ₽ до измерения нагрузки и проверки остальных облаков платёжного аккаунта.

## Хранение файлов и безопасность

- Не делать bucket публичным целиком.
- Backend выдаёт доступ на конкретный объект/загрузку после проверки пользователя, организации и магазина.
- Yandex Object Storage поддерживает S3 API с IAM-токеном, а IAM API умеет выпускать краткоживущие ephemeral access keys для service accounts. Для прямой browser upload/download использовать только ephemeral credentials, не static keys.
- Runtime Function service account получает folder-level `iam.serviceAccounts.ephemeralAccessKeyAdmin` только для выпуска temporary keys. ID signer service account фиксирован в Function env, а не берётся из запроса. Отдельный signer SA имеет `storage.editor` только на Easy bucket.
- Каждая ephemeral session policy должна включать только точный `arn:aws:s3:::<bucket>/<object-key>` и ровно один action (`s3:PutObject`, `s3:GetObject` ). IAM API ограничивает inline policy 2048 символами; для photo reads подписывается максимум пять ключей за вызов.
- Upload policy возвращается как S3 presigned POST с MIME allowlist JPEG/PNG/WebP, максимум 8 MiB и TTL 5 минут. GET URL живёт 3 минуты; ephemeral key выдаётся на 15 минут. Не передавать браузеру runtime IAM token или ephemeral secret access key. Session token неизбежно присутствует как поле presigned POST или параметр presigned GET URL; он должен быть ограничен точным object/action policy и TTL, его нельзя логировать или хранить как постоянное значение.
- API Gateway ограничивает входящий запрос/ответ 2,5 МБ, поэтому фото не проксировать через Gateway: браузер загружает файл напрямую в приватный Object Storage по presigned POST. API Gateway передаёт только маленький JSON для выдачи политики и URL.
- Эфемерные ключи автоматически истекают, досрочный отзыв недоступен. Учитывать это при выборе TTL и не выдавать широкие bucket/prefix policy.
- Не передавать секреты хранилища во frontend и не включать их в GitHub.
- Старую Cloudflare R2/Worker интеграцию считать legacy: сохранить её исходный код только до завершения переноса, экспортировать объекты, сверить количество/хеши, переключить Easy на Yandex Object Storage и только после проверки отключить старую интеграцию.

## Что уже сделано в GitHub

- Активный Terraform использует YDB Serverless и Yandex Object Storage STANDARD в одном Yandex Cloud.
- Bucket закрытый, ограничен 1 GiB, без versioning; добавлены CORS для GitHub Pages и локальной разработки.
- Runtime service account имеет `ydb.editor` на database, `logging.writer` на folder и ephemeral-key issuance permission на folder. Отдельный storage-signer SA имеет `storage.editor` только на Easy bucket; сами временные ключи ограничены точным объектом/action.
- Managed PostgreSQL, VPC, NAT, Serverless Containers и Container Registry не создаются.
- Windows/Linux scripts остаются plan-only: init/fmt/validate/plan, без terraform apply.

## Следующие шаги

1. Проверить Terraform CI (fmt/init/validate) после возврата Yandex Object Storage.
2. Реализовать Node.js 22 backend на YDB SDK/YQL и Object Storage API с IAM-token auth.
3. Реализовать защищённые endpoints для загрузки/скачивания конкретных объектов и ограничения по MIME/размеру/org/store.
4. Перенести R2 фотоархив в Yandex bucket с инвентаризацией, checksum-ами и отчётом о расхождениях; не удалять исходные фото до сверки.
5. Измерить фактический usage на тестовом потоке и подтвердить цель ≤500 ₽/мес.
6. Выполнить authenticated terraform plan, показать точный список ресурсов и оценку затрат, отдельно получить согласие перед apply.

**Никакие облачные ресурсы этим документированием не создаются.**
