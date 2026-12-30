from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    database_url: str = "postgresql+asyncpg://thirlwall:thirlwall_dev@localhost:5432/thirlwall"

    aws_region: str = "us-east-1"
    cognito_user_pool_id: str = ""
    cognito_client_id: str = ""
    cognito_region: str = "us-east-1"

    s3_media_bucket: str = "thirlwall-media"
    s3_region: str = "us-east-1"
    # Where Terraform keeps the key for photo cookies: see services/media_access.py
    media_key_parameter: str = "/thirlwall/media-key"

    # Public site address, used to build the links we email to people
    frontend_url: str = "https://thirlwall.ca"
    email_sender: str = "Thirlwall.ca <noreply@thirlwall.ca>"

    api_cors_origins: str = "http://localhost:5173"

    class Config:
        env_file = ".env"

settings = Settings()
