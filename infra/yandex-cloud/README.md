# Первое развёртывание Easy 2.0 в Yandex Cloud

Эта конфигурация подготавливает базовую инфраструктуру. Она **не переключает текущий Easy**, не читает действующую Firebase и не удаляет старые ресурсы.

## Что будет создано

- VPC Easy 2.0 и подсети в зонах `ru-central1-a`, `ru-central1-b`, `ru-central1-d`, `ru-central1-e`.
- Security Group для Managed PostgreSQL. Она разрешает подключение к порту 6432 из служебной сети Serverless Containers `198.19.0.0/16`.
- Одноузловой Managed PostgreSQL 17, класс `s2.micro`, SSD 20 GiB, автоматические резервные копии с хранением 7 дней, защита от удаления.
- База `easy` и пользователь `easy_app`.
- Закрытый Object Storage bucket с включённым версионированием для фотографий и архивов.
- Container Registry для будущего Docker-образа backend.
- Сервисный аккаунт `easy-v2-runtime` с правом скачивать образы, писать логи и работать с выделенным бакетом.

Backend-контейнер и API Gateway будут добавлены после подготовки и проверки кода backend. В этой фазе реальный образ приложения ещё не существует, поэтому фиктивная ревизия не создаётся. Текущий frontend пока остаётся на GitHub Pages; публикацию статического сайта в Object Storage и HTTPS-домен настроим отдельным этапом после согласования домена.

## Совместимость Terraform-провайдера

Конфигурация фиксирует Yandex Terraform provider на версии `0.257.0`. Схема ресурса `yandex_mdb_postgresql_user` в этой версии содержит write-only поле `password_wo` и `password_wo_version`; для write-only аргументов требуется Terraform CLI версии 1.11.0 или новее. Не понижайте версии без повторной проверки схемы.

VPC включает подсети во всех стандартных зонах региона России (`a`, `b`, `d`, `e`), поскольку для сетевого подключения Serverless Containers Yandex Cloud требует подсети во всех зонах доступности. `ru-central1-m` относится к отдельной зоне BareMetal и в эту конфигурацию не включена. Хост PostgreSQL по умолчанию остаётся в `ru-central1-a`; доступность выбранного класса `s2.micro` и квоты в конкретном облаке необходимо проверить перед планированием.

**Ограничение отказоустойчивости:** текущий черновик создаёт PostgreSQL с одним хостом. Однохостовый кластер не обеспечивает высокую доступность и не покрывается SLA сервиса. Для production перед `apply` нужно отдельно решить, создавать ли второй хост в другой зоне; это увеличит расходы.

## Важно о расходах

Managed PostgreSQL — платный постоянно работающий ресурс. Дополнительно тарифицируются SSD, резервные копии, хранение объектов и образы контейнеров. Точную стоимость нельзя определить только по ID облака: она зависит от региона/зоны, конфигурации и фактического использования. Перед подтверждением проверьте актуальные ставки и свой прогноз в калькуляторе Yandex Cloud:

- https://yandex.cloud/ru/prices
- https://yandex.cloud/ru/prices/calculator

Выбранный `s2.micro` и 20 GiB — стартовая конфигурация для разработки/первого пилота, не обещание достаточной производительности для большой нагрузки.

## Что требуется на компьютере

- Yandex Cloud CLI (`yc`): https://yandex.cloud/ru/docs/cli/quickstart
- Terraform 1.11.0 или новее: https://developer.hashicorp.com/terraform/install
- Windows: PowerShell 7 (Windows PowerShell 5.1 также подходит для базовых команд).
- macOS/Linux: Bash и Yandex Cloud CLI.

## Перед запуском

1. Установите Yandex Cloud CLI и выполните `yc init`.
2. Убедитесь, что CLI вошёл в нужный аккаунт.
3. Установите Terraform.
4. Скачайте репозиторий на отдельную рабочую папку и перейдите в папку `infra/yandex-cloud`:
   ```bash
   git clone --branch easy-v2/yandex-cloud https://github.com/titan1997kostik/easy.git
   cd easy/infra/yandex-cloud
   ```
5. Запустите подходящий скрипт:
   - Windows PowerShell: `.\\deploy.ps1`
   - macOS/Linux: `bash ./deploy.sh`

Скрипт получает временный IAM-токен через локальный `yc`, запрашивает пароль PostgreSQL через защищённый ввод, запускает `terraform init`, `fmt`, `validate`, `plan` и показывает план. Ничего не создаётся до явного ввода `CREATE`.

Пользователю Yandex Cloud, от имени которого запускается Terraform, нужны права на создание сетей, Managed PostgreSQL, Object Storage, Container Registry, сервисных аккаунтов и назначения ролей в указанном каталоге. Если прав не хватает, Terraform сообщит, какую операцию отклонила IAM.

## Пароль базы

Пароль вводится при запуске и не записывается в Git. Terraform использует write-only параметр `password_wo` (требует Terraform 1.11+), поэтому сам пароль не выводится в outputs. Не отправляйте пароль в чат и не сохраняйте его в репозитории.

Локальное состояние Terraform находится рядом с конфигурацией. Не отправляйте файлы `*.tfstate`, `*.tfplan`, `.terraform/` или любые файлы с секретами. Они внесены в `.gitignore`.

## После успешного применения

Команда `terraform output` покажет:
- ID VPC;
- ID кластера и FQDN PostgreSQL;
- имя базы и пользователя;
- имя приватного бакета;
- ID Container Registry;
- ID runtime service account.

Пароль PostgreSQL остаётся известен только владельцу окружения, введшему его при запуске. Сохраните его в надёжном менеджере паролей. Следующим шагом мы добавим запись в Yandex Lockbox и соберём проверочный backend-контейнер, который подключается к PostgreSQL через VPC.

## Что ещё предстоит сделать

1. Подготовить Node.js backend и совместимый адаптер операций текущего Firebase Realtime Database.
2. Добавить API Gateway и Serverless Container с реальным Docker-образом.
3. Перенести фото из Cloudflare R2.
4. Получить свежий экспорт Firebase, загрузить его в PostgreSQL и провести сверку.
5. Подключить копию frontend и проверить все пользовательские сценарии.
6. Обновить Android WebView только после приёмки веб-версии.

## Ссылки на документацию Yandex Cloud

- Terraform quickstart: https://yandex.cloud/ru/docs/tutorials/infrastructure-management/terraform-quickstart
- Managed PostgreSQL Terraform: https://yandex.cloud/en/docs/terraform/resources/mdb_postgresql_cluster
- PostgreSQL user Terraform: https://yandex.cloud/ru/docs/terraform/resources/mdb_postgresql_user
- Object Storage bucket Terraform: https://yandex.cloud/en/docs/terraform/resources/storage_bucket
- Container Registry Terraform: https://yandex.cloud/ru/docs/container-registry/tf-ref
- Serverless Containers networking: https://yandex.cloud/ru/docs/serverless-containers/concepts/networking
