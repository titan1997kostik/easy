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

# Transactional application data: on-demand Serverless YDB.
# The 1 GiB storage ceiling matches the monthly free-tier storage allowance.
# RU usage remains separately billable if the shared monthly allowance is exceeded.
resource "yandex_ydb_database_serverless" "easy" {
  name                = "easy-v2-data"
  folder_id           = var.folder_id
  description         = "Transactional database for Easy 2.0"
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

# Single file/object store for Easy 2.0: photos, attachments and controlled exports.
# Private by default, capped at 1 GiB, without versioning to avoid duplicate stored bytes.
resource "yandex_storage_bucket" "assets" {
  bucket        = var.assets_bucket_name
  folder_id     = var.folder_id
  acl           = "private"
  force_destroy = false
  max_size      = 1073741824
  tags          = local.common_labels

  cors_rule {
    allowed_headers = ["*"]
    allowed_methods = ["GET", "HEAD", "PUT"]
    allowed_origins = [
      "https://titan1997kostik.github.io",
      "http://localhost:8000",
      "http://127.0.0.1:8000"
    ]
    expose_headers  = ["ETag"]
    max_age_seconds = 3600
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

# Database access is scoped to the Easy YDB database.
resource "yandex_ydb_database_iam_member" "runtime_editor" {
  database_id = yandex_ydb_database_serverless.easy.id
  role        = "ydb.editor"
  member      = "serviceAccount:${yandex_iam_service_account.runtime.id}"
}

# File access is scoped to the Easy assets bucket.
resource "yandex_storage_bucket_iam_binding" "runtime_assets_editor" {
  bucket  = yandex_storage_bucket.assets.bucket
  role    = "storage.editor"
  members = ["serviceAccount:${yandex_iam_service_account.runtime.id}"]
}

resource "yandex_resourcemanager_folder_iam_member" "runtime_logging_writer" {
  folder_id = var.folder_id
  role      = "logging.writer"
  member    = "serviceAccount:${yandex_iam_service_account.runtime.id}"
}
