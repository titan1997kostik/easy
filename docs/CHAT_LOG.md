# Easy — журнал проекта и перенос чата

Дата записи: 2026-12-04  
Репозиторий: https://github.com/titan1997kostik/easy  
Рабочая ветка: `easy-v2/yandex-cloud`

## ГЛАВНОЕ ПРАВИЛО ПРОЕКТА — ТОЧНАЯ КОПИЯ EASY

**Easy 2.0 должен быть не новым дизайном и не упрощённым аналогом, а максимально точной копией действующего Easy.** Для пользователя должны остаться привычными внешний вид, навигация, названия разделов и вкладок, расположение элементов, кнопки, формы, таблицы, модальные окна, порядок действий, права доступа, расчёты, проверки, сообщения, отчёты и поведение на телефоне/компьютере.

**Меняем только технологическую основу:** вместо Firebase и прежних механизмов хранения/синхронизации — целевая инфраструктура Yandex Cloud. Нельзя по собственной инициативе менять дизайн, переименовывать или переставлять разделы, удалять кнопки, сокращать сценарии, заменять реальные экраны заглушками либо «улучшать» привычный UX.

Каждый блок разработки начинается со сравнения соответствующего участка действующего приложения и заканчивается проверкой визуального и поведенческого соответствия. Тесты API сами по себе не подтверждают визуальную/функциональную идентичность. Непроверенные отличия фиксируются как незакрытая работа; полное соответствие нельзя объявлять до прохождения сравнения старой и новой версии на desktop/mobile и под ролями администратора/продавца.

Работа ведётся по одному законченному блоку за запрос. Для каждого блока сверяются оригинальные подписи и элементы, состояния, валидация, ошибки, права и весь пользовательский сценарий. Если поведение legacy неясно, сначала исследуется исходный код/реальная реализация, а не придумывается новое.

Это правило относится к интерфейсу и функциональному поведению. **Оно не меняет отдельное решение о чистом старте базы и не разрешает импорт старых пользовательских/бизнес-данных:** изменение решения о переносе данных возможно только по отдельному явному согласованию.


> Это безопасная сводка решений и состояния проекта для продолжения в новом чате, а не дословная выгрузка всей переписки. Полный сырой диалог не доступен мне как единый экспортируемый файл. Секреты, пароли, токены, ключи и персональные данные намеренно не включаются.

## Цель проекта

Перенести действующее приложение Easy на Yandex Cloud, сохранив внешний вид, все экраны, функции, бизнес-логику, роли, расчёты, процессы и поведение офлайн-режима. Это должен быть функциональный и визуальный клон текущего приложения, а не упрощённый редизайн.

Старое приложение должно продолжать работать, пока новая версия разрабатывается и проходит проверку. Работы выполняются в ветке `easy-v2/yandex-cloud`; ветку `main` и действующий production не менять до успешной проверки и отдельного решения о переключении.

## Что уже сделано в GitHub

Создана рабочая ветка `easy-v2/yandex-cloud` и добавлены:
- `docs/EASY2_MIGRATION.md` — план миграции и критерии приёмки;
- `docs/CHAT_HANDOFF.md` — подробная передача контекста следующему чату;
- `infra/yandex-cloud/*` — предварительный Terraform-набор и инструкции для Windows/Linux.

