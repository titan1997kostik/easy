variable "cloud_id" {
  description = "Yandex Cloud ID supplied for Easy 2.0."
  type        = string
  default     = "b1gqbp89r7p9jt0khnf4"
}

variable "folder_id" {
  description = "Yandex Cloud folder ID supplied for Easy 2.0."
  type        = string
  default     = "b1g58ujr40mhcko2gtsh"
}

variable "primary_zone" {
  description = "Availability zone for the first PostgreSQL host."
  type        = string
  default     = "ru-central1-a"

  validation {
    condition     = contains(["ru-central1-a", "ru-central1-b", "ru-central1-d"], var.primary_zone)
    error_message = "primary_zone must be one of the supported ru-central1 zones."
  }
}

variable "postgres_preset" {
  description = "Managed PostgreSQL compute preset. s2.micro is a conservative bootstrap size."
  type        = string
  default     = "s2.micro"
}

variable "postgres_disk_size_gb" {
  description = "Initial PostgreSQL SSD disk size in GiB."
  type        = number
  default     = 20

  validation {
    condition     = var.postgres_disk_size_gb >= 20 && var.postgres_disk_size_gb <= 1024
    error_message = "postgres_disk_size_gb must be between 20 and 1024 GiB."
  }
}

variable "assets_bucket_name" {
  description = "Globally unique private Object Storage bucket name."
  type        = string
  default     = "easy-v2-assets-b1gqbp89r7p9jt0khnf4"
}

variable "db_password" {
  description = "Password for the Easy 2.0 PostgreSQL application user. Passed at runtime by deploy.ps1 and written using the provider write-only field."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.db_password) >= 16 && !can(regex("[\\r\\n]", var.db_password))
    error_message = "db_password must be at least 16 characters and must not contain line breaks."
  }
}
