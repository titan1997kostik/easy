variable "cloud_id" {
  description = "Yandex Cloud ID for Easy 2.0."
  type        = string
  default     = "b1gqbp89r7p9jt0khnf4"
}

variable "folder_id" {
  description = "Yandex Cloud folder ID for Easy 2.0."
  type        = string
  default     = "b1g58ujr40mhcko2gtsh"
}

variable "assets_bucket_name" {
  description = "Globally unique private Yandex Object Storage bucket for Easy 2.0."
  type        = string
  default     = "easy-v2-assets-b1gqbp89r7p9jt0khnf4"

  validation {
    condition     = length(var.assets_bucket_name) >= 3 && length(var.assets_bucket_name) <= 63
    error_message = "assets_bucket_name must be between 3 and 63 characters."
  }
}
