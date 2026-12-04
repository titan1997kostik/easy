#!/usr/bin/env bash
set -Eeuo pipefail

CLOUD_ID="b1gqbp89r7p9jt0khnf4"
FOLDER_ID="b1g58ujr40mhcko2gtsh"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

cleanup() {
  unset YC_TOKEN YC_CLOUD_ID YC_FOLDER_ID
}
trap cleanup EXIT INT TERM

cd "$SCRIPT_DIR"

require_command() {
  local name="$1"
  local hint="$2"
  if ! command -v "$name" >/dev/null 2>&1; then
    printf 'Не найдена команда %s. %s\n' "$name" "$hint" >&2
    exit 1
  fi
}

printf '\nEasy 2.0 — проверка бюджетной serverless-инфраструктуры Yandex Cloud\n'
printf 'Cloud ID : %s\nFolder ID: %s\n\n' "$CLOUD_ID" "$FOLDER_ID"
printf 'Скрипт только проверит конфигурацию и покажет terraform plan.\n'
printf 'Он НЕ создаёт ресурсы и НЕ запускает terraform apply.\n'
printf 'Ожидаемый набор: Serverless YDB (лимит 1 ГБ), private Yandex Object Storage (лимит 1 ГБ), runtime service account и права YDB/Storage/logging. R2 в целевой архитектуре не используется.\n\n'

require_command yc "Установите Yandex Cloud CLI: https://yandex.cloud/ru/docs/cli/quickstart"
require_command terraform "Установите Terraform 1.11+: https://developer.hashicorp.com/terraform/install"

YC_TOKEN="$(yc iam create-token)"
export YC_TOKEN
export YC_CLOUD_ID="$CLOUD_ID"
export YC_FOLDER_ID="$FOLDER_ID"

printf '\n1/4 Инициализация Terraform...\n'
terraform init

printf '\n2/4 Форматирование и проверка конфигурации...\n'
terraform fmt -recursive
terraform validate

printf '\n3/4 Расчёт плана (ничего не создаётся)...\n'
terraform plan

printf '\n4/4 Проверка завершена.\n'
printf 'Не запускайте terraform apply до проверки плана, расчёта расходов и отдельного согласования.\n'
