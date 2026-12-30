output "frontend_bucket_name" {
  value = aws_s3_bucket.frontend.id
}

output "frontend_bucket_domain" {
  value = aws_s3_bucket_website_configuration.frontend.website_endpoint
}

output "media_bucket_name" {
  value = aws_s3_bucket.media.id
}

output "media_bucket_arn" {
  value = aws_s3_bucket.media.arn
}

output "media_bucket_regional_domain" {
  value = aws_s3_bucket.media.bucket_regional_domain_name
}

output "versioned_media_bucket_name" {
  value = aws_s3_bucket_versioning.media.bucket
}
