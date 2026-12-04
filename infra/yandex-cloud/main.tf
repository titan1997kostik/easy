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
  zone      = var.primary_zone
}

locals {
  subnet_zones = {
    a = {
      zone = "ru-central1-a"
      cidr = "10.42.1.0/24"
    }
    d = {
      zone = "ru-central1-d"
      cidr = "10.42.2.0/24"
    }
    e = {
      zone = "ru-central1-e"
      cidr = "10.42.3.0/24"
    }
    f = {
      zone = "ru-central1-f"
      cidr = "10.42.4.0/24"
    }
  }

  primary_subnet_key   = element(split("-", var.primary_zone), 2)
  secondary_subnet_key = element(split("-", var.secondary_zone), 2)

  common_labels = {
    application = "easy"
    environment = "v2"
    managed_by  = "terraform"
  }
}

resource "yandex_vpc_network" "easy" {
  name        = "easy-v2-network"
  description = "Private network for Easy 2.0"
  labels      = local.common_labels
}

resource "yandex_vpc_subnet" "easy" {
  for_each = local.subnet_zones

  name           = "easy-v2-subnet-${each.key}"
  description    = "Easy 2.0 subnet in ${each.value.zone}"
  zone           = each.value.zone
  network_id     = yandex_vpc_network.easy.id
  v4_cidr_blocks = [each.value.cidr]
  labels         = local.common_labels
}

resource "yandex_vpc_security_group" "postgres" {
  name        = "easy-v2-postgres"
  description = "Allows Managed PostgreSQL access from Yandex Serverless Containers"
  network_id  = yandex_vpc_network.easy.id
  labels      = local.common_labels

  ingress {
    description    = "Serverless Containers service subnet"
    protocol       = "TCP"
    port           = 6432
    v4_cidr_blocks = ["198.19.0.0/16"]
  }

  egress {
    description    = "Outbound traffic"
    protocol       = "ANY"
    v4_cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "yandex_mdb_postgresql_cluster" "easy" {
  name                = "easy-v2-postgres"
  description         = "Database for Easy 2.0"
  environment         = "PRODUCTION"
  network_id          = yandex_vpc_network.easy.id
  security_group_ids  = [yandex_vpc_security_group.postgres.id]
  deletion_protection = true
  labels              = local.common_labels

  config {
    version                   = "17"
    backup_retain_period_days = 7

    resources {
      resource_preset_id = var.postgres_preset
      disk_type_id       = "network-ssd"
      disk_size          = var.postgres_disk_size_gb
    }

    access {
      serverless = true
    }
  }

  host {
    zone      = var.primary_zone
    subnet_id = yandex_vpc_subnet.easy[local.primary_subnet_key].id
  }

  host {
    zone      = var.secondary_zone
    subnet_id = yandex_vpc_subnet.easy[local.secondary_subnet_key].id
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "yandex_mdb_postgresql_user" "easy_app" {
  cluster_id         = yandex_mdb_postgresql_cluster.easy.id
  name               = "easy_app"
  password_wo        = var.db_password
  password_wo_version = 1
  conn_limit         = 50
}

resource "yandex_mdb_postgresql_database" "easy" {
  cluster_id = yandex_mdb_postgresql_cluster.easy.id
  name       = "easy"
  owner      = yandex_mdb_postgresql_user.easy_app.name

  depends_on = [yandex_mdb_postgresql_user.easy_app]
}

resource "yandex_storage_bucket" "assets" {
  bucket     = var.assets_bucket_name
  folder_id  = var.folder_id
  acl        = "private"
  force_destroy = false
  tags       = local.common_labels

  versioning {
    enabled = true
  }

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

resource "yandex_container_registry" "easy" {
  name      = "easy-v2"
  folder_id = var.folder_id
  labels    = local.common_labels
}

resource "yandex_iam_service_account" "runtime" {
  name        = "easy-v2-runtime"
  description = "Runtime identity for Easy 2.0 backend containers"
  folder_id   = var.folder_id
}

resource "yandex_container_registry_iam_binding" "runtime_registry_puller" {
  registry_id = yandex_container_registry.easy.id
  role        = "container-registry.images.puller"
  members     = ["serviceAccount:${yandex_iam_service_account.runtime.id}"]
}

resource "yandex_resourcemanager_folder_iam_member" "runtime_logging_writer" {
  folder_id = var.folder_id
  role      = "logging.writer"
  member    = "serviceAccount:${yandex_iam_service_account.runtime.id}"
}

resource "yandex_storage_bucket_iam_binding" "runtime_assets_editor" {
  bucket  = yandex_storage_bucket.assets.bucket
  role    = "storage.editor"
  members = ["serviceAccount:${yandex_iam_service_account.runtime.id}"]
}
