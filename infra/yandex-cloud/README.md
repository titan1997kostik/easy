# Первое развёртывание Easy 2.0 в Yandex Cloud

Эта конфигурация подготавливает базовую инфраструктуру. Она **не переключает текущий Easy**, не читает действующую Firebase и не удаляет старые ресурсы.

## Что будет создано

- VPC Easy 2.0 и подсети в доступных для создания ресурсов зонах `ru-central1-a`, `ru-central1-d`, `ru-central1-e`, `ru-central1-f`.
- Security Group для Managed PostgreSQL. Она разрешает подключение к порту 6432 из служебной сети Serverless Containers `198.19.0.0/16`.
- Managed PostgreSQL 17 с двумя хостами в разных зонах (`ru-central1-a` и `ru-central1-d`), класс `s3-c2-m8` (2 vCPU / 8 GB RAM на хост), SSD 20 GiB, автоматические резервные копии с хранением 7 дней и защитой от удаления.
- База `easy` и пользователь `easy_app`.
- Закрытый Object Storage bucket с включённым версионированием для фотографий и архивов.
- Container Registry для будущего Docker-образа backend.
- Сервисный аккаунт `easy-v2-runtime` с правом скачивать образы, писать логи и работать с выделенным бакетом.

Backend-контейнер и API Gateway будут добавлены после подготовки и проверки кода backend. В этой фазе реальный образ приложения ещё не существует, поэтому фиктивная ревизия не создаётся. Текущий frontend пока остаётся на GitHub Pages; публикацию статического сайта в Object Storage и HTTPS-домен настроим отдельным этапом после согласования домена.

## Совместимость Terraform-провайдера

Конфигурация фиксирует Yandex Terraform provider на версии `0.257.0`. Схема ресурса `yandex_mdb_postgresql_user` в этой версии содержит write-only поле `password_wo` и `password_wo_version`; для write-only аргументов требуется Terraform CLI версии 1.11.0 или новее. Не понижайте версии без повторной проверки схемы.

Сетевая документация Serverless Containers требует подсети во всех зонах доступности пользовательской сети. В целевом каталоге форма создания подсети показала четыре доступные зоны: `ru-central1-a`, `ru-central1-d`, `ru-central1-e`, `ru-central1-f`. Зона `ru-central1-b` отображается, но временно отключена для создания ресурсов, поэтому не включена в Terraform. Две зоны PostgreSQL по умолчанию выбраны как `a` и `d`; обе доступны в форме создания кластера.

В форме Managed PostgreSQL для выбранного каталога были доступны версии 15–19; для первого развёртывания закреплена версия 17. Наименьший показанный selectable preset в категории Standard — `s3-c2-m8` (2 vCPU / 8 GB RAM на хост). Класс `s2.micro`, использованный в исходном черновике, в проверенной форме не предлагался. Стандартная конфигурация кластера создаёт два хоста с SSD 20 GB. Отображённая консолью оценка такой конфигурации — **11 882,88 ₽ в месяц, включая НДС**. Фактическая сумма зависит от тарификации, хранения, резервных копий и использования; перед запуском обязательно пересчитать стоимость в калькуляторе.

**Отказоустойчивость:** текущий Terraform draft настраивается на два PostgreSQL-хоста в разных зонах, а не на один хост. Это ближе к стандартной конфигурации Managed PostgreSQL в консоли, но платный кластер не создаётся без отдельного согласования.

**Сетевой блокер для Serverless Containers:** документация Yandex Cloud требует подсети во всех зонах доступности сети. Зона `ru-central1-b` в целевом каталоге сейчас отключена для создания подсетей; Terraform поэтому создаёт только подсети `a,d,e,f`. До подключения Serverless Container к этой VPC нужно подтвердить в Yandex Cloud, что временно недоступная зона `b` исключена из требования, либо дождаться её восстановления. До такого подтверждения нельзя считать private networking backend → PostgreSQL проверенным.

## Важно о расходах

Managed PostgreSQL — платный постоянно работающий ресурс. Дополнительно тарифицируются SSD, резервные копии, хранение объектов и образы контейнеров. Точную стоимость нельзя определить только по ID облака: она зависит от региона/зоны, конфигурации и фактического использования. Перед подтверждением проверьте актуальные ставки и свой прогноз в калькуляторе Yandex Cloud:

- https://yandex.cloud/ru/prices
- https://yandex.cloud/ru/prices/calculator

Выбранный `s3-c2-m8` и два хоста — минимальная стандартная конфигурация, которую показала консоль для текущего каталога. Она не является оценкой достаточной производительности для большой нагрузки.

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
