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

function ConvertFrom-SecureStringToPlainText([Security.SecureString]$Value) {
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
    try {
        return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    }
}

Write-Host "Easy 2.0 — подготовка инфраструктуры Yandex Cloud" -ForegroundColor Cyan
Write-Host "Cloud ID : $ExpectedCloudId"
Write-Host "Folder ID: $ExpectedFolderId"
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

$pass1 = Read-Host "Задайте пароль PostgreSQL easy_app (не менее 16 символов)" -AsSecureString
$pass2 = Read-Host "Повторите пароль PostgreSQL" -AsSecureString
$plain1 = ConvertFrom-SecureStringToPlainText $pass1
$plain2 = ConvertFrom-SecureStringToPlainText $pass2

if ($plain1 -ne $plain2) {
    $plain1 = $null
    $plain2 = $null
    throw "Пароли не совпадают."
}
if ($plain1.Length -lt 16 -or $plain1.Contains("`n") -or $plain1.Contains("`r")) {
    $plain1 = $null
    $plain2 = $null
    throw "Пароль должен содержать не менее 16 символов и не содержать переносов строк."
}

$env:TF_VAR_db_password = $plain1
$plain1 = $null
$plain2 = $null

$planPath = Join-Path $ScriptRoot "easy-v2.tfplan"
try {
    Write-Host ""
    Write-Host "1/4 Инициализация Terraform..." -ForegroundColor Cyan
    terraform init
    if ($LASTEXITCODE -ne 0) { throw "terraform init завершился с ошибкой." }

    Write-Host ""
    Write-Host "2/4 Проверка конфигурации..." -ForegroundColor Cyan
    terraform fmt -recursive
    if ($LASTEXITCODE -ne 0) { throw "terraform fmt завершился с ошибкой." }
    terraform validate
    if ($LASTEXITCODE -ne 0) { throw "terraform validate завершился с ошибкой." }

    Write-Host ""
    Write-Host "3/4 Расчёт плана (пока ничего не создаётся)..." -ForegroundColor Cyan
    terraform plan -out=$planPath
    if ($LASTEXITCODE -ne 0) { throw "terraform plan завершился с ошибкой." }

    Write-Host ""
    Write-Host "План готов. Будут созданы сеть, три подсети, группа безопасности, PostgreSQL, закрытый бакет Object Storage, Container Registry и сервисный аккаунт."
    Write-Host "База PostgreSQL и бакет защищены от случайного удаления."
    Write-Host "Ресурсы Yandex Cloud тарифицируются. Перед применением проверьте тарифы: https://yandex.cloud/ru/prices"
    Write-Host ""

    $approval = Read-Host "Чтобы создать ресурсы и начать списание средств, введите CREATE"
    if ($approval -cne "CREATE") {
        Write-Host "Отменено. Ресурсы не создавались." -ForegroundColor Yellow
        return
    }

    Write-Host ""
    Write-Host "4/4 Создание ресурсов..." -ForegroundColor Cyan
    terraform apply $planPath
    if ($LASTEXITCODE -ne 0) { throw "terraform apply завершился с ошибкой." }

    Write-Host ""
    Write-Host "Готово. Параметры созданной инфраструктуры:" -ForegroundColor Green
    terraform output
}
finally {
    Remove-Item Env:TF_VAR_db_password -ErrorAction SilentlyContinue
    Remove-Item Env:YC_TOKEN -ErrorAction SilentlyContinue
    Remove-Item $planPath -Force -ErrorAction SilentlyContinue
}
