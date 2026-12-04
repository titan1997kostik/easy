$ErrorActionPreference = "Stop"

$ExpectedCloudId  = "b1gqbp89r7p9jt0khnf4"
$ExpectedFolderId = "b1g58ujr40mhcko2gtsh"
$ScriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ScriptRoot

function Require-Command([string]$Name, [string]$InstallHint) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "$Name не найден. $InstallHint"
    }
}

Write-Host "Easy 2.0 — проверка бюджетной serverless-инфраструктуры Yandex Cloud" -ForegroundColor Cyan
Write-Host "Cloud ID : $ExpectedCloudId"
Write-Host "Folder ID: $ExpectedFolderId"
Write-Host ""
Write-Host "Этот скрипт только проверяет конфигурацию и показывает Terraform plan."
Write-Host "Он НЕ создаёт ресурсы и НЕ выполняет terraform apply."
Write-Host "Ожидаемый набор: Serverless YDB (лимит 1 ГБ), private Yandex Object Storage (лимит 1 ГБ), runtime service account и права YDB/Storage/logging. R2 в целевой архитектуре не используется."
Write-Host ""

Require-Command "yc" "Установите Yandex Cloud CLI: https://yandex.cloud/ru/docs/cli/quickstart"
Require-Command "terraform" "Установите Terraform: https://developer.hashicorp.com/terraform/install"

$terraformVersion = (& terraform version -json | ConvertFrom-Json).terraform_version
if ([version]$terraformVersion -lt [version]"1.11.0") {
    throw "Нужен Terraform 1.11.0 или новее. Установлена версия $terraformVersion."
}

$ycToken = (& yc iam create-token 2>$null | Out-String).Trim()
if (-not $ycToken) {
    throw "Не удалось получить IAM-токен. Сначала выполните yc init и войдите в свой Yandex Cloud аккаунт."
}

$env:YC_TOKEN = $ycToken
$env:YC_CLOUD_ID = $ExpectedCloudId
$env:YC_FOLDER_ID = $ExpectedFolderId

try {
    Write-Host ""
    Write-Host "1/4 Инициализация Terraform..." -ForegroundColor Cyan
    terraform init
    if ($LASTEXITCODE -ne 0) { throw "terraform init завершился с ошибкой." }

    Write-Host ""
    Write-Host "2/4 Форматирование и проверка конфигурации..." -ForegroundColor Cyan
    terraform fmt -recursive
    if ($LASTEXITCODE -ne 0) { throw "terraform fmt завершился с ошибкой." }
    terraform validate
    if ($LASTEXITCODE -ne 0) { throw "terraform validate завершился с ошибкой." }

    Write-Host ""
    Write-Host "3/4 Расчёт плана (ничего не создаётся)..." -ForegroundColor Cyan
    terraform plan
    if ($LASTEXITCODE -ne 0) { throw "terraform plan завершился с ошибкой." }

    Write-Host ""
    Write-Host "4/4 Проверка завершена." -ForegroundColor Green
    Write-Host "Не запускайте terraform apply до проверки плана, расчёта расходов и отдельного согласования."
}
finally {
    Remove-Item Env:YC_TOKEN -ErrorAction SilentlyContinue
    Remove-Item Env:YC_CLOUD_ID -ErrorAction SilentlyContinue
    Remove-Item Env:YC_FOLDER_ID -ErrorAction SilentlyContinue
}
