variable "project_name" {
  type = string
}

variable "media_bucket_arn" {
  type = string
}

variable "versioned_media_bucket_name" {
  type        = string
  description = "Taken from the versioning resource, because replication needs versioning on first"
}

variable "server_role_name" {
  type = string
}