Ссылки:
- [Рабочая ветка](https://github.com/titan1997kostik/easy/tree/easy-v2/yandex-cloud)
- [Инструкция для нового чата](https://github.com/titan1997kostik/easy/blob/easy-v2/yandex-cloud/docs/CHAT_HANDOFF.md)
- [Инфраструктурные черновики](https://github.com/titan1997kostik/easy/tree/easy-v2/yandex-cloud/infra/yandex-cloud)

Важно: Terraform-файлы — только черновик. Они не проверялись командой Terraform и не применялись. Ресурсы Yandex Cloud пока не созданы. Сначала требуется проверить provider schema, авторизацию, сетевые настройки, выполнить fmt/validate/plan и обсудить стоимость конкретного плана. Никаких платных ресурсов не создавать без отдельного подтверждения пользователя после показа конфигурации и ориентировочных расходов.

## Что выяснено о приложении

Текущая версия использует Firebase Realtime Database для данных, Cloudflare R2 Worker для загрузки файлов/фото, MQTT для сигналов обновления и статуса присутствия, а также service worker, IndexedDB/localStorage и локальную очередь операций для офлайн-режима.

Новая архитектура предполагает:
- Yandex Managed PostgreSQL — транзакционные данные;
- Yandex Object Storage — сайт, фото, файлы, экспорты и резервные копии;
- Node.js backend — серверные операции и правила бизнеса;
- API Gateway — API для клиента;
- совместимый слой операций, сохраняющий атомарные обновления, транзакции, идентификаторы, подписки/обновления и офлайн-сценарии.

Простой CRUD API не сохранит поведение текущего приложения. Перед миграцией нужно получить свежий экспорт работающей Firebase-базы и список/экспорт файлов R2; уже закоммиченный JSON-export не считать актуальным production-снимком.

Android-приложение является WebView-обёрткой. Менять его URL и доверенный домен только после того, как новая версия сайта пройдёт функциональное тестирование.

## Данные и доступы

Пользователь ранее сообщил идентификаторы целевого облака и каталога, активный статус биллинга и подтвердил наличие целевого облака среди привязанных облаков биллинга. Эти значения уже записаны в `docs/CHAT_HANDOFF.md`; в новом чате повторно спрашивать их не нужно.

Пользователь работает на Windows и предпочитает, чтобы помощник выполнял максимум работы непосредственно в репозитории, оставляя ему только необходимые действия в браузере/консоли и явное подтверждение платных операций.

Не просить пользователя присылать пароли, IAM-токены, OAuth-токены, приватные ключи, service-account keys, Terraform state или plan-файлы в чат.

## TinyFish / вход в Yandex Cloud — текущий статус

Пользователь подтвердил подключение TinyFish и разрешил открыть окно входа в Yandex Cloud.

Пользователь сохранил отдельную защищённую сессию TinyFish для Yandex Cloud. Авторизация подтверждена фактическим входом в консоль. Одноразовые setup URL, cookies и данные сессии в GitHub не сохранять.

Read-only осмотр 2026-12-04 подтвердил Cloud ID `b1gqbp89r7p9jt0khnf4`, Folder ID `b1g58ujr40mhcko2gtsh`, регион `ru-central1`. В каталоге пока нет сетей/подсетей, Managed PostgreSQL, Object Storage buckets, Container Registry, Serverless Containers и API Gateway.

В форме создания подсети доступны зоны `ru-central1-a`, `ru-central1-d`, `ru-central1-e`, `ru-central1-f`; `ru-central1-b` временно отключена для создания ресурсов. В форме PostgreSQL доступны версии 15–19; в Terraform оставлена версия 17. Наименьший показанный Standard preset — `s3-c2-m8` (2 vCPU / 8 GB на хост). Стандартный кластер — два хоста (a,d), network SSD 20 GB, ориентир консоли **11 882,88 ₽/месяц с НДС**. Это оценка интерфейса, не окончательный счёт.

Terraform-черновик обновлён на четыре доступные зоны `a,d,e,f`, два PostgreSQL-хоста в зонах `a,d` и preset `s3-c2-m8`. Платные ресурсы не создавались; обязательны проверка Terraform fmt/validate/plan и отдельное согласование бюджета перед apply.

## Безопасность репозитория

При осмотре репозитория обнаружено, что он был публичным и содержал экспорт базы с данными сотрудников, а также чувствительные поля; в исходнике были встроенные проверки учётных данных. Не копировать реальные значения credentials в документацию, чат, логи или новые коммиты. Не создавать новые публичные выгрузки. Рекомендуется сделать репозиторий приватным и заменить учётные данные, которые могли попасть в опубликованный код/экспорт. Эта рекомендация не меняет согласованную цель проекта — точную миграцию Easy.

Поскольку репозиторий публичен, этот журнал намеренно содержит только проектную сводку. Не добавлять в него сырой диалог, пароли, персональные данные, токены или содержимое закрытых облачных сессий.

## Согласованный порядок дальнейшей работы

1. Пользователь завершает вход Yandex Cloud через TinyFish и нажимает Save profile.
2. Помощник проверяет доступ к консоли и только читает текущее состояние облака.
3. Помощник повторно проверяет Terraform-черновик и исправляет его до проверяемого плана.
4. Разрабатывает backend и слой совместимости с Firebase API, схему PostgreSQL и тесты ключевых операций.
5. Проектирует миграцию данных и фото с проверкой полноты/сверки.
6. Выполняет функциональное тестирование на новой версии, включая несколько устройств и офлайн-режим.
7. После успешной проверки согласовывает с пользователем стоимость и точный перечень платных ресурсов и получает отдельное подтверждение перед созданием.
8. Переключает веб/Android-клиенты только после подтверждения функционального соответствия и сверки данных.

## Как продолжить в новом чате

Отправить первым сообщением:

> Продолжаем проект Easy. Прочитай `docs/CHAT_HANDOFF.md` и `docs/CHAT_LOG.md` из ветки `easy-v2/yandex-cloud`. Наша цель — полный визуальный и функциональный клон действующего Easy на Yandex Cloud. Продакшен `main` не менять. TinyFish подключён; я должен был войти в Yandex Cloud через сохранённый профиль. Продолжай с проверки доступа и состояния облака, не создавай платные ресурсы без предварительного согласования.



## Дополнение к состоянию на 2026-12-04

После повторной проверки Terraform в `infra/yandex-cloud/main.tf` закреплён Yandex provider `0.257.0`, добавлена подсеть `ru-central1-e`, а в README/Windows guide отражены требования к версии provider. Официальные release notes указывают, что PostgreSQL `password_wo` появился в provider `0.217.0`; Serverless Containers требуют подсети во всех доступных зонах. Однохостовый PostgreSQL в текущем черновике не обеспечивает HA и не покрывается SLA. Terraform CLI в текущей среде помощника отсутствует: `fmt`, `validate` и `plan` ещё не выполнялись. Облачные ресурсы не создавались.


Корректировка версии provider: после проверки официальной страницы GitHub Releases и `CHANGELOG.md` репозитория `yandex-cloud/terraform-provider-yandex` закрепление уточнено с ошибочного `0.258.0` на существующий `0.257.0` (релиз от 1 декабря 2026 г., актуальный последний релиз, найденный на 4 декабря 2026 г.). Документация ресурса в tag `v0.257.0` подтверждает наличие `password_wo` и `password_wo_version`; для write-only аргументов необходим Terraform CLI 1.11+. 


Отдельно: на 4 декабря 2026 года консоль Yandex Cloud была проверена через TinyFish в режиме только чтения. Список ресурсов и доступные зоны записаны выше; ни одна форма создания не была отправлена. Следующий этап — перепроверить и выполнить Terraform fmt/validate/plan, затем продолжить разработку Node.js backend и схемы совместимости с Firebase RTDB.


Уточнение сети: документация provider v0.257.0 указывает, что `config.access.serverless` разрешает доступ к Managed PostgreSQL из Yandex Cloud Functions, а не является механизмом подключения Serverless Containers. Этот блок удалён из Terraform. Для Serverless Containers используется VPC user network и service subnet `198.19.0.0/16`; документация требует подсети во всех availability zones. Так как зона `ru-central1-b` временно заблокирована для создания подсетей, private networking для Container → PostgreSQL остаётся блокером до подтверждения Yandex Cloud. Ничего не развёртывалось.



## Обновление 2026-12-04 — инфраструктура и backend

TinyFish подтвердил вход и проверил каталог Yandex Cloud только в режиме чтения: ресурсов пока нет. В форме PostgreSQL подтверждены доступные зоны, версия, минимальный стандартный класс и оценка затрат; зона `ru-central1-b` временно недоступна для создания подсетей. Поэтому сеть для Serverless Containers пока остаётся блокером по требованию подсетей во всех зонах. Платные ресурсы не создавались.

Terraform provider закреплён на `0.257.0`, preset PostgreSQL изменён на `s3-c2-m8`, кластер в черновике имеет два хоста в зонах `a,d`, подсети `a,d,e,f`. GitHub Actions успешно прошёл `terraform fmt -check`, `init -backend=false`, `validate` (run 47296538926); реальный `terraform plan` ещё не запускался.

Добавлен initial Node.js backend scaffold: миграция PostgreSQL, auth/session schema с password hash, JSONB RTDB roots, durable events, idempotency receipts, import runs, Firebase-compatible path/push ID helpers, scrypt helpers и health-only HTTP server. Бизнес/API маршруты не включены до реализации серверной авторизации и role/org/store policy. `docs/EASY2_BACKEND_CONTRACT.md` описывает совместимость и критерии запуска.

Backend CI run 47297260493 завершился успешно: JavaScript syntax check и все 15 unit-тестов прошли. Начальный прогон выявил ошибочное ожидание в одном тесте; после исправления повторный прогон успешен.


Составлена инвентаризация Firebase в `docs/EASY2_FIREBASE_INVENTORY.md`: зафиксированы корневые ветки данных, вложенные org/store пути, реальные счётчики `ref/set/update/remove/push/transaction/once/on/off`, query-поля и требования к сверке. Инвентаризация извлечена из `index.html`, `stock.js`, `backup-tools.js`; свежий live export всё ещё нужен для подтверждения полноты и текущего состава данных.


## 2026-12-04 — обязательное решение бюджета и смена архитектуры

Пользователь установил целевой потолок регулярных расходов: **не более 500 ₽ в месяц на всё приложение**. Оценка Managed PostgreSQL в консоли Yandex Cloud — 11 882,88 ₽/месяц включая НДС за минимальный стандартный двухузловой кластер — отвергнута. Этот PostgreSQL вариант удалён из активной Terraform-конфигурации и не должен снова предлагаться как базовый.

Выбран serverless-подход:
- GitHub Pages — оставить frontend.
- Yandex API Gateway — будущая HTTPS точка входа.
- Yandex Cloud Functions Node.js 22 — backend on-demand, без prepared/min instances.
- Yandex Managed Service for YDB Serverless — данные, on-demand RU, без provisioned RCU.
- Приватный Yandex Object Storage bucket — max 1 GiB.
- Runtime service account — узкие права на YDB, bucket, logs.

Не создавать Managed PostgreSQL, Compute VM, NAT, VPC, Serverless Containers, Container Registry или always-on compute. Cloud Function и API Gateway будут добавлены после реализации и тестов YDB backend. Новый Terraform создаёт только YDB, private bucket, service account и IAM.

В Terraform YDB выставлен storage_size_limit=1, provisioned_rcu_limit=0, throttling_rcu_limit=0. Бакет закрытый, max_size=1 GiB, versioning выключен. deploy.ps1/deploy.sh переписаны в plan-only режим: init/fmt/validate/plan, без terraform apply. Новый Terraform CI прошёл успешно (run 47298588281). Это fmt/init/validate, не реальный cloud plan. **Облачные ресурсы не создавались.**

Free tier YDB, Functions, API Gateway, Object Storage и Logging общий на уровне billing account; другие облака/проекты могут расходовать эти квоты. Free tier не является hard spend cap, bill под 500 ₽ ещё не гарантирован. До production обязательны измерения API calls, Functions invocations/GB-hour, YDB RU/storage, Object Storage operations/storage, logs; внутренние пороги описаны в docs/EASY2_BUDGET_PLAN.md. Billing alerts не останавливают ресурсы.

Создан docs/EASY2_BUDGET_PLAN.md с тарифными бесплатными объёмами, ориентировочными ставками после превышения, внутренними usage ceilings и обязательными cost gates. docs/CHAT_HANDOFF.md получил приоритетное актуальное состояние для будущих чатов. infra/yandex-cloud/README.md и WINDOWS.md обновлены.

Backend подмодуль пока остаётся PostgreSQL prototype (pg pool, SQL migrations/schema), health-only HTTP service, generic Firebase path/push-ID/scrypt helpers; он не является целевым production backend. Backend CI run 47297260493 прошёл: syntax checks и все 15 unit tests. Нужно заменить PostgreSQL части на YDB SDK/YQL, реализовать auth/role-org-store checks, transactional domain operations, idempotency, batched realtime cursor sync и Cloud Function/API Gateway.

Старое приложение и main не трогать. Все работы вести в easy-v2/yandex-cloud. Повторно не запрашивать уже известные Cloud ID, Folder ID, billing status, Windows setup. Перед любым terraform apply сначала показать точный plan и текущий itemized estimate, получить отдельное согласие пользователя.


Дополнение к budget-plan: старая API Gateway rate-limit extension в актуальной документации помечена как deprecated/unsupported. Application-level throttling внутри Function защищает БД, но не исключает плату за запросы, которые уже принял Gateway. До production проверить текущие edge controls/Smart Web Security и не обещать абсолютный cost cap 500 ₽ без работающего входящего ограничения.


## 2026-12-04 — фото остаются в существующем Cloudflare R2

Дополнительно проверены официальные цены Cloudflare. Принято не создавать Yandex Object Storage bucket на первом этапе: сохранить существующий код Worker/R2 и использовать R2 Standard free tier (10 GB-month, 1 млн Class A, 10 млн Class B, бесплатный egress). Workers Free предоставляет 100 000 запросов/день и 10 ms CPU на вызов; Workers Paid имеет минимум $5/месяц и может нарушить бюджет 500 ₽. Deployment Worker и фактический план пользователя не подтверждены — это нужно проверить.

Текущий Worker проверяет Easy username/password через Firebase. Перед отключением Firebase его необходимо обновить: YDB backend выдаёт короткоживущий подписанный upload token; Worker проверяет подпись, expiry, org/store scope и key prefix. Raw password не передавать. Terraform упрощён до YDB Serverless + runtime service account + YDB/logging IAM. Yandex Object Storage resource, bucket IAM, variables и outputs удалены. CI должен повторно проверить новую конфигурацию.


## Финальная проверка CI после удаления Yandex photo bucket — 2026-12-04

Новая Terraform-конфигурация без Yandex Object Storage прошла run 47299507168: setup, checkout, Terraform setup, fmt-check, init, validate — success. Backend run 47299658292: install, syntax, tests — success. Live terraform plan/apply не запускались. Cloud resources не создавались. `main` не менялся.


Актуализация миграционной и backend документации: заменена первоначальная PostgreSQL/JSONB модель на YDB Serverless с партиционированием по root/entity key; R2 Worker сохраняется для фото, Firebase-password flow заменяется signed token от YDB backend. Backend CI run 47299874347 passed; Terraform CI 47299507168 passed после удаления Yandex photo bucket. No live plan/apply.


Проверка документации: исправлена неточная формулировка про R2, добавлен внутренний порог Worker до 70 000 запросов/день и предупреждение про Workers Paid ($5/month minimum). Текущий тариф Cloudflare и фактический deploy Worker не подтверждены, проверить перед запуском.


## Финальная CI проверка plan-only скриптов — 2026-12-04

После исправления описаний ожидаемых ресурсов в deploy.ps1/deploy.sh оба последних Terraform CI запуска завершились успешно: 47300199288 и 47300194069. На финальном run 47300199288 все шаги setup, checkout, Terraform setup, fmt-check, init -backend=false и validate завершились success. Backend CI 47299874347 также прошёл syntax and tests.

Активная Terraform-конфигурация создаёт только четыре ресурса: YDB Serverless database, runtime service account, YDB database IAM member и folder logging writer. В ней нет PostgreSQL, Yandex Object Storage, VPC, NAT, Container Registry или Cloud Functions/API Gateway (их добавят после готовности YDB backend). Скрипты только plan, не вызывают apply. Реальный plan/apply не выполнялись, в Yandex Cloud ничего не создавалось. main не изменён.


## 2026-12-04 — окончательное уточнение пользователя: только Yandex Cloud для хранения

Пользователь явно исправил предыдущее ошибочное предложение сохранить Cloudflare R2: Easy 2.0 должен использовать **Yandex Cloud как единый облачный провайдер хранения**. R2 не нужен и не входит в целевую архитектуру. Предыдущие заметки про сохранение R2 считать устаревшими.

Единая инфраструктура:
- YDB Serverless — структурированные/транзакционные данные.
- Yandex Object Storage STANDARD — все фото, вложения, архивы и файлы.
- Cloud Functions Node.js 22 + API Gateway — backend и API.
- GitHub Pages — текущий frontend до переключения.
- Один runtime service account с правами на YDB, конкретный Object Storage bucket и Cloud Logging.

Terraform снова содержит Yandex Object Storage bucket: private, max_size=1 GiB, versioning off, CORS для GitHub Pages/local dev; IAM binding storage.editor для runtime service account. YDB storage_size_limit=1 GiB. Managed PostgreSQL, VPC, NAT, Serverless Containers и Container Registry не создаются. Deploy scripts remain plan-only.

Тарифная проверка 2026-12-04: Object Storage STANDARD — 1 GB-month, 10k PUT/POST/PATCH/LIST, 100k GET/HEAD/OPTIONS и 100 GB egress free monthly; YDB — 1M RU + 1GB storage + two latest complete automatic backups; Cloud Functions — 1M calls + 10 GB-hour; API Gateway — 100k requests; Cloud Logging — 5GB ingestion + 1GB storage. Free tier shared across the billing account and is not a hard spend cap. Budget <=500 RUB remains a target; measure actual traffic and check other clouds' quota usage.

Файлы из старой Cloudflare R2/Worker интеграции — только legacy migration source. Нужно экспортировать, перенести в Yandex Object Storage, сверить object counts/SHA-256, переключить frontend/backend и только после проверки вывести старую интеграцию из эксплуатации. Не проектировать две файловые площадки.

Для S3 API Yandex рекомендует IAM-token auth для сервисного аккаунта. IAM token не передавать браузеру. Pre-signed URLs требуют static access keys; first implementation can proxy transfers via backend IAM-token auth until secure key storage/rotation is designed. CI rerun required after Terraform update; no live plan/apply and no cloud resources created.


## 2026-12-04 — CI confirmed after restoring Yandex Object Storage

Terraform CI runs 47300957732 and 47300950263 both completed successfully: formatting check, provider init without backend, and Terraform validate all passed with `yandex_ydb_database_serverless`, private `yandex_storage_bucket`, runtime service account, YDB database IAM member, bucket IAM binding and logging IAM member.

Final target is Yandex Cloud only: YDB Serverless for structured data + Yandex Object Storage for all files. R2 is not to be used; previous R2-retention recommendation was an error and is superseded. Legacy R2/Worker code is only a source to export/migrate, verify checksums, then retire. Terraform scripts remain plan-only. No authenticated live plan/apply and no cloud resource creation. Production/default `main` unchanged.


## 2026-12-04 — closeout / handoff for the next chat

Проведена повторная сверка состояния GitHub перед завершением чата. Работа ведётся только в `easy-v2/yandex-cloud`; head до этих двух документационных коммитов: `fc989d03642aec66f77738e094f6cb19996c0d49`. `main` проверен отдельно и остался на `0eb7932064cd8f105d5f43969d303ae050b04d01`.

Зафиксировано и подтверждено окончательное решение пользователя: **в Easy 2.0 все данные и файлы хранятся только в Yandex Cloud. Cloudflare R2 не используется.** Существующий R2/Worker-код — только legacy-источник для экспорта файлов; после переноса в Yandex Object Storage нужно сверить количество объектов и SHA-256, переключить приложение и вывести legacy-интеграцию из эксплуатации. Гибридное хранение не проектировать.

Целевая архитектура: GitHub Pages (переходный frontend), Yandex API Gateway и Cloud Functions Node.js 22 (будущий API/backend), YDB Serverless (структурированные и транзакционные данные), приватный Yandex Object Storage STANDARD (все фото/файлы). В Terraform описаны YDB с лимитом хранения 1 GiB, приватный bucket с лимитом 1 GiB и выключенным versioning, runtime service account и IAM-права на YDB, bucket и logging. PostgreSQL, VPC, NAT, Serverless Containers и Container Registry не входят в выбранную конфигурацию.

Подтверждены безопасные правила Object Storage: S3 API вызывается backend-ом с IAM token runtime service account; токен не передавать браузеру. Не добавлять статические ключи или pre-signed URLs без спроектированного безопасного хранения/ротации. Начальную загрузку и скачивание можно проксировать через backend.

Бюджетная цель остаётся **не более 500 ₽/месяц**, но free-tier квоты общие для всего billing account и не являются жёстким ограничителем расходов. Нельзя обещать гарантированный платёж до проверки остатка квот и измерения фактической нагрузки.

Проверены CI-запуски:
- Terraform `47300957732` — success.
- Terraform `47300950263` — success.
- Backend `47300884311` — success (синтаксис JS и unit tests; в проектных заметках указано 15 тестов).

Terraform CI — это fmt/init/validate, **не** authenticated live plan. Оба deploy-скрипта остаются plan-only и не содержат `terraform apply`. Live plan/apply не проводились, ресурсы в Yandex Cloud не создавались. Backend пока остаётся PostgreSQL prototype + health-only HTTP server; для production его нужно перевести на YDB SDK/YQL. Изменений в `main` нет.

Документы ветки актуализированы/согласованы: `docs/CHAT_HANDOFF.md`, `docs/CHAT_LOG.md`, `docs/EASY2_BUDGET_PLAN.md`, `docs/EASY2_MIGRATION.md`, `docs/EASY2_BACKEND_CONTRACT.md`, `backend/README.md`, `infra/yandex-cloud/README.md`, `infra/yandex-cloud/WINDOWS.md`, а также Terraform и deploy scripts в `infra/yandex-cloud/`.

Следующий шаг без повторения проверок: разрабатывать YDB backend (YQL/schema, auth и role/org/store enforcement, транзакции, idempotency, batched/cursor sync), затем backend-прокси для Object Storage; только после тестов подключать Cloud Function и API Gateway. Перед любым `terraform apply` обязательны свежий authenticated plan, смета, проверка shared quota и отдельное согласие пользователя. `main` и production не трогать.


## 2026-12-04 — YDB backend foundation implementation pass

В рабочей ветке `easy-v2/yandex-cloud` выполнен начальный переход backend с PostgreSQL prototype на YDB SDK/YQL. Добавлены:
- клиент YDB на `@ydbjs/core`, `@ydbjs/query`, `@ydbjs/auth`;
- схема YDB версии 006: entities по original Firebase root/first-child key, change cursor tables, auth users/sessions, idempotency, import run tracking;
- начальный YDB RTDB persistence adapter с get/set/update/remove/push/cursor; root-level multipath update обрабатывается транзакцией;
- auth foundation: scrypt login verification, HMAC access tokens, rotating refresh tokens, revocation/session validation, deleted-user ledger checks, sanitized profile; super-admin flag хранится на сервере;
- gated auth endpoints: login/refresh/logout/me; публичное включение выключено по умолчанию;
- private Yandex Object Storage helper с backend-only IAM Bearer auth, org/store prefix, traversal guard, MIME allowlist и 10 MiB cap;
- dry-run-first Firebase import utility с SHA-256, plaintext password redaction/password hashing, duplicate username check и обязательным явным confirmation для apply;
- bootstrap utility для создания нового initial super-admin через отдельно заданные локально env vars и явное подтверждение.

README backend обновлён. В `package.json` добавлены команды для YDB schema, Firebase import и initial admin bootstrap. Старые PostgreSQL файлы оставлены как исторический материал, не как production dependency.

Backend CI run `47304996230` завершился success на commit `cfcfa67feec5315e5b269284a731a354c03ac468`: syntax checks успешны, **38 tests passed, 0 failed**. Terraform checks `47300957732` и `47300950263` ранее прошли fmt/init/validate.

Критически важно: это только backend foundation и unit tests, не работающий production rollout. В Yandex Cloud ресурсы не созданы; authenticated Terraform plan/apply не проводились; schema не применялась к live YDB; свежий Firebase export и импорт не запускались; R2 object migration не делалась. Frontend по-прежнему напрямую использует Firebase RTDB и старый R2 code. У backend отсутствуют публичные data routes, strict role/org/store policy, realtime/query/transaction compatibility and financial/stock domain commands. Auth endpoints intentionally remain disabled by default.

Следующие этапы: дописать и протестировать Firebase-compatible API или клиентскую замену; role/org/store authorization; server-side transactions and idempotent offline replay; Object Storage HTTP integration; real YDB integration tests; Gateway/Function deploy bundle and abuse/metering; fresh data + photo migration; full frontend/Android/offline parity. Перед apply нужен fresh authenticated plan, cost estimate, billing quota review и отдельное согласие пользователя. `main` остался неизменным.



## 2026-12-04 — продолжение: YDB auth и Yandex Object Storage signed photo flow

После подключения безопасной сессии консоли выполнен read-only осмотр target folder: YDB `easy-v2-data` отсутствует, Object Storage bucket `easy-v2-assets-b1gqbp89r7p9jt0khnf4` отсутствует, бюджетные alerts не видны. Никакие облачные ресурсы не создавались и не менялись.

В backend добавлена безопасная основа для фото в закрытом Yandex Object Storage:
- seller org определяется через `stores_data` и `store_orgs_data`; super-admin может выбрать существующую org;
- photo object keys ограничены `stock-products/<org>/<product>/<uuid>.<ext>`; чтение дополнительно проверяет запись продукта в той же org;
- backend запрашивает Yandex ephemeral access keys для фиксированного отдельного signer service account;
- каждая временная session policy даёт только exact-object `s3:PutObject` или `s3:GetObject`;
- upload выдаёт presigned POST на 5 минут с JPEG/PNG/WebP и max 8 MiB; GET ссылки живут 3 минуты; ephemeral credentials запрашиваются на 15 минут;
- API endpoints `/v1/files/upload-policy` и `/v1/files/download-urls` защищены DB-backed Bearer session и feature gates; feature gates оставлены выключенными;
- файлы идут напрямую из браузера в Yandex Object Storage, так как API Gateway ограничивает request/response 2,5 MB;
- Terraform описывает отдельные runtime и storage-signer service accounts; bucket остаётся private.

Добавлен документ `docs/EASY2_PHOTO_STORAGE_MIGRATION.md` с форматом старых R2 объектов, browser upload/read flow и проверками перед cutover. Обновлены backend README, infrastructure README/WINDOWS, backend contract, migration plan и budget plan.

CI:
- Backend [47309088608](https://github.com/titan1997kostik/easy/actions/runs/47309088608) — success, **52 tests passed, 0 failed**, в том числе AWS SDK presigned signing smoke tests.
- Terraform [47308493230](https://github.com/titan1997kostik/easy/actions/runs/47308493230) — success: fmt/init/validate.
- `main` по-прежнему не менялся.

Production cutover НЕ сделан: backend data routes/RTDB compatibility, server-side financial/stock transactions, Function/Gateway deployment and ingress abuse controls не готовы; frontend всё ещё использует Firebase RTDB и R2; свежие Firebase/R2 export/import/checksum tests не делались; live YDB schema не применялась; ресурсов Yandex в target folder нет. Публичные flags auth/files остаются false. Перед `terraform apply` обязательны свежий authenticated plan, смета и отдельное согласие пользователя.


## 2026-12-04 — YDB store cursors, RTDB empty-node semantics and retryable transactions

В рабочей ветке easy-v2/yandex-cloud обновлён YDB persistence adapter:
- схема повышена до v007; добавлена easy_root_state с монотонным счётчиком событий на каждый Firebase root;
- event IDs теперь fixed-width 20-digit numeric cursors, выделяются внутри транзакции, а не строятся из локальных часов/случайных идентификаторов экземпляра Function;
- при root snapshot replacement и root removal записываются remove events для каждого предыдущего child scope, плюс события root cursor;
- get(root) для отсутствующего/пустого узла возвращает null; пустые объекты/массивы нормализуются в null; после удаления последнего потомка пустые parent nodes удаляются;
- multipath update проверяет пересечение путей и атомарно обновляет связанные child scopes в одной транзакции;
- YDB write batches, refresh-token rotation и import batches используют SDK idempotent transaction option; refresh token создаётся до retry callback для стабильного результата повторов.

Добавлен fake-YDB тестовый слой, который проверяет root/child reads, atomic multipath update, cursor ordering, root replacement/removal notifications, null collapse и rollback oversized entities.

Backend CI [47310988940](https://github.com/titan1997kostik/easy/actions/runs/47310988940) — **60 tests passed, 0 failed** на commit e326ecc2fbce797a4c169ca3885be1218f1db01e. Terraform validation [47308493230](https://github.com/titan1997kostik/easy/actions/runs/47308493230) прошёл fmt/init/validate на commit e7691033e3ce71c0d07ce06c1673683064cdf493.

Это не live deployment: YDB/Bucket отсутствуют в target folder, нет authenticated terraform plan/apply, live YDB schema не применялась, Firebase/R2 export/import/copy не выполнялись. Frontend по-прежнему использует Firebase RTDB и legacy R2. Полная query/listener/transaction/offline совместимость, business domain commands, ingress controls, live YDB tests и client cutover остаются обязательными. Публичные auth/files flags выключены; main неизменён.



## 2026-12-04 — correction: temporary S3 session token in presigned form/URL

Уточнена модель передачи временных credentials: Yandex ephemeral access key состоит из access key ID, secret и session token. AWS-compatible presigned POST/GET обязательно включает session token как form field или query parameter. Значит, утверждение, что session token никогда не попадает в browser, было неточным.

Безопасная граница теперь формулируется правильно: raw runtime IAM token и ephemeral secret access key браузеру не передаются; session token передаётся только встроенным в краткоживущую presigned форму/URL, где он ограничен точным object key/action policy и сроком действия. Весь URL/POST form считается bearer secret: не логировать, не сохранять как durable data и не использовать после TTL.



## 2026-12-04 — revision-aware reads and compare-and-set primitive

В YDB store добавлены:
- getVersioned(path) — возвращает value и текущую revision по child entity;
- compareAndSet(path, expectedRevision, value) — атомарно применяет запись только при совпадении версии, возвращая committed/value/revision;
- tombstone revision берётся из последнего события easy_change_events, поэтому удаление и повторное создание записи не сбрасывает версию к нулю.

Эти методы дают серверную основу для optimistic Firebase transaction callback, но браузерный transaction adapter, retries callback logic и API route ещё не реализованы. Для CAS не включён автоматический callback retry без idempotency receipt.

Backend CI [47312043302](https://github.com/titan1997kostik/easy/actions/runs/47312043302) — success: **62 tests passed, 0 failed**. Отдельный более ранний run на промежуточном коммите был failure из-за отсутствовавшего fake-YDB matcher для новой query; после исправления тестовый run на актуальном head успешен.



## 2026-12-04 — idempotent CAS receipts for client retries

Метод compareAndSet расширен обязательными authenticated userId и idempotencyKey:
- request hash строится по нормализованному path, expected revision и value;
- проверка предыдущего receipt и запись результата в easy_idempotency выполняются внутри одной YDB транзакции;
- повтор того же запроса с тем же user/key возвращает прежний result без повторной записи события;
- reuse того же ключа с другим payload/revision отклоняется;
- при новой оценке callback после revision conflict клиент должен выдать новый idempotency key, а повтор идентичного HTTP запроса — использовать прежний.

Backend CI [47312370840](https://github.com/titan1997kostik/easy/actions/runs/47312370840) — success, **62 tests passed, 0 failed**. Это пока низкоуровневый CAS-примитив: browser Firebase transaction adapter и data HTTP route не реализованы.



## 2026-12-04 — user decision: build a completely clean Easy 2.0

Пользователь предложил начать приложение полностью с чистого листа. Зафиксировано: проблема подключения к Yandex Cloud не в объёме уже загруженных данных. Текущий UI напрямую зависит от Firebase RTDB transactions/listeners/offline behavior и старого R2 Worker photo contract, поэтому простой swap URL базы не сработает. Выбран greenfield путь без импорта старых данных.

Созданы:
- отдельный frontend `easy2/` без старых Firebase/R2 подключений; пока это статический shell без фейковых данных, login disabled до настройки HTTPS API;
- отдельная доменная YDB схема `backend/src/clean/schema.js` с `app_*` таблицами для организаций/магазинов/пользователей, товаров/остатков/движений, продаж/оплат/возвратов, кассы/расходов/зарплат/смен, поставщиков/закупок, задач/настроек, audit/idempotency/change feed;
- clean auth/session service только на `app_users` и `app_auth_sessions`;
- dry-run-first bootstrap нового super-admin, без копирования старых аккаунтов;
- clean handler и Cloud Function entry point на `backend/src/clean/handler.js`, feature flag выключен;
- `docs/EASY2_CLEAN_START.md` с правилами clean start, Windows preview и этапами запуска.

Старый root `index.html`, Firebase data, Android wrapper и legacy R2 файлы не изменялись и не удалялись. Никакие старые данные не мигрируются автоматически. GitHub Pages и Android URL не переключались.

CI на момент этой записи: исправлен тест clean schema (название таблицы `app_store_shifts`); последняя проверка для commit `8179371ff08ca63bdc3198a79b9df90774e60b0f` выполнялась. Обновить результат CI после завершения.

Yandex target folder всё ещё без YDB database и Object Storage bucket. Authenticated Terraform plan/apply, database schema apply, bootstrap admin, Function/Gateway deployment and production cutover не запускались. 500 RUB/month остаётся целью, не hard cap. `main` и старая production app остаются нетронутыми.


## 2026-12-04 — clean start CI confirmed

Clean-start implementation CI run [47313570780](https://github.com/titan1997kostik/easy/actions/runs/47313570780) завершился success на commit `8179371ff08ca63bdc3198a79b9df90774e60b0f`: JS syntax checks (включая `easy2/app.js`) и **75 unit tests passed, 0 failed**.

В clean YDB schema устранены дубли таблиц и синтаксическая ошибка; тесты проверяют, что DDL создаёт только доменные `app_*` таблицы и не содержит Firebase root store. Старая production версия не заменялась.



## 2026-12-04 — final clean start verification

Последний clean app CI run [47313837598](https://github.com/titan1997kostik/easy/actions/runs/47313837598) на commit `a9f4a066c0365a485783ab7014b0fcff9b4c1b22` — success: JS syntax checks, включая `easy2/app.js`, и **70 unit tests passed, 0 failed**. Из ветки удалены дублирующие frontend/test-файлы; оставлены один frontend-каталог `easy2/` и одна Function entry point `backend/index.js` → clean handler.

`main` остался `0eb7932064cd8f105d5f43969d303ae050b04d01`. Никакие Yandex Cloud ресурсы не созданы, clean schema не применялась, admin не создан, GitHub Pages и Android не переключались. Старые Firebase/R2 данные не тронуты.


## 2026-12-04 — clean application: stores, products, employees and frontend API

Продолжена разработка только в `easy-v2/yandex-cloud`. Подтверждён выбор пользователя: новый запуск с пустой базой. Старую production версию, Firebase users/data, root `index.html`, Android WebView и R2 objects не удаляли и не переключали.

В clean backend добавлен `src/clean/workspace.js`:
- `GET /api/v1/workspace` — новая организация и доступные текущему пользователю магазины;
- `POST /api/v1/stores` — admin-only создание нового магазина;
- `GET/POST /api/v1/products` — список и создание каталога товаров; цены проходят как integer kopecks;
- `GET/POST /api/v1/users` — список новых пользователей и создание seller accounts, привязанных к существующему store; только initial super-admin может выдавать роль admin;
- для создания store/product/user применяются YDB transactions и audit events;
- все данные и org/store scope берутся из clean YDB auth principal и сверяются с активной организацией/магазином. Frontend не является границей безопасности.

Обновлён `easy2/app.js`:
- подключены новые workspace/store/product/team API;
- access/refresh токены хранятся только в памяти страницы; при 401 вызывается refresh и исходный запрос повторяется один раз;
- seller не видит разделы finance/team/settings;
- товары/магазины/пользователи отображаются только из чистой базы; никаких демонстрационных цифр нет.
Добавлены CSS для форм, списка и карточек. API config URL остаётся пустым, `apiEnabled=false`, feature flag backend выключен.

Документы обновлены: `easy2/README.md`, `backend/README.md`, `docs/EASY2_CLEAN_START.md`.

Backend CI [47314703097](https://github.com/titan1997kostik/easy/actions/runs/47314703097) — success: syntax checks (включая clean frontend app/config/service worker) и **78 tests passed, 0 failed**. `main` остался `0eb7932064cd8f105d5f43969d303ae050b04d01`.

Ограничения: это начальная административная часть, а не готовая полная бизнес-система. Ещё не реализованы продажи/оплаты/возвраты, движения склада, касса/расходы/зарплата/смены/закупки, offline/realtime sync, clean Object Storage photo endpoints, update/delete workflows, live YDB integration and Cloud Function/Gateway deployment. YDB database и bucket в target folder отсутствуют; authenticated plan/apply не проводились; ни одна новая учётная запись не создана. Old app/data untouched.


## 2026-12-04 — clean app: inventory, checkout and finance foundation

Продолжена greenfield-версия только в easy2/ и backend/src/clean/. Старый production app, Firebase база/аккаунты, root index.html, Android WebView, legacy R2 Worker и старые фото не менялись.

Добавлен чистый склад:
- GET /api/v1/stock возвращает остатки организации в выбранном магазине;
- POST /api/v1/stock/movements — admin-only корректировка целого количества с UUID idempotency key;
- движение, остаток и audit записываются в одной YDB transaction; отрицательный итоговый остаток запрещён; повтор того же operation ID не применяет количество второй раз;
- seller видит только остатки назначенного магазина.

Добавлен initial checkout:
- GET/POST /api/v1/sales;
- frontend пока проводит одну товарную позицию за раз, выбирает cash/card/transfer и показывает историю чеков;
- backend сам читает цену из чистого каталога, проверяет количество, товар, точную сумму payment lines и доступный остаток;
- одна YDB transaction создаёт sale, line item, payment, stock deduction/movement, cash ledger entry для наличной оплаты и audit;
- UUID saleId + SHA-256 request fingerprint защищают повтор запроса от двойного чека/списания.

Добавлен initial finance:
- GET /api/v1/finance — кассовый баланс из signed cash ledger и последние расходы;
- POST /api/v1/expenses — admin-only расход с категорией/суммой/payment method/note;
- cash expense создаёт отрицательную запись cash ledger в той же транзакции; card/transfer расход не меняет наличную кассу;
- UUID expenseId + request hash защищают от повторного списания.
- В чистой схеме app_expenses добавлены payment_method и request_hash; для уникальности SKU есть отдельная таблица app_product_skus.

Обновлены easy2/app.js и CSS для экранов Sales/Stock/Finance; интерфейс не содержит fake/demo data. Часть кассовых сценариев (начальный остаток, открытие/закрытие смены, сверка наличности, возвраты) ещё не реализована.

Backend CI 47317181845 — success на commit 669dc7c5cec3d9511d6e1a1fd4b712e1ebc04a1f: syntax checks включая последнюю clean frontend проверку и **97 tests passed, 0 failed**. Проверки используют fake YDB executor; live YDB integration пока нет.

YDB/bucket/API Gateway/Function в target folder не созданы; schema не применялась live; initial admin не provisioned; API flags остаются off, easy2/config.js URL пустой. Authenticated Terraform plan/apply и cutover не выполнялись. main и production остаются нетронутыми.


---

## 2026-12-04 — repository audit and handoff refresh

Проверен репозиторий `titan1997kostik/easy` через GitHub, активная ветка `easy-v2/yandex-cloud`, HEAD `6b29e68563bef2d9686468806936134701df4374`. `main` остаётся на `0eb7932064cd8f105d5f43969d303ae050b04d01`; compare: новая ветка ahead by 404, behind by 0. Production files / Android URL не менялись.

Проверена структура ветки: отдельные `easy2/`, clean backend в `backend/src/clean/`, YDB SDK в `backend/src/db/ydb.js`, clean YDB schema `001`, photo signing в `backend/src/storage/`, Terraform в `infra/yandex-cloud/`, workflows backend/terraform. Active Function entry point — `backend/index.js` → `handleCleanRequest` из `backend/src/clean/handler.js`. Для clean schema использовать `npm run db:clean-schema`; не путать со старыми compatibility/prototype scripts.

Подтверждены реализованные возможности: clean auth/session, workspace/stores, products/SKU, users/roles, stock reads/admin adjustments, single-line sales, initial finance/expenses; добавлены private Yandex Object Storage upload/download/link endpoints и frontend product photo controls. API config остаётся пустым, `apiEnabled=false`.

Последний backend CI run [47318278550](https://github.com/titan1997kostik/easy/actions/runs/47318278550): syntax checks success; 105 tests, 102 pass, 3 fail. Два падения — ожидали `CleanFilesError`, получили `FileScopeError` при проверке доступа к photo key для другой организации. Третье — mock транзакции в `backend/test/clean-files.test.js:72` падает с `Assignment to constant variable`. Подробности и места исправления записаны в актуальном блоке `docs/CHAT_HANDOFF.md`.

В старой документации есть устаревшие утверждения: некоторые блоки ещё называют backend PostgreSQL prototype и говорят, что photo endpoints/UI не реализованы. Актуальное состояние — см. последний раздел `docs/CHAT_HANDOFF.md`; старые записи не удалять, так как они отражают исторические этапы.

По актуальным deployment notes live YDB/bucket/schema/admin/API не созданы/не включены; Terraform validate не является live plan/apply. Не выполнять apply, не переключать GitHub Pages/Android и не трогать `main` без проверки плана, бюджета и отдельного согласия. Новый проект остаётся empty-start: старые Firebase users/data/R2 не переносить и не удалять. Репозиторий публичный и содержит исторический Firebase export/риск exposure — не копировать credentials; рекомендовано закрыть repo и ротировать exposed secrets.

В этой сессии изменена только документация передачи контекста; код приложения, старые данные и инфраструктура не менялись.


---

## 2026-12-04 — clean photo CI repaired; multi-item checkout started

Продолжил только в `easy-v2/yandex-cloud`.

### Исправлены ошибки CI по фото
- В `backend/src/clean/files.js` добавлен перевод `FileScopeError` из общей проверки storage-key в `CleanFilesError` clean API. Чужой org scope по-прежнему отклоняется; ошибка остаётся 403/forbidden.
- В `backend/test/clean-files.test.js` исправлен mock YDB transaction: состояние корректно обновляется после commit; audit mock читает только реальные SQL bind-параметры, а литералы `"product"` и `"photo_linked"` задаются как литералы.
- Последняя проверка фото fixes: [47320376932](https://github.com/titan1997kostik/easy/actions/runs/47320376932) — success.

### Реализована корзина многотоварной продажи
- `easy2/app.js`: форма продаж поддерживает несколько разных товаров в одном чеке; изменение количества по каждой строке, удаление строки, скидка на весь чек, пересчёт subtotal/итога; проверка наличия по выбранному магазину на frontend.
- Продажа отправляет массив `items`, `discountKopecks`, платеж и уникальный UUID на существующий транзакционный endpoint.
- `easy2/styles.css`: добавлены стили корзины и мобильной компоновки.
- `backend/test/clean-sales.test.js`: добавлен сценарий двух строк, общей скидки, card payment и атомарного списания двух товарных остатков.

### Улучшен CI coverage frontend
- `.github/workflows/backend-checks.yml` теперь запускает проверки при push/pull_request с изменениями `easy2/**`. Скрипт `npm run check` проверяет синтаксис clean frontend и backend.
- CI run [47320594945](https://github.com/titan1997kostik/easy/actions/runs/47320594945) — success.
- Самый новый полный CI run [47320664443](https://github.com/titan1997kostik/easy/actions/runs/47320664443) — success: **106 tests passed, 0 failed**, syntax checks success.

### Состояние после работы
Изменены backend photo error handling/tests, multi-item sales UI/CSS, multi-item backend test и backend-check workflow. Legacy `main`, root production UI, Firebase, Android URL и Yandex Cloud resources не менялись. YDB integration test/live deployment всё ещё нет; API URL пустой и флаги выключены.

Следующий этап: составить screen/feature parity matrix по старому Easy; затем продолжить POS-сценарии (проверить split payment), returns/refunds, shifts/cash reconciliation, purchases/suppliers, stock transfers, payroll/recurring expenses/analytics, offline/realtime sync. Не считать Easy 2.0 полным clone: несколько важных сценариев ещё отсутствуют.


## 2026-12-04 — feature parity inventory added

В legacy `main/index.html` подтверждены 16 главных разделов меню: dashboard, sale, sales history, expenses, cash, analytics, tasks, achievements, breaks, audit, staff, stores, salary, purchase plan, costs, organizations. У нового clean frontend пока 7 разделов: overview, sales, products, stock, finance, team, settings. Чтобы планировать миграцию по реальным страницам, создана таблица `docs/EASY2_FEATURE_PARITY.md`: сопоставление legacy/clean, статусы partial/not implemented, cross-cutting offline/realtime/permissions и этапы реализации. Отдельно отмечено: таблицы YDB для returns/payroll/shifts/purchases/tasks не означают, что соответствующие UI/API/workflows уже реализованы.


---

## 2026-12-04 — split payment and full receipt return/cancel implemented

### Checkout parity
Сверен старый `main/index.html`: исходная продажа поддерживала два способа оплаты, включая наличные с чеком/без чека, карту, СБП и перевод. Clean checkout расширен:
- Корзина нескольких товаров, изменение количества, удаление строки, скидка на весь чек.
- Оплата одним способом или двумя частями; сумма частей должна точно совпадать с итогом до копейки.
- Backend сохраняет отдельные payment rows; наличные виды учитываются в кассе, card/SBP/transfer — нет.
- Добавлены backend tests на split payment и оба cash-метода.

### Returns
Добавлен начальный возврат всего чека и отмена возврата:
- Новые методы `createReturn` / `cancelReturn` в `backend/src/clean/sales.js`.
- Новые API routes: `POST /api/v1/sales/returns`, `POST /api/v1/sales/returns/cancel`.
- `app_returns` дополнена currency, request_hash и сохранённой исходной разбивкой payment methods; return items хранят снимок строк.
- Возврат в одной YDB transaction возвращает остатки, создаёт stock movements, сторнирует только наличную часть кассы, меняет sale status и пишет audit.
- Отмена возврата проверяет, что количества товаров всё ещё есть в магазине; иначе transaction полностью отклоняется без частичных изменений. При успешной отмене товары списываются обратно, наличная касса восстанавливается.
- UUID возврата защищает от повторного возврата/двойного сторно.
- Sales history UI показывает действия `Оформить возврат` / `Отменить возврат`.
- Пока реализован **полный возврат чека**, не возврат отдельной позиции/количества. Для скидки при возврате сумма распределяется по строкам целочисленно и сходится с total.
- Добавлены тесты на полный возврат, скидку многотоварного чека, idempotency, cancellation и запрет отрицательного остатка.

### CI
Последний полный GitHub Actions run [47322388854](https://github.com/titan1997kostik/easy/actions/runs/47322388854) — success: **113 tests passed, 0 failed**, frontend/backend syntax checks прошли. Это unit/fake-YDB test suite; live YDB integration пока нет.

### Документы
Обновлены `docs/EASY2_FEATURE_PARITY.md`, `easy2/README.md`, clean status section в `backend/README.md`; разделы показывают реальный статус нового checkout и receipt return/cancel. `CHAT_HANDOFF.md` содержит следующий implementation order. Legacy `main`, production Firebase, Android URL и live Yandex resources не трогались.


---

## 2026-12-04 — partial item/quantity returns and sales-history UI completed

Продолжена работа только в `easy-v2/yandex-cloud`.

### Backend
- `createReturn` принимает `items: [{ productId, quantity }]` или без списка возвращает всё оставшееся количество по всем строкам.
- Проверяются product scope, положительное целое количество и остаток проданного товара после всех активных возвратов.
- Поддерживается несколько частичных возвратов одного чека.
- Скидка чека распределяется на строки целочисленно, затем сумма строки делится на поштучные суммы в копейках; последовательные возвраты единиц одного товара сохраняют остаточную копейку так, чтобы сумма возвратов точно равнялась исходному итогу.
- Исходные оплаты по методам агрегируются; возвратные суммы каждого нового возврата рассчитываются как разница между новой накопленной пропорцией и ранее активными возвратами.
- Только наличные методы `cash`, `cash_check`, `cash_no_check` сторнируют кассу; card/SBP/transfer не меняют физический cash drawer.
- Статус продажи: `paid` / `partially_returned` / `returned`.
- Отмена возврата восстанавливает выбранный остаток и наличную сумму из сохранённого payment breakdown. Для сохранения точной поштучной/платёжной аллокации отмена частичных возвратов только LIFO: последний активный возврат отменяется первым. Иначе backend возвращает `return_cancellation_order`. Недостаток остатка блокирует весь transaction.
- Сохранены UUID/request hash idempotency и audit.

### UI / API
- Sales history API теперь отдаёт по каждой позиции `quantity`, `returnedQuantity`, `remainingQuantity`, плюс последний активный `returnId`.
- `easy2/app.js`: в карточке чека можно указать количество возврата для каждой позиции; доступны "Вернуть выбранное", "Вернуть всё оставшееся", "Отменить последний возврат".
- `easy2/styles.css`: добавлены responsive controls.

### Tests / CI
- Добавлены тесты на несколько частичных возвратов, discounted multi-line amounts, split-payment cash refund allocation, запрет возврата сверх остатка, отмену в обратном порядке и корректное отображение количества в sales history.
- Latest CI run [47323750033](https://github.com/titan1997kostik/easy/actions/runs/47323750033): success, **116 tests passed, 0 failed**, backend/frontend syntax checks success.
- Дополнительный workflow [47323742755](https://github.com/titan1997kostik/easy/actions/runs/47323742755): success, **116/116**.
- Тесты работают с fake YDB; live YDB/concurrency/load tests пока не выполнены.

### Docs updated
Обновлены `docs/EASY2_FEATURE_PARITY.md`, `docs/EASY2_CLEAN_START.md`, `easy2/README.md`, clean status section `backend/README.md`, текущий блок handoff. Старые записи CHAT_LOG остаются историческими.

### Next step
Следующая крупная функция — store shifts / cash reconciliation: open shift + opening cash, actual cash count at close, expected cash calculation from signed cash ledger (sales, expenses, returns, collections), variance report and active-shift uniqueness. Сверять правила с legacy before coding. Старые production data, `main`, Android URL и Yandex live resources не менялись.


---

## 2026-12-04 — recovery audit after conversation interruption

Проведена повторная проверка текущей ветки GitHub, чтобы восстановить состояние после сбоя диалога.

### Точка состояния
- Repo: `titan1997kostik/easy`
- Branch: `easy-v2/yandex-cloud`
- HEAD на момент аудита: `4e9b4df00f2f4952fc2602e3f4c1b36cd2a644ad`
- Последний commit: [schema: add store shift cash reconciliation snapshots](https://github.com/titan1997kostik/easy/commit/4e9b4df00f2f4952fc2602e3f4c1b36cd2a644ad)
- CI именно этого HEAD: [47324167413](https://github.com/titan1997kostik/easy/actions/runs/47324167413) — success, **116/116 tests**, syntax checks frontend/backend успешны.

### Что уже реализовано в Easy 2.0
1. Чистый frontend shell, auth/session flow; семь главных UI-разделов: overview, sales, products, stock, finance, team, settings. В local preview логин отключён, API URL пустой, `apiEnabled=false`.
2. Workspace организации/магазинов, чтение магазинов и создание магазина администратором; список/создание сотрудников с проверками role/store scope.
3. Каталог товаров и private Yandex Object Storage photo flow (upload policy, прямой signed upload, head/verify, link к товару, signed download URL). Проверка file scope и нормализация ошибок.
4. Store-scoped stock reads и администраторские stock adjustments с лимитами количества, audit и UUID/idempotency.
5. Продажи: multi-product cart, количество по строкам, скидка на чек, методы `cash_check`, `cash_no_check`, `card`, `sbp`, `transfer`, split payment из двух методов. Сумма оплат должна точно совпадать с итогом в копейках. Только наличные способы меняют физический кассовый остаток.
6. Возвраты: частичный/полный возврат выбранного количества и нескольких строк, несколько возвратов одного чека, точная аллокация скидки и split-payment по копейкам; stock/cash/sale status/audit меняются транзакционно. UI показывает продано/возвращено/остаток; отмена последнего возврата доступна в LIFO порядке. При нехватке стока отмена блокируется. UUID защищает от дублирования операций.
7. Finance: admin summary и создание/список расходов; наличные расходы уменьшают кассу, card/transfer — нет.
8. CI триггерится на изменения `backend/**` и `easy2/**`, проверяет frontend/backend syntax и backend unit tests.

### Смены: текущее фактическое состояние
- В schema есть `app_store_shifts` и `app_active_shifts`.
- Коммит `4e9b4df` добавил snapshot/idempotency поля: `opening_expected_cash_kopecks`, `opening_variance_kopecks`, `expected_cash_kopecks`, `variance_kopecks`, `opening_request_hash`, `closing_request_hash`.
- Это только подготовка schema. В clean backend пока нет `shifts.js`, handler не содержит shift routes, UI не содержит экрана смен, тестов операций смен нет.
- В legacy при проверке обнаружены правила: одна активная смена на магазин, ownership seller/admin override, сверка наличности при открытии/закрытии, запрет повторного открытия в тот же день без одноразового admin permission, кассовый отчёт по продажам/возвратам/расходам. Есть offline shift-open queue и salary accrual on close — переносить отдельно после анализа.

### Что осталось
Смены/кассовая сверка; cash collections; purchases/suppliers/orders/receiving; stock transfers и restock planning; employee edit/disable, breaks, payroll; dashboard analytics, plans, tasks, achievements, audit и org/settings; receipt details/search/filter/export/print/tax/acquiring parity; durable offline outbox/conflicts; realtime sync; Android/WebView и acceptance tests.

### Release / infrastructure
Clean app не deployed: API URL пустой, API feature flags выключены. Live YDB integration/concurrency/load/e2e/browser/Android tests не проводились; 116 тестов — fake YDB. Legacy `main`, production Firebase, root UI, Android production URL и live Yandex ресурсы не менялись. Не выполнять cutover/deployment в рамках обычной разработки.

### Следующий кодовый шаг
Сначала `backend/src/clean/shifts.js` + fake-YDB tests; затем handler routes и UI. В одной транзакции: идемпотентное open, уникальная active-shift запись по org/store, expected cash snapshot и opening variance; close с owner/admin permission, actual cash count, expected cash, variance, closed record, удаление active row и audit. Протестировать duplicate/concurrent open/close, права, cash sales/expenses/returns, retry hash и variance. Отдельно решить перенос legacy offline-open и salary accrual.


---

## 2026-12-04 — блок 1: backend кассовых смен

Реализован отдельный backend-блок управления сменами в clean Easy 2.0. Изменения находятся только в ветке `easy-v2/yandex-cloud`.

### Реализовано
- Новый сервис `backend/src/clean/shifts.js`: `openShift`, `closeShift`, `listShifts`, `getShiftReport`.
- Открытие смены принимает фактически пересчитанную наличность в целых копейках. В транзакции сохраняются учётный остаток кассы на момент открытия и разница между фактом и учётом.
- Таблица `app_active_shifts` обеспечивает одну активную смену на организацию/магазин; запись активной смены и самой смены создаётся в одной YDB-транзакции.
- Повторное открытие/закрытие защищено UUID и hash запроса. Повтор не создаёт новую запись или повторный кассовый эффект; повторное использование ID с другими параметрами отклоняется.
- Закрытие считает ожидаемую сумму из фактической наличности при открытии плюс signed cash-ledger movements с момента открытия (наличные продажи, возвраты и наличные расходы). Фактическое закрытие, ожидаемая сумма, отклонение, пользователь и время сохраняются транзакционно.
- Продавец может закрыть и просмотреть собственную смену; администратор может закрыть смену другого сотрудника, override фиксируется в аудите.
- История смен и отчёт по движению кассы ограничены доступным магазином. Отчёт закрытой смены исключает операции, созданные после времени закрытия.
- В `backend/src/clean/handler.js` добавлены маршруты:
  - `POST /api/v1/shifts/open`
  - `POST /api/v1/shifts/close`
  - `GET /api/v1/shifts`
  - `GET /api/v1/shifts/report?storeId=...&shiftId=...`

### Проверка
- Добавлен `backend/test/clean-shifts.test.js`: проверка открытия/повтора, запрета второй активной смены, cash reconciliation (sale/return/expense), повтора закрытия и конфликтующего запроса, owner/admin permissions, audit override, валидации и store scope, history/report.
- В `backend/package.json` добавлены syntax checks нового сервиса и теста.
- GitHub Actions [run 47325699681](https://github.com/titan1997kostik/easy/actions/runs/47325699681) — success, **122 tests passed, 0 failed**; backend/frontend syntax checks прошли.
- Проверка использует fake YDB executor. Live YDB integration, гонки конкурентных открытий/закрытий и e2e в Yandex Cloud пока не выполнялись.

### Границы этого блока / следующий шаг
- Это backend/API часть кассовых смен, не end-to-end UI.
- Не реализованы: UI открытия/закрытия/истории/отчёта смен; cash collections и ручные корректировки; legacy same-day reopen с одноразовым admin permission; offline shift-open queue; legacy проверки незакрытых задач и начисление зарплаты при закрытии. Эти процессы требуют отдельных шагов и отдельного сопоставления с legacy.
- API остаётся выключенным, deployment/cutover не выполнялся. `main`, production Firebase, Android production URL и live Yandex Cloud resources не менялись.
- Следующий отдельный блок: frontend UI кассовых смен поверх четырёх готовых API routes.


---

## 2026-12-04 — блок 2: интерфейс кассовых смен

Завершён отдельный frontend-блок поверх shift API, добавленного предыдущим запросом. Изменения только в `easy-v2/yandex-cloud`.

### Что реализовано
- В навигацию Easy 2.0 добавлен отдельный раздел **«Касса»**, доступный администраторам и продавцам. Раздел «Финансы» оставлен в списке администраторских разделов.
- В `easy2/app.js` добавлена загрузка смен выбранного магазина через `GET /api/v1/shifts` и отчёта текущей смены через `GET /api/v1/shifts/report`.
- Экран показывает активную/закрытую смену, время открытия, сотрудника (имя для администратора, собственное имя продавца), факт и учётный остаток на открытии, variance и текущую ожидаемую наличность.
- Форма открытия принимает пересчитанную сумму в рублях, конвертирует её в целые копейки и отправляет UUID shift ID в `POST /api/v1/shifts/open`.
- Форма закрытия принимает фактическую сумму наличных и комментарий, отправляет их в `POST /api/v1/shifts/close`, затем обновляет экран после ответа API.
- История последних 30 смен показывает статус, даты, сотрудников и суммы открытия/закрытия. Для каждой смены доступен отчёт с кассовыми движениями, ожидаемым остатком и расхождением.
- Добавлены адаптивные стили для desktop/mobile в `easy2/styles.css`; пункт навигации находится в `easy2/index.html`.

### Проверка
- GitHub Actions [run 47326372458](https://github.com/titan1997kostik/easy/actions/runs/47326372458) на code commit [9e10166](https://github.com/titan1997kostik/easy/commit/9e10166637f84fb82f1a9c5523cfab61fb02ea42) — success, **122 tests passed, 0 failed**; frontend/backend syntax checks прошли.
- CI проверяет syntax и backend unit tests. Полноценный браузерный сценарий с живым API/YDB ещё не запускался, поскольку API выключен и приложение не развернуто.

### Что остаётся вне этого блока
- Cash collection / deposit, ручные кассовые корректировки и перемещение наличности.
- Legacy same-day reopen с одноразовым admin permission, offline shift-open queue и replay.
- Legacy preconditions закрытия (например, проверки незакрытых задач) и salary accrual on close.
- Live YDB concurrency/transaction acceptance и browser/Android acceptance.

### Следующий шаг
Следующий независимый блок — кассовая инкассация / внесение / изъятие наличных с отдельной транзакционной API-операцией, аудитом, идемпотентностью и сверкой с отчётом смены. Не объединять его с offline/reopen или payroll.


### Дополнение к проверке (2026-12-04)
- История смен дополнительно ограничена по правам: `listShifts` возвращает продавцу только смены, которые открыл он сам; администратор видит историю всего выбранного магазина. Добавлен тест seller/admin scopes.
- Если продавец пытается открыть смену, когда в магазине уже есть активная смена другого сотрудника, UI показывает понятное сообщение с просьбой обратиться к администратору.
- Финальный code HEAD: [8813721](https://github.com/titan1997kostik/easy/commit/88137215a2c069fa1945c8541e7c111d0711e67e).
- CI точно для этого HEAD: [run 47326704088](https://github.com/titan1997kostik/easy/actions/runs/47326704088) — success, **123 tests passed, 0 failed**, frontend/backend syntax checks прошли.
- На промежуточном коммите сервиса без обновлённой fake-YDB test mock был один failed CI; mock исправлен в следующем коммите, после чего точный финальный HEAD прошёл полностью.


---

## 2026-12-04 — ПОЛЬЗОВАТЕЛЬ ПОДТВЕРДИЛ ГЛАВНОЕ ПРАВИЛО: НЕЗАМЕТНЫЙ ПЕРЕХОД С EASY НА YANDEX CLOUD

Пользователь подтвердил, что цель — **точная копия действующего приложения**, чтобы постоянные пользователи не обнаружили разницы в привычной работе. Это главное и обязательное правило всех дальнейших решений и реализации.

Проведено первичное сравнение legacy `index.html` на `main` с `easy2/index.html`, `easy2/app.js`, `easy2/styles.css` на `easy-v2/yandex-cloud`. Обнаружены существенные расхождения: другая фиолетовая тема и компоновка, другая навигация, часть разделов заменена заглушками/описаниями будущей реализации. Следовательно, текущая Easy 2.0 **не является точной визуальной или функциональной копией**. Предыдущие успешные API/CI проверки не являются доказательством parity.

Решение по процессу:
1. Приостановить переход к следующему новому cash-feature блоку до фиксации базовой инвентаризации legacy UI/UX и карты соответствия.
2. Сначала составить полный перечень legacy-разделов, вкладок, кнопок, форм, модалок, ролей, состояний и пользовательских сценариев.
3. Использовать legacy приложение как эталон; не вводить новый дизайн и не менять пользовательские подписи/порядок действий от себя.
4. Дальше переносить по одному блоку за запрос, сохраняя внешний вид и поведение, подменяя только backend/storage/sync на Яндекс.
5. Проверять desktop/mobile и роли admin/seller; фиксировать каждое несовпадение и не заявлять полный parity без фактической проверки.

Отдельное решение о **пустой новой базе без автоматического импорта прежних записей** остаётся в силе и не меняется этим UX-правилом. Нельзя трактовать требование точной копии интерфейса как разрешение импортировать старые данные без отдельного согласования.

Следующий шаг: инвентаризация и baseline-сравнение всего действующего UI, затем выбор первого блока для буквального переноса.


---

## 2026-12-04 — Блок 1: эталонная инвентаризация legacy UI/UX и карта отличий

В рабочей ветке создан документ **docs/EASY2_LEGACY_UI_INVENTORY.md**. Это базовый эталон для всех следующих блоков переноса.

### Что подтверждено по legacy исходникам
- Основная навигация состоит из 16 пунктов, создаваемых в main/index.html. Отдельный модуль main/stock.js динамически добавляет пункт **«Склад»** в desktop- и mobile-меню. Фактически пользовательское меню содержит **17 разделов**.
- Зафиксированы финальные legacy design tokens (розовая тема), desktop sidebar 238 px, мобильная закреплённая нижняя навигация, шапка со статусами интернета/облака, переключателем организаций, профилем/ролью/магазином и медалями.
- Описаны быстрые действия главной, сценарий новой продажи (складской каталог/размеры/обычная продажа/оплата/раздельная оплата/акция), история продаж, расходы, касса/смены, аналитика и бизнес-советник, задачи, достижения, перерывы, аудит, сотрудники, магазины, зарплата/ставки, план закупки, себестоимость, организации и динамический склад.
- Отдельно задокументированы складской помощник, очереди перемещений и операций, запросы изменения размеров, IndexedDB/local cache и offline replay — это не покрывается простым CRUD-экраном остатков.
- Уточнены видимые ограничения ролей и требование сохранять mobile/desktop поведение.

### Подтверждённые расхождения clean UI
Текущая clean версия содержит 8 пунктов меню и другой фиолетовый визуальный язык; legacy имеет 17 пунктов, розовую тему и другую компоновку. Главная clean-версии ориентирована на первоначальную настройку; новая страница «Продажи» объединяет создание и историю; «Финансы»/«Касса» имеют другую структуру. «Настройки» — новый пункт без legacy-эквивалента. Многие старые страницы отсутствуют. Текущая Easy 2.0 не является визуальной/поведенческой копией.

### Следующий кодовый блок
Перед кассовыми дополнительными функциями начинаем перенос **общей оболочки и навигации**: экран входа, цвета/типографика, шапка, desktop sidebar, mobile bottom navigation, исходные 17 пунктов и роль-зависимая видимость. Исходная legacy-разметка/поведение служит эталоном; внутреннее подключение остаётся к clean API/Yandex Cloud. Затем — отдельные страницы по одной.

### Границы блока
Изменены только документы в easy-v2/yandex-cloud. Код приложения, main, production Firebase, Android production URL, API feature flag и Yandex live resources не менялись. Browser screenshot/pixel-diff и тестирование динамических действий ещё не выполнялись; они обязательны в блоке реализации оболочки и соответствующих экранов.


---

## 2026-12-04 — Блок 2: восстановление общей оболочки Easy и навигации

Выполнен первый кодовый блок после эталонной инвентаризации. Изменения находятся только в ветке `easy-v2/yandex-cloud`.

### Изменённые файлы
- `easy2/index.html` — экран входа Easy App Sync, общий заголовок, статусные индикаторы, контекст организации/магазина, области desktop и mobile navigation.
- `easy2/app.js` — единая модель из 17 legacy-разделов, генерация desktop/mobile меню, active state, базовая видимость по роли, контекст пользователя/магазина, online/offline-индикатор и навигация по текущим чистым API.
- `easy2/styles.css` — legacy-палитра, центрированная карточка входа, розовая тема, боковая навигация на desktop и закреплённая нижняя панель на mobile.
- `backend/test/easy2-shell.test.js` — 5 автоматических тестов shell/nav.
- `backend/package.json` — новый тест добавлен в syntax-check.

### Что восстановлено в коде
- Название **Easy App Sync**, экран **«Вход в систему»**, поля **«Логин» / «Пароль»**, кнопка **«Войти»**.
- Базовые legacy design tokens: `#d75d8a`, `#bd4774`, `#fff7fa`, `#35242d`, `#8e7781`, `#f0dce4`.
- Desktop layout с боковой навигацией 238 px и основным контентом.
- Mobile layout с фиксированной нижней горизонтальной навигацией и прокруткой.
- Все **17 пунктов меню** в исходном порядке и с исходными названиями; обе навигации создаются из одной модели.
- В шапке добавлены индикаторы интернета и состояния сессии Yandex API, название организации (из workspace), селектор магазина для администратора при наличии нескольких магазинов, профиль/роль/магазин, место для медалей и **«Выйти»**.
- Сохранена существующая clean API authentication/session flow; `apiBaseUrl` остаётся пустым, `apiEnabled=false`.

### Проверка
- GitHub Actions [run 47329900151](https://github.com/titan1997kostik/easy/actions/runs/47329900151) на HEAD [f5443cf](https://github.com/titan1997kostik/easy/commit/f5443cf2a768d6ce7831a7640f3068cd769321cf) — **success**.
- JavaScript syntax checks прошли.
- Backend tests: **128 passed, 0 failed**.
- Добавленные тесты проверяют точный порядок 17 пунктов, наличие desktop/mobile nav, ключевые элементы входа/шапки, legacy палитру/mobile nav и базовые seller-only ограничения.

### Честный статус и ограничения
- Это **первый структурный перенос оболочки**, а не доказательство pixel-perfect parity: браузерные скриншоты/сопоставление размеров и реальный клик-тест ещё не проводились.
- Контекст организации пока отображается как текст; работающий org switcher, добавление/удаление организации не реализованы, поскольку clean API пока не предоставляет этот workflow.
- Селектор магазина работает на выбранный store context текущего clean workspace; полного legacy поведения переключения организации и режима «Все магазины» пока нет.
- Медали зарезервированы в шапке, но пока не подключены к clean API.
- Матрица ролей является предварительной: seller скрывает базовые admin pages; тонкое legacy-разрешение `isPurchaseCostOwner` и индивидуальные права по панелям ещё нужно перенести. Нельзя считать это полной permission parity.
- Содержимое dashboard пока остаётся clean-start экраном настройки. Страницы и их действия перенесены не все: часть пока placeholder, а некоторые текущие реализации используют общий render flow (в частности, `Новая продажа` / `История продаж`). Поэтому функциональное и визуальное соответствие приложения в целом **не достигнуто**.
- Live API не включён, deploy/cutover не выполнялись. `main`, legacy Firebase, Android production URL и live Yandex resources не затронуты.

### Следующий отдельный блок
Перенести **«Главная» / dashboard**: точный набор быстрых действий, планы продаж, кассовый виджет/смена, «Расход из кассы», блок зарплаты и «Календарь операций». Сначала сверить все legacy обработчики, роли и состояния; воспроизвести порядок, подписи и действия; подключать данные только через clean Yandex API. Не переходить пока к инкассации.


---

## 2026-12-04 — Блок 3: главная / «Обзор магазина» — первый функциональный перенос

Работа выполнена только в easy-v2/yandex-cloud. Перед изменениями сверены исходная рабочая разметка корневого index.html ветки main, обработчики быстрых действий, saveExpense, getShiftStoreId, renderShiftBtn, showShiftReport, renderSalaryBlock, renderCalendar, renderStoreSalesPlans и встроенный модуль purchase-journal-script.

### Изменённые файлы
- easy2/app.js — отдельный dashboard «Обзор магазина»; шесть быстрых действий в legacy-порядке; роль и store context; загрузка списка продаж, расходов и смен по магазинам; фильтр; seller plan card; форма «Расход из кассы»; календарь операций/дневная детализация; переходы к доступным clean страницам.
- easy2/styles.css — legacy-розовые карточки/кнопки, сетка dashboard, форма расхода, toolbar, календарь и responsive стили.
- backend/src/clean/finance.js — seller read scope для finance summary и серверная проверка cash expense: продавец может провести расход только наличными и только в собственной открытой смене.
- backend/test/clean-finance.test.js — тесты seller store scope, собственного shift, cash-only и отказа при чужой/закрытой смене.
- backend/test/easy2-shell.test.js — проверки элементов dashboard, quick actions, API источников, ролей, перехода фокуса и расположения контролов.

### Подтверждённые элементы legacy и текущее состояние
- Шесть быстрых действий сохранены в исходном порядке и с исходными названиями: «Закупка товара», «Записать продажу», «Записать расход», «Проверить кассу», «Задания», «Без себестоимости».
- По legacy permission module «Закупка товара» показывается только admin + superadmin; quick action «Без себестоимости» — только обладателю isPurchaseCostOwner (в legacy это admin/superadmin). В clean dashboard видимость ограничена этими ролями.
- «Записать продажу» открывает отдельную страницу продажи и фокусирует поле выбора товара. «Записать расход» фокусирует сумму. «Проверить кассу» открывает кассовую страницу. «Задания» / «Без себестоимости» сохраняют целевые разделы, но их тела ещё не перенесены.
- Store filter сохраняет варианты «Все магазины» и конкретные магазины; продавец ограничен своим магазином. Для записи расхода требуется конкретный магазин — как в legacy saveExpense.
- Toolbar показывает доступное состояние смены и кнопки открытия/закрытия, отчёта и место под разрешение повторного открытия. Переходы к открытию/закрытию и отчёту пока ведут в уже реализованный clean cash screen; прежний dashboard-вызов modal/action не воспроизведён.
- Форма «Расход из кассы» записывает cash expense через clean API. На сервере продавец допускается только к своей организации/магазину, только к paymentMethod=cash и при наличии собственной открытой смены (opened_by = principal.sub) внутри транзакции. Повтор с тем же idempotency ID остаётся безопасным.
- Seller card «План продаж» и «Зарплата» присутствуют, но суммы/процент не выдумываются: legacy расчёт плана, ставок/надбавок/начислений/отложенной суммы и выдачи зарплаты ещё не перенесён.
- «Календарь операций» загружает последние до 100 продаж и до 100 расходов на магазин, поддерживает месяцы, выбор дня и детализацию имеющихся записей. Это не вся историческая выборка и не все колонки исходной legacy таблицы.
- Break button «Перерыв (10:00)» намеренно не перемещён на dashboard: в legacy source он находится внутри sale-entry card, а не в dashboard блоке. Сам break workflow остаётся отдельной незакрытой частью POS/перерывов.
- Legacy purchase-journal card «Журнал закупок по магазинам» — отдельная динамическая dashboard card (с бюджетом, поставщиками, распределением по магазинам и журналом записей), а не страница «План закупки». Clean purchase API/workflow пока отсутствует: quick action superadmin теперь сообщает о неперенесённом журнале, а не ведёт в неверный раздел.
- Legacy renderCashWidget()/calculateAndRenderCash() helper и CSS .cash-widget обнаружены, но элементы cashWidgetAmount, cashWidgetPeriodLabel, cashWidgetCheck, cashWidgetNoCheck, cashWidgetMinus, cashWidgetStore отсутствуют в текущем rendered workspace markup legacy index.html. Не добавляли выдуманную отдельную карточку кассы. Реальные toolbar controls смены/отчёта перенесены частично.

### Честные ограничения блока
- Не перенесены: admin sales-plan manager и его форма; загрузка/расчёт seller sales plan; dynamic task/cost notice counts и фильтр списка себестоимости; purchase journal + supplier/budget/offline workflow; payroll rates/accruals/deferred balance/payout; break start/end; reopening authorization; legacy offline shift queue/replay and close preconditions.
- Dashboard shift/report actions пока маршрутизируют в clean cash page, а не повторяют исходный inline/modal flow. Reopen control остаётся скрытым, так как clean API не предоставляет разрешение на повторное открытие.
- Calendar detail отображает только доступные поля clean API; payment/seller и точная legacy таблица/полный архив ещё не восстановлены.
- Секция «Настройка новой базы» остаётся вспомогательной для clean-start настройки магазинов; это не legacy dashboard элемент.
- Browser screenshots/pixel-diff и real click-through под admin/seller не выполнялись. Поэтому dashboard — первый частичный перенос, не визуально принятая копия. Parity всего приложения не достигнута.

### Проверка
- Точный code HEAD: [1917cc8](https://github.com/titan1997kostik/easy/commit/1917cc87e1f132877def8f7a7582636f5dc165c0).
- Exact-head GitHub Actions: [run 47333386048](https://github.com/titan1997kostik/easy/actions/runs/47333386048) — success.
- JavaScript syntax checks (backend, easy2/app.js, config.js, service-worker.js) прошли.
- Backend unit tests: 134 passed, 0 failed.
- easy2/config.js остаётся apiBaseUrl: "", apiEnabled: false. Deploy/cutover не выполнялись; main, legacy Firebase, Android production URL и live Yandex resources не затронуты.

### Следующая работа — продолжить тот же блок «Главная»
Не переходить к POS до закрытия dashboard parity. Сначала перенести admin sales-plan manager и данные seller plan, purchase-journal card (с бюджетом/поставщиками/аллокациями), зарплатные расчёты и выплаты, динамические task/cost badges, точную смену/отчёт/reopen семантику и нужные break переходы. Затем выполнить browser desktop/mobile comparison и сценарии admin/seller. Только после приёмки главной начинать «Новую продажу».
