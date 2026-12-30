# CloudFront Function to strip /media prefix for S3 origin
resource "aws_cloudfront_function" "media_uri_rewrite" {
  name    = "${var.project_name}-media-uri-rewrite"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = <<-EOF
    function handler(event) {
      var request = event.request;
      request.uri = request.uri.replace(/^\/media/, '');
      return request;
    }
  EOF
}

# Pages like /tree exist only in the app, so every address without a file name
# gets the app itself. Missing files and the API keep their own answers.
resource "aws_cloudfront_function" "pages" {
  name    = "${var.project_name}-pages"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = <<-EOF
    function handler(event) {
      var request = event.request;
      if (!/\.[a-z0-9]+$/i.test(request.uri)) {
        request.uri = '/index.html';
      }
      return request;
    }
  EOF
}

locals {
  # Also sent by `vite preview`, so the browser tests run under it
  site_policy = jsondecode(file("${path.module}/headers.json")).contentSecurityPolicy
}

resource "aws_cloudfront_response_headers_policy" "security" {
  for_each = {
    site  = local.site_policy
    files = "script-src 'none'; frame-ancestors 'none'" # uploads are never programs
  }
  name = "${var.project_name}-${each.key}"

  security_headers_config {
    strict_transport_security {
      access_control_max_age_sec = 31536000
      override                   = true
    }
    content_type_options {
      override = true
    }
    frame_options {
      frame_option = "DENY"
      override     = true
    }
    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = true
    }
    content_security_policy {
      content_security_policy = each.value
      override                = true
    }
  }
}

# Key for the cookies that let signed-in browsers load photos. The API reads the
# private half from Parameter Store: see backend/app/services/media_access.py
resource "tls_private_key" "media" {
  algorithm = "RSA"
  rsa_bits  = 2048
}

resource "aws_cloudfront_public_key" "media" {
  name        = "${var.project_name}-media"
  encoded_key = tls_private_key.media.public_key_pem
}

resource "aws_cloudfront_key_group" "media" {
  name  = "${var.project_name}-media"
  items = [aws_cloudfront_public_key.media.id]
}

resource "aws_ssm_parameter" "media_key" {
  name = "/${var.project_name}/media-key"
  type = "SecureString"
  value = jsonencode({
    key_id      = aws_cloudfront_public_key.media.id
    private_key = tls_private_key.media.private_key_pem
  })
}

resource "aws_iam_role_policy" "media_key" {
  name = "${var.project_name}-media-key"
  role = var.server_role_name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "ssm:GetParameter"
      Resource = aws_ssm_parameter.media_key.arn
    }]
  })
}

# OAC for media bucket
resource "aws_cloudfront_origin_access_control" "media" {
  name                              = "${var.project_name}-media-oac"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_distribution" "main" {
  enabled             = true
  is_ipv6_enabled     = true
  default_root_object = "index.html"
  aliases             = [var.domain_name, "www.${var.domain_name}"]
  price_class         = "PriceClass_100" # US + Europe only (cheapest)

  # Frontend origin (S3)
  origin {
    domain_name = var.frontend_bucket_domain
    origin_id   = "s3-frontend"

    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "http-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }

  # API origin (EC2)
  origin {
    domain_name = var.api_origin_domain
    origin_id   = "api"

    custom_origin_config {
      http_port              = 8000
      https_port             = 443
      origin_protocol_policy = "http-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }

  # Media origin (S3 via OAC)
  origin {
    domain_name              = var.media_bucket_regional_domain
    origin_id                = "s3-media"
    origin_access_control_id = aws_cloudfront_origin_access_control.media.id
  }

  # Default behavior -> S3 frontend
  default_cache_behavior {
    allowed_methods  = ["GET", "HEAD", "OPTIONS"]
    cached_methods   = ["GET", "HEAD"]
    target_origin_id = "s3-frontend"

    forwarded_values {
      query_string = false
      cookies {
        forward = "none"
      }
    }

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.pages.arn
    }

    response_headers_policy_id = aws_cloudfront_response_headers_policy.security["site"].id

    viewer_protocol_policy = "redirect-to-https"
    min_ttl                = 0
    default_ttl            = 3600
    max_ttl                = 86400
  }

  # API behavior -> EC2
  ordered_cache_behavior {
    path_pattern     = "/api/*"
    allowed_methods  = ["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"]
    cached_methods   = ["GET", "HEAD"]
    target_origin_id = "api"

    forwarded_values {
      query_string = true
      headers      = ["Authorization", "Content-Type", "Host", "Origin", "X-Forwarded-Proto"]
      cookies {
        forward = "all"
      }
    }

    response_headers_policy_id = aws_cloudfront_response_headers_policy.security["site"].id

    viewer_protocol_policy = "redirect-to-https"
    min_ttl                = 0
    default_ttl            = 0
    max_ttl                = 0
  }

  # Media behavior -> S3 media bucket via OAC
  ordered_cache_behavior {
    path_pattern     = "/media/*"
    allowed_methods  = ["GET", "HEAD", "OPTIONS"]
    cached_methods   = ["GET", "HEAD"]
    target_origin_id = "s3-media"

    # Who may load a photo. Off until the site is known to be sending the cookies.
    trusted_key_groups = var.require_signed_media ? [aws_cloudfront_key_group.media.id] : null

    forwarded_values {
      query_string = false
      cookies {
        forward = "none"
      }
    }

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.media_uri_rewrite.arn
    }

    response_headers_policy_id = aws_cloudfront_response_headers_policy.security["files"].id

    viewer_protocol_policy = "redirect-to-https"
    min_ttl                = 0
    default_ttl            = 86400  # 24 hours
    max_ttl                = 604800 # 7 days
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    acm_certificate_arn      = var.certificate_arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }
}

# DNS record pointing to CloudFront
resource "aws_route53_record" "main" {
  zone_id = var.zone_id
  name    = var.domain_name
  type    = "A"

  alias {
    name                   = aws_cloudfront_distribution.main.domain_name
    zone_id                = aws_cloudfront_distribution.main.hosted_zone_id
    evaluate_target_health = false
  }
}

# www subdomain -> same CloudFront distribution
resource "aws_route53_record" "www" {
  zone_id = var.zone_id
  name    = "www.${var.domain_name}"
  type    = "A"

  alias {
    name                   = aws_cloudfront_distribution.main.domain_name
    zone_id                = aws_cloudfront_distribution.main.hosted_zone_id
    evaluate_target_health = false
  }
}

# Allow CloudFront OAC to read from media bucket
resource "aws_s3_bucket_policy" "media" {
  bucket = var.media_bucket_name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "AllowCloudFrontOAC"
        Effect = "Allow"
        Principal = {
          Service = "cloudfront.amazonaws.com"
        }
        Action   = "s3:GetObject"
        Resource = "${var.media_bucket_arn}/*"
        Condition = {
          StringEquals = {
            "AWS:SourceArn" = aws_cloudfront_distribution.main.arn
          }
        }
      }
    ]
  })
}
