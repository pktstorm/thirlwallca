output "database_bucket" {
  value = aws_s3_bucket.backup["database"].id
}

output "media_bucket" {
  value = aws_s3_bucket.backup["media"].id
}

output "alerts_topic_arn" {
  value = aws_sns_topic.alerts.arn
}
