output "cloud_id" {
  value       = var.cloud_id
  description = "Yandex Cloud ID."
}

output "folder_id" {
  value       = var.folder_id
  description = "Yandex Cloud folder ID."
}

output "ydb_database_id" {
  value       = yandex_ydb_database_serverless.easy.id
  description = "Serverless YDB database ID."
}

output "ydb_database_path" {
  value       = yandex_ydb_database_serverless.easy.database_path
  description = "Full YDB database path for the Node.js SDK."
}

output "ydb_endpoint" {
  value       = yandex_ydb_database_serverless.easy.ydb_full_endpoint
  description = "YDB gRPC endpoint for the Node.js SDK."
}

output "assets_bucket_name" {
  value       = yandex_storage_bucket.assets.bucket
  description = "Private Yandex Object Storage bucket, capped at 1 GiB."
}

output "assets_bucket_endpoint" {
  value       = "https://storage.yandexcloud.net/${yandex_storage_bucket.assets.bucket}"
  description = "S3-compatible Object Storage endpoint."
}

output "runtime_service_account_id" {
  value       = yandex_iam_service_account.runtime.id
  description = "Service account ID for the future Cloud Function."
}

output "storage_signer_service_account_id" {
  value       = yandex_iam_service_account.storage_signer.id
  description = "Service account ID fixed as the subject for scoped ephemeral Object Storage keys."
}
