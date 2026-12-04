# Бюджетная инфраструктура Easy 2.0 в Yandex Cloud

> **Жёсткое проектное ограничение: целевые регулярные расходы не выше 500 ₽ в месяц.**
> Старая конфигурация Managed PostgreSQL с двумя хостами (оценка консоли 11 882,88 ₽/месяц) отклонена и удалена из активного Terraform.

## Архитектура с оплатой по фактическому использованию

- GitHub Pages — текущий статический frontend остаётся без изменений.
- Yandex API Gateway — публичный HTTPS API-вход; первые 100 000 запросов в месяц не тарифицируются.
- Yandex Cloud Functions, Node.js 22 — backend запускается по запросу; первые 1 000 000 вызовов и 10 ГБ×час вычислений в месяц не тарифицируются.
- Yandex Managed Service for YDB, Serverless — транзакционная база без постоянно выделенных серверов; первые 1 000 000 RU и 1 ГБ хранения в месяц не тарифицируются.
- Существующий Cloudflare R2 — фотографии товаров через уже имеющийся Worker/bucket binding; бесплатный объём до 10 GB-month, 1 млн операций записи и 10 млн чтений в месяц при использовании R2 Standard.
- Сервисный аккаунт с минимальными правами для Cloud Functions.

**Не используем:** Managed PostgreSQL, Compute VM, NAT Gateway, VPC, Serverless Containers, Container Registry и постоянно запущенные экземпляры. Backend будет обращаться к YDB через service-account metadata authentication; пользовательская VPC не требуется. Cloud Functions Node.js 22 поддерживается Yandex Cloud.

## Free tier и контроль бюджета

Free tier суммируется на уровне платежного аккаунта и расходуется всеми привязанными облаками/организациями. Если другой проект уже использует эти квоты, для Easy останется меньший объём.

| Сервис | Ежемесячный бесплатный объём | После бесплатного объёма |
|---|---:|---:|
| API Gateway | 100 000 запросов | 142,30 ₽ / млн запросов |
| Cloud Functions | 1 000 000 вызовов + 10 ГБ×час | 18,97 ₽ / млн вызовов + 6,48 ₽ / ГБ×час |
| YDB Serverless | 1 000 000 RU + 1 ГБ хранения | 24,64 ₽ / млн RU; хранение — по тарифу |
| Cloudflare R2 Standard | 10 GB-month + 1 млн Class A + 10 млн Class B + бесплатный egress | $0.015/GB-month, $4.50/млн Class A, $0.36/млн Class B |
| Cloud Logging | 5 ГБ записи + 1 ГБ хранения | по тарифу |
| Исходящий интернет-трафик | первые 100 ГБ у перечисленных serverless-сервисов | по тарифу |

Цены приведены по официальной документации Yandex Cloud для России и включают НДС там, где это указано в источнике. Тарифы могут меняться.

### Целевые внутренние пороги (не лимиты тарификации Yandex)

Чтобы сохранить запас до бесплатных квот, ориентируемся на:
- не более 70 000 API Gateway запросов в месяц;
- не более 700 000 вызовов Cloud Functions;
- не более 700 000 RU в YDB;
- не более 0,7 ГБ данных в YDB;
- не более 7 GB-month в Cloudflare R2;
- не более 700 000 операций записи и 7 млн чтений R2; Worker Free — до 70 000 запросов в день (внутренний порог, не бесплатная квота Yandex).

Эти значения — бюджетные цели проекта. Они не являются подтверждённой фактической нагрузкой Easy. До миграции нужно измерить реальные запросы приложения, особенно realtime/listener и offline sync.

**Важно:** free tier — это не жёсткий денежный потолок. После превышения бесплатных объёмов списания продолжатся. Billing budget/alerts уведомляют о расходах, но сами по себе не гарантируют остановку списаний. Перед production нужно настроить мониторинг, rate limits, ограничения размера и проверку потребления квот.

## Ограничители, заложенные в Terraform

- YDB Serverless: `storage_size_limit = 1` (1 ГБ), `provisioned_rcu_limit = 0`, `throttling_rcu_limit = 0` — не включать платную выделенную производительность.
- Фотографии остаются в существующем Cloudflare R2 bucket `easy-stock-product-photos`; новый Yandex Object Storage bucket не создаётся.
- Не создаются VPC, NAT, Managed PostgreSQL, VM, Container Registry и контейнерные runtime.
- Скрипты Windows/Linux только выполняют `terraform init/fmt/validate/plan`; они не запускают `terraform apply`.

YDB storage cap ограничивает размер БД, но не является месячным бюджетным лимитом для API Gateway/Cloud Functions/RU. Rate limiting и usage monitoring нужно реализовать в API и настроить до публикации.

## Что ещё не создаётся на этом этапе

Terraform базового этапа создаёт только Serverless YDB, runtime service account и узкие IAM bindings. Фото продолжают храниться в существующем Cloudflare R2; его Worker пока нужно перевести с проверки Firebase-пароля на короткоживущую подписанную авторизацию от YDB backend. Cloud Function и API Gateway добавим после появления и тестирования YDB backend bundle, чтобы не публиковать пустой/нерабочий API.

Официальные документы:
- Free tier: https://yandex.cloud/ru/docs/billing/concepts/serverless-free-tier
- YDB Serverless pricing: https://yandex.cloud/ru/docs/ydb/pricing/serverless
- Cloud Functions pricing: https://yandex.cloud/ru/docs/functions/pricing
- API Gateway pricing: https://yandex.cloud/ru/docs/api-gateway/pricing
- Cloudflare R2 pricing: https://developers.cloudflare.com/r2/pricing/
- Cloudflare Workers Free limits: https://developers.cloudflare.com/workers/platform/limits/
- Node.js runtimes: https://yandex.cloud/ru/docs/functions/lang/nodejs
- Connecting Cloud Functions to YDB from Node.js: https://yandex.cloud/ru/docs/ydb/tutorials/connect-from-cf-nodejs

## Перед запуском

1. Убедитесь, что free tier не израсходован другими облаками, привязанными к тому же billing account.
2. Просмотрите текущие цены и лимиты в Yandex Cloud calculator.
3. Выполните план только после подготовки backend bundle.
4. Сначала покажите plan и оценку расходов; отдельно получите подтверждение пользователя перед любым `terraform apply`.

Никакие облачные ресурсы этим коммитом не создаются.


**Ограничение API Gateway:** не полагаться на устаревшую встроенную rate-limit extension как на месячный cost cap. До публичного запуска проверить текущие edge controls/Smart Web Security и добавить application-level throttling. Throttling внутри Function защищает YDB и бизнес-операции, но не отменяет стоимость уже принятого API Gateway запроса. Если hard cap на входящий трафик недоступен, не считать бюджет гарантированным.


**Cloudflare caveat:** Cloudflare Workers Free includes 100,000 requests/day and 10 ms CPU per invocation. The Workers Paid plan has a $5/month minimum charge and may consume or exceed the Easy budget by itself. The repository contains a Worker/R2 integration, but actual deployment and the current Cloudflare account plan have not been verified. Keep the Free plan; do not upgrade without explicit budget review.

**Photo Worker auth migration:** the current Worker checks raw Easy username/password against Firebase. Do not keep that after moving auth away from Firebase. The YDB backend must issue a short-lived signed upload token; the Worker must validate its signature, expiry, organization/store scope and allowed object key before writing to R2. Do not send raw Easy passwords to the Worker.
