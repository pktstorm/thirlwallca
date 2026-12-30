variable "project_name" {
  type = string
}

variable "domain_name" {
  type = string
}

variable "certificate_arn" {
  type = string
}

variable "frontend_bucket_domain" {
  type = string
}

variable "api_origin_domain" {
  type = string
}

variable "zone_id" {
  type = string
}

variable "media_bucket_regional_domain" {
  type = string
}

variable "media_bucket_arn" {
  type = string
}

variable "media_bucket_name" {
  type = string
}

variable "server_role_name" {
  type        = string
  description = "IAM role of the API server, which signs the photo cookies"
}

variable "require_signed_media" {
  type        = bool
  description = "Refuse photos to browsers that aren't signed in"
}
