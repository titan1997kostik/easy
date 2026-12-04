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

output "runtime_service_account_id" {
  value       = yandex_iam_service_account.runtime.id
  description = "Service account ID for the future Cloud Function."
}
