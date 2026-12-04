# Easy 2.0 — бюджетная архитектура до 500 ₽/месяц

Дата проверки тарифов: 4 декабря 2026 г.  
Обязательное решение пользователя: **регулярные расходы на всё приложение не должны превышать 500 ₽/месяц.**  
Статус: архитектурное решение и Terraform-черновик обновлены; live plan и создание ресурсов не выполнялись.

## Почему отклонён Managed PostgreSQL

В консоли Yandex Cloud для выбранного каталога минимальный стандартный Managed PostgreSQL был показан как двухузловой кластер с preset `s3-c2-m8`, SSD 20 GB и оценкой **11 882,88 ₽/месяц с НДС**. Эта сумма в 23,8 раза выше согласованного потолка. Такой PostgreSQL больше не является вариантом проекта и удалён из активного Terraform.

## Выбранная архитектура

| Слой | Сервис | Режим |
|---|---|---|
| Frontend | GitHub Pages | Оставить без изменений |
| HTTPS API | Yandex API Gateway | По запросам |
| Backend | Yandex Cloud Functions, Node.js 22 | По вызовам, без prepared instances |
| Транзакционные данные | Yandex Managed Service for YDB, Serverless | On-demand RU |
| Фото товаров | Существующий Cloudflare R2 Standard + Worker | Существующий bucket; 10 GB-month free, 1 млн Class A, 10 млн Class B, egress free |
| Логи | Yandex Cloud Logging | Использовать free tier |
| Runtime IAM | Один сервисный аккаунт | YDB и Cloud Logging; фото обслуживает текущий Cloudflare Worker |

Не создавать Managed PostgreSQL, Compute VM, NAT Gateway, VPC, Serverless Containers, Container Registry и постоянные compute-ресурсы. В этой архитектуре Cloud Functions подключается к YDB через сервисную учётную запись и metadata authentication; отдельная пользовательская VPC для этого пути не нужна.

Node.js 22 поддерживается Cloud Functions. API Gateway вызывает приватную функцию с помощью service account, которому назначена роль `functions.functionInvoker`; сама функция получает роль `ydb.editor` на конкретную YDB database. Product-photo delivery continues through the existing Cloudflare R2 Worker.

## Ежемесячные бесплатные объёмы Yandex Cloud

| Сервис | Бесплатно в месяц | Тариф после превышения (Россия) |
|---|---:|---:|
| API Gateway | 100 000 запросов | 142,30 ₽ за 1 млн запросов |
| Cloud Functions | 1 000 000 вызовов + 10 ГБ×час | 18,97 ₽ за 1 млн вызовов + 6,48 ₽ за ГБ×час |
| YDB Serverless | 1 000 000 RU + 1 ГБ хранения | 24,64 ₽ за 1 млн RU; хранение — дополнительно |
| Cloudflare R2 Standard | 10 GB-month + 1 млн Class A + 10 млн Class B; egress free | $0.015/GB-month, $4.50/млн Class A, $0.36/млн Class B |
| Cloud Logging | 5 ГБ записи + 1 ГБ хранения | по тарифу |
| Исходящий трафик | первые 100 ГБ для этих serverless-сервисов | по тарифу |

YDB автоматически хранит две полные резервные копии за два последних дня бесплатно. Долгосрочные экспорты/архивы можно хранить в R2 после настройки отдельного закрытого пути; сам текущий Worker публично отдаёт только stock-products prefix.

**Общий характер free tier:** квоты применяются к платежному аккаунту, а не к одному cloud. Все связанные с этим платежным аккаунтом облака/организации расходуют их совместно; потребление других проектов уменьшает остаток для Easy.

## Предварительная целевая нагрузка

Пока фактическая нагрузка не измерена, внутренние пороги ставим ниже бесплатных объёмов:

- API Gateway — до 70 000 запросов в месяц.
- Cloud Functions — до 700 000 вызовов в месяц.
- YDB — до 700 000 RU в месяц.
- Хранение YDB — до 0,7 ГБ.
- Cloudflare R2 — до 7 GB-month.
- Cloudflare R2 — до 700 000 Class A and 7 млн Class B operations per month.
- Logging — до 3,5 ГБ записи и 0,7 ГБ хранения в месяц.

Если реальная нагрузка останется в этих пределах и другие проекты не используют бесплатные квоты, переменные расходы Yandex и Cloudflare компонентов могут укладываться в бесплатные объёмы. Фактический тариф Cloudflare нужно проверить отдельно. Это **плановая цель, а не подтверждённый счёт**: до измерения запросов нельзя гарантировать ежемесячную сумму.

## Обязательные меры контроля расходов

1. Оставить Cloud Functions без prepared instances/minimum instances.
2. В YDB не задавать provisioned RCU и почасовую выделенную пропускную способность; активная Terraform-конфигурация ставит их в 0.
3. Ограничить YDB storage size limit до 1 ГБ.
4. Оставить фото в существующем R2 bucket; следить за лимитами 10 GB-month, 1 млн Class A и 10 млн Class B. Не создавать дубликат фотоархива в Yandex.
5. На API включить application-level rate limiting по пользователю/сессии, batch-операции и защиту от повторной отправки. До выпуска API проверить актуальную доступность ограничителей на уровне Gateway.
6. Убрать частые независимые realtime/listener запросы: свести их к пакетному чтению и cursor-based polling/change feed с обоснованным интервалом.
7. Считать и логировать количество API вызовов, Function invocation, YDB RU/storage, R2 Class A/B operations and stored bytes.
8. Настроить уведомления billing budget на 250 ₽, 350 ₽ и 450 ₽; еженедельно проверять actual costs.

