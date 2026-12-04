# Windows: подготовка бюджетной инфраструктуры Easy 2.0

Текущая конфигурация использует YDB Serverless. Фотографии остаются в существующей Cloudflare R2 интеграции в рамках бесплатных квот; новый Yandex Object Storage bucket не создаётся. Managed PostgreSQL, виртуальные машины, NAT и VPC не создаются.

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

Проектное ограничение — не более 500 ₽/месяц. Архитектура рассчитана на использование free tier YDB, Cloud Functions, API Gateway, Cloudflare R2 Standard и Workers Free. Yandex free tier общий для всех облаков платежного аккаунта, а Cloudflare free quotas зависят от тарифа/учётной записи. Ни один из них не является универсальным жёстким лимитом для всей системы. Контролируйте фактическое потребление и не включайте платную выделенную производительность YDB.
