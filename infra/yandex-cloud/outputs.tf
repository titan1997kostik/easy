output "cloud_id" {
  value       = var.cloud_id
  description = "Yandex Cloud ID."
}

output "folder_id" {
  value       = var.folder_id
  description = "Yandex Cloud folder ID."
}

output "vpc_network_id" {
  value       = yandex_vpc_network.easy.id
  description = "Private VPC network ID. Configure the future Serverless Container to use this network."
}

output "postgres_cluster_id" {
  value       = yandex_mdb_postgresql_cluster.easy.id
  description = "Managed PostgreSQL cluster ID."
}

output "postgres_host_fqdn" {
  value       = yandex_mdb_postgresql_cluster.easy.host[0].fqdn
  description = "PostgreSQL primary host FQDN."
}

output "postgres_port" {
  value       = 6432
  description = "Managed PostgreSQL connection port."
}

output "postgres_database" {
  value       = yandex_mdb_postgresql_database.easy.name
  description = "Application database name."
}

output "postgres_user" {
  value       = yandex_mdb_postgresql_user.easy_app.name
  description = "Application database user. Password is intentionally not output."
}

output "assets_bucket_name" {
  value       = yandex_storage_bucket.assets.bucket
  description = "Private Object Storage bucket for images and backup archives."
}

output "assets_bucket_endpoint" {
  value       = "https://storage.yandexcloud.net/${yandex_storage_bucket.assets.bucket}"
  description = "S3-compatible Object Storage endpoint."
}

output "container_registry_id" {
  value       = yandex_container_registry.easy.id
  description = "Container Registry ID for future Easy backend images."
}

output "runtime_service_account_id" {
  value       = yandex_iam_service_account.runtime.id
  description = "Service account ID for the future backend container."
}


output "postgres_host_fqdns" {
  value       = [for host in yandex_mdb_postgresql_cluster.easy.host : host.fqdn]
  description = "FQDNs of all PostgreSQL hosts."
}
