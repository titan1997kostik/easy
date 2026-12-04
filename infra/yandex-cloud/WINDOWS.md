# Windows: подготовка бюджетной инфраструктуры Easy 2.0

Текущая конфигурация использует YDB Serverless и Object Storage с лимитами хранения по 1 ГБ. Managed PostgreSQL, виртуальные машины и VPC в этом варианте не создаются.

## Требования

- Yandex Cloud CLI: https://yandex.cloud/ru/docs/cli/quickstart
- Terraform 1.11.0 или новее: https://developer.hashicorp.com/terraform/install
- PowerShell 7 (или Windows PowerShell 5.1)

## Подготовка

1. Установите Yandex Cloud CLI и выполните `yc init`.
2. Убедитесь, что выбран целевой аккаунт Yandex Cloud.
3. Установите Terraform 1.11+.
4. Перейдите в `infra/yandex-cloud` рабочей ветки `easy-v2/yandex-cloud`.
5. Запустите:

```powershell
.\deploy.ps1
```

Скрипт автоматически получает временный IAM-токен и запускает только:

- `terraform init`
- `terraform fmt`
- `terraform validate`
- `terraform plan`

**Скрипт не выполняет `terraform apply` и не создаёт облачные ресурсы.** Не запускайте apply, пока не проверены план и расчёт бюджета и пока не получено отдельное согласование.

## Бюджет

Проектное ограничение — не более 500 ₽/месяц. Архитектура рассчитана на использование ежемесячных free tier YDB, Cloud Functions, API Gateway и Object Storage. Free tier общий для всех облаков платежного аккаунта и не является жёстким лимитом списаний. Контролируйте фактическое потребление и не включайте платную выделенную производительность YDB.
