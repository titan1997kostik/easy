terraform {
  required_version = ">= 1.11.0"

  required_providers {
    yandex = {
      source  = "yandex-cloud/yandex"
      version = "= 0.257.0"
    }
  }
}

provider "yandex" {
  cloud_id  = var.cloud_id
  folder_id = var.folder_id
  zone      = "ru-central1-a"
}

locals {
  common_labels = {
    application = "easy"
    environment = "v2"
    managed_by  = "terraform"
    cost_model  = "serverless"
  }
}

# On-demand Serverless YDB: no dedicated compute and no provisioned RCU charge.
# The 1 GB storage ceiling matches the monthly free-tier storage allowance.
# This is a storage safety ceiling, not a monthly bill cap for RU consumption.
resource "yandex_ydb_database_serverless" "easy" {
  name                = "easy-v2-data"
  folder_id           = var.folder_id
  description         = "Serverless transactional data store for Easy 2.0"
  deletion_protection = true
  labels              = local.common_labels

  serverless_database {
    enable_throttling_rcu_limit = false
    provisioned_rcu_limit       = 0
    storage_size_limit          = 1
    throttling_rcu_limit        = 0
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "yandex_iam_service_account" "runtime" {
  name        = "easy-v2-runtime"
  description = "Runtime identity for Easy 2.0 Cloud Functions"
  folder_id   = var.folder_id
  labels      = local.common_labels
}

# Grant database access only to the backend runtime identity.
resource "yandex_ydb_database_iam_member" "runtime_editor" {
  database_id = yandex_ydb_database_serverless.easy.id
  role        = "ydb.editor"
  member      = "serviceAccount:${yandex_iam_service_account.runtime.id}"
}

resource "yandex_resourcemanager_folder_iam_member" "runtime_logging_writer" {
  folder_id = var.folder_id
  role      = "logging.writer"
  member    = "serviceAccount:${yandex_iam_service_account.runtime.id}"
}
