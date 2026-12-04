# Windows: бюджетная инфраструктура Easy 2.0 в Yandex Cloud

Единая облачная платформа для хранения приложения — Yandex Cloud:
- YDB Serverless — рабочие данные;
- Object Storage STANDARD — фото, вложения и файлы.

Целевой расход — не более 500 ₽/месяц. Managed PostgreSQL за 11 882,88 ₽/месяц исключён. Cloudflare R2 не использовать в целевой архитектуре; его файлы будут перенесены в Yandex Object Storage.

## Требования

- Yandex Cloud CLI: https://yandex.cloud/ru/docs/cli/quickstart
- Terraform 1.11.0 или новее: https://developer.hashicorp.com/terraform/install
- PowerShell 7 (или Windows PowerShell 5.1)

## Подготовка

1. Установите Yandex Cloud CLI и выполните `yc init`.
2. Убедитесь, что выбран правильный Cloud и Folder (уже зафиксированы в Terraform).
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

**Скрипт не выполняет `terraform apply` и не создаёт облачные ресурсы.** Не запускать apply, пока не проверены план, оценка расходов и не получено отдельное подтверждение.

## IAM identities

Terraform задаёт две service accounts:
- `easy-v2-runtime`: доступ к YDB, Cloud Logging и folder-level право выпустить ephemeral Object Storage credentials.
- `easy-v2-storage-signer`: `storage.editor` только на приватный bucket.

Runtime выпускает короткоживущие ephemeral credentials для фиксированного signer SA. IAM policy ограничивает действие и конкретный object key; браузер получает только presigned POST форму или GET URL, но никогда не получает IAM token или S3 secret.

## Бюджет

Ежемесячные бесплатные объёмы:
- YDB: 1 млн RU + 1 ГБ storage.
- Object Storage: 1 ГБ + 10 000 write/list ops + 100 000 read ops.
- Cloud Functions: 1 млн calls + 10 ГБ×час.
- API Gateway: 100 000 requests.
- Cloud Logging: 5 ГБ logs.

Бесплатные квоты общие на billing account и не являются жёсткой блокировкой расходов. Поддерживать фактическое потребление ниже внутренних лимитов в `docs/EASY2_BUDGET_PLAN.md`.

## Статус

На момент последней read-only проверки в указанном каталоге ещё не было YDB database и Object Storage bucket. Authenticated Terraform plan/apply не выполнялись, ресурсы не создавались. Публичные feature flags backend остаются выключены.
