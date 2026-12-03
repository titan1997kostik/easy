#!/usr/bin/env bash
set -Eeuo pipefail

CLOUD_ID="b1gqbp89r7p9jt0khnf4"
FOLDER_ID="b1g58ujr40mhcko2gtsh"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PLAN_PATH="$SCRIPT_DIR/easy-v2.tfplan"

cleanup() {
  unset TF_VAR_db_password YC_TOKEN
  rm -f "$PLAN_PATH"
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

printf '\nEasy 2.0 — подготовка инфраструктуры Yandex Cloud\n'
printf 'Cloud ID : %s\nFolder ID: %s\n\n' "$CLOUD_ID" "$FOLDER_ID"

require_command yc "Установите Yandex Cloud CLI: https://yandex.cloud/ru/docs/cli/quickstart"
require_command terraform "Установите Terraform 1.11+: https://developer.hashicorp.com/terraform/install"

YC_TOKEN="$(yc iam create-token)"
export YC_TOKEN
export YC_CLOUD_ID="$CLOUD_ID"
export YC_FOLDER_ID="$FOLDER_ID"

read -r -s -p "Задайте пароль PostgreSQL easy_app (не менее 16 символов): " pass1
printf '\n'
read -r -s -p "Повторите пароль PostgreSQL: " pass2
printf '\n'
if [[ "$pass1" != "$pass2" ]]; then
  unset pass1 pass2
  printf 'Пароли не совпадают.\n' >&2
  exit 1
fi
if [[ "${#pass1}" -lt 16 || "$pass1" == *$'\n'* || "$pass1" == *$'\r'* ]]; then
  unset pass1 pass2
  printf 'Пароль должен содержать не менее 16 символов и не содержать переносов строк.\n' >&2
  exit 1
fi
export TF_VAR_db_password="$pass1"
unset pass1 pass2

printf '\n1/4 Инициализация Terraform...\n'
terraform init

printf '\n2/4 Проверка конфигурации...\n'
terraform fmt -recursive
terraform validate

printf '\n3/4 Расчёт плана (пока ничего не создаётся)...\n'
terraform plan -out="$PLAN_PATH"

printf '\nПлан готов. Будут созданы сеть, три подсети, группа безопасности, PostgreSQL, закрытый бакет Object Storage, Container Registry и сервисный аккаунт.\n'
printf 'База PostgreSQL и бакет защищены от случайного удаления.\n'
printf 'Ресурсы Yandex Cloud тарифицируются. Тарифы: https://yandex.cloud/ru/prices\n\n'
read -r -p "Чтобы создать ресурсы и начать списание средств, введите CREATE: " approval
if [[ "$approval" != "CREATE" ]]; then
  printf 'Отменено. Ресурсы не создавались.\n'
  exit 0
fi

printf '\n4/4 Создание ресурсов...\n'
terraform apply "$PLAN_PATH"

printf '\nГотово. Параметры созданной инфраструктуры:\n'
terraform output
