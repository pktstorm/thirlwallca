# Copies of the family's data, kept in another region so that losing the server,
# a bucket or a whole region doesn't lose the data.

terraform {
  required_providers {
    aws = {
      source                = "hashicorp/aws"
      configuration_aliases = [aws.backup]
    }
  }
}

data "aws_caller_identity" "current" {}

locals {
  buckets = {
    database = "${var.project_name}-database-backup-${data.aws_caller_identity.current.account_id}"
    media    = "${var.project_name}-media-backup-${data.aws_caller_identity.current.account_id}"
  }
  heartbeat = {
    namespace = "${var.project_name}/backup"
    metric    = "DatabaseBackupSucceeded"
  }
}

resource "aws_s3_bucket" "backup" {
  for_each = local.buckets
  provider = aws.backup
  bucket   = each.value

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_public_access_block" "backup" {
  for_each = aws_s3_bucket.backup
  provider = aws.backup
  bucket   = each.value.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "backup" {
  for_each = aws_s3_bucket.backup
  provider = aws.backup
  bucket   = each.value.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

# Overwriting a backup keeps the previous copy
resource "aws_s3_bucket_versioning" "backup" {
  for_each = aws_s3_bucket.backup
  provider = aws.backup
  bucket   = each.value.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "database" {
  provider = aws.backup
  bucket   = aws_s3_bucket_versioning.backup["database"].bucket

  rule {
    id     = "daily"
    status = "Enabled"
    filter {
      prefix = "daily/"
    }
    expiration {
      days = 35
    }
    noncurrent_version_expiration {
      noncurrent_days = 35
    }
  }

  rule {
    id     = "monthly"
    status = "Enabled"
    filter {
      prefix = "monthly/"
    }
    expiration {
      days = 400
    }
    noncurrent_version_expiration {
      noncurrent_days = 35
    }
  }

  rule {
    id     = "cleanup-multipart"
    status = "Enabled"
    filter {}
    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }
}

# ---------------------------------------------------------------------------
# Photos: S3 copies each new or changed file by itself. Deletions are not
# copied, so a photo removed from the site is still in the backup.
# ---------------------------------------------------------------------------
resource "aws_iam_role" "replication" {
  name = "${var.project_name}-media-replication"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "s3.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy" "replication" {
  name = "${var.project_name}-media-replication"
  role = aws_iam_role.replication.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:GetReplicationConfiguration", "s3:ListBucket"]
        Resource = var.media_bucket_arn
      },
      {
        Effect = "Allow"
        Action = [
          "s3:GetObjectVersionForReplication",
          "s3:GetObjectVersionAcl",
          "s3:GetObjectVersionTagging",
        ]
        Resource = "${var.media_bucket_arn}/*"
      },
      {
        Effect   = "Allow"
        Action   = ["s3:ReplicateObject", "s3:ReplicateTags"]
        Resource = "${aws_s3_bucket.backup["media"].arn}/*"
      },
    ]
  })
}

resource "aws_s3_bucket_replication_configuration" "media" {
  bucket = var.versioned_media_bucket_name
  role   = aws_iam_role.replication.arn

  rule {
    id     = "backup"
    status = "Enabled"
    filter {}
    delete_marker_replication {
      status = "Disabled"
    }
    destination {
      bucket = aws_s3_bucket.backup["media"].arn
    }
  }

  depends_on = [aws_s3_bucket_versioning.backup, aws_iam_role_policy.replication]
}

# ---------------------------------------------------------------------------
# Database: the server may add backups, but can't read or delete them, so
# someone who breaks into it can't destroy them.
# ---------------------------------------------------------------------------
resource "aws_iam_role_policy" "database" {
  name = "${var.project_name}-database-backup"
  role = var.server_role_name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "s3:PutObject"
        Resource = "${aws_s3_bucket.backup["database"].arn}/*"
      },
      {
        Effect   = "Allow"
        Action   = "cloudwatch:PutMetricData"
        Resource = "*"
        Condition = {
          StringEquals = { "cloudwatch:namespace" = local.heartbeat.namespace }
        }
      },
    ]
  })
}

# The server reports each success. Silence for 30 hours raises the alarm, so it
# also goes off if the server, the timer or the script stops working.
resource "aws_sns_topic" "alerts" {
  name = "${var.project_name}-backup-alerts"
}

resource "aws_cloudwatch_metric_alarm" "database" {
  alarm_name          = "${var.project_name}-database-backup-missing"
  alarm_description   = "No database backup has succeeded for 30 hours. See docs/backups.md."
  namespace           = local.heartbeat.namespace
  metric_name         = local.heartbeat.metric
  statistic           = "Sum"
  comparison_operator = "LessThanThreshold"
  threshold           = 1
  period              = 21600
  evaluation_periods  = 5
  datapoints_to_alarm = 5
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}