**Ограничение:** billing budget и уведомления сами по себе не останавливают сервисы и не гарантируют жёсткий предел 500 ₽. Бесплатные квоты также не являются hard spend cap. До production необходимо проверить, какие именно лимиты/квоты доступны для жёсткого ограничения потребления. Если требование пользователя означает юридически/технически абсолютный предел списания, не запускать публичную систему до реализации и проверки автоматического throttling/stop-процесса.

## Совместимость с действующим Easy

Backend остаётся Node.js. Вместо PostgreSQL driver и SQL миграций нужно реализовать YDB SDK для Node.js 22 и YQL.

Не переносить всю RTDB ветку одним большим JSON-документом: YDB нужно проектировать по ключам и путям, чтобы не упереться в размер строки и не сериализовать все продажи/остатки на одной горячей записи. Сохранить original root/path/key, JSON payload и версии; критичные продажи, возвраты, касса, зарплаты и движения склада выполнять атомарными YDB транзакциями. Для каждого offline write использовать idempotency key.

Realtime-поведение пересобрать экономно: объединить подписки, передавать курсор изменений и получать изменения пакетами. Не выполнять отдельный Function/API Gateway вызов на каждый старый Firebase listener. Замерить фактическое количество вызовов на одном активном устройстве и на нескольких устройствах до миграции.

Для фотографий оставить существующий Cloudflare R2 bucket/Worker. До отключения Firebase заменить текущую проверку username/password в Worker на short-lived signed upload token, выпущенный YDB backend. Worker проверяет signature, expiry, org/store scope и object key prefix. Реальное развертывание Worker и текущий Cloudflare plan ещё не подтверждены.

## Что уже изменено в GitHub

- `infra/yandex-cloud/main.tf` заменён: Serverless YDB + runtime service account + YDB/logging IAM; Yandex bucket не создаётся.
- Убраны VPC/subnets/security group, Managed PostgreSQL, PostgreSQL user/database и Container Registry.
- `variables.tf` и `outputs.tf` обновлены под YDB.
- `deploy.ps1` и `deploy.sh` работают только в режиме plan; apply они не запускают.
- README и Windows instructions обновлены.
- Cloud Function и API Gateway пока не создаются Terraform-ом: сначала должен быть готов и протестирован YDB backend package.

## Следующие шаги

1. Проверить новый Terraform через GitHub Actions: `fmt`, `init`, `validate`; исправить всё найденное.
2. Перевести текущий PostgreSQL prototype в YDB Serverless Node.js backend и проверить IAM metadata auth.
3. Реализовать YDB tables, транзакции, idempotency и Firebase RTDB adapter.
4. Собрать Cloud Function Node.js 22 bundle; подключить API Gateway с private function integration.
5. Добавить метрики расходов и rate limiting.
6. Замерить requests/RU/storage на тестовой нагрузке, пересчитать реальный прогноз.
7. Только после review plan и стоимости пользователь отдельно решает, разрешать ли создание ресурсов.

## Официальные источники Yandex Cloud

- Free tier: https://yandex.cloud/ru/docs/billing/concepts/serverless-free-tier
- YDB Serverless pricing: https://yandex.cloud/ru/docs/ydb/pricing/serverless
- Cloud Functions pricing: https://yandex.cloud/ru/docs/functions/pricing
- API Gateway pricing: https://yandex.cloud/ru/docs/api-gateway/pricing
- Cloudflare R2 pricing: https://developers.cloudflare.com/r2/pricing/
- Cloudflare Workers Free limits: https://developers.cloudflare.com/workers/platform/limits/
- Node.js runtimes: https://yandex.cloud/ru/docs/functions/lang/nodejs
- YDB from Node.js Cloud Function: https://yandex.cloud/ru/docs/ydb/tutorials/connect-from-cf-nodejs
- API Gateway Cloud Functions integration: https://yandex.cloud/ru/docs/api-gateway/concepts/extensions/cloud-functions
- API Gateway rate limits: https://yandex.cloud/ru/docs/api-gateway/concepts/extensions/rate-limit


## Дополнение: ограничение запросов API Gateway

Не рассчитывайте на старую встроенную API Gateway rate-limit extension как на защиту бюджета: актуальная документация помечает прежнюю extension как deprecated/unsupported. До публичного запуска нужен проверенный механизм ограничения запросов на внешнем уровне (после проверки доступной защиты Yandex Smart Web Security/edge controls) плюс application-level ограничения по пользователю/IP/сессии в Function. Application-level limit защищает YDB и бизнес-операции, но сам по себе не предотвращает оплату уже принятого API Gateway запроса. Если в выбранном тарифе/конфигурации невозможно установить достоверный hard cap на входящий объём, абсолютную гарантию 500 ₽ дать нельзя; в таком случае публичный API не запускать до согласования безопасного варианта.


**Cloudflare account caveat:** R2 usage allowances are monthly and the current account's usage of R2 Class A/B and stored bytes must be checked. The code/config contains a Worker/R2 integration but does not prove it is deployed or that the account is on Workers Free. A Paid Workers subscription has a $5/month minimum and may exceed the entire 500 RUB target before Yandex usage is counted. Do not upgrade; confirm the plan before photo Worker deployment.
