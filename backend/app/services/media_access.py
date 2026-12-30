"""Lets signed-in browsers load photos, and nobody else.

CloudFront serves /media/* only to browsers holding three cookies signed with a
key it trusts. We hand them out with the user's profile, which the site loads
every time it opens. Terraform makes the key and puts it in Parameter Store.
Until it has, there is no key, no cookies are sent, and photos work as before.
"""

import asyncio
import base64
import json
import logging
import time
from typing import NamedTuple
from urllib.parse import urlsplit

import boto3
from botocore.exceptions import BotoCoreError, ClientError
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from fastapi import Request, Response

from app.config import settings

logger = logging.getLogger(__name__)

LASTS_SECONDS = 7 * 24 * 3600
LOOK_AGAIN_SECONDS = 600

COOKIES = ("CloudFront-Policy", "CloudFront-Signature", "CloudFront-Key-Pair-Id")


class Key(NamedTuple):
    id: str
    private: rsa.RSAPrivateKey


_key: Key | None = None
_looked_at: float | None = None


def _load() -> Key | None:
    try:
        ssm = boto3.client("ssm", region_name=settings.aws_region)
        saved = json.loads(ssm.get_parameter(Name=settings.media_key_parameter, WithDecryption=True)["Parameter"]["Value"])
        private = serialization.load_pem_private_key(saved["private_key"].encode(), password=None)
        assert isinstance(private, rsa.RSAPrivateKey)
        return Key(saved["key_id"], private)
    except (BotoCoreError, ClientError, ValueError, KeyError, AssertionError) as exc:
        logger.info("No key for signing photo cookies: %s", type(exc).__name__)
        return None


async def _get_key() -> Key | None:
    global _key, _looked_at
    if not settings.cognito_user_pool_id:  # not in production
        return None
    if _key is None and (_looked_at is None or time.monotonic() - _looked_at > LOOK_AGAIN_SECONDS):
        _looked_at = time.monotonic()
        _key = await asyncio.to_thread(_load)
    return _key


def _encode(value: bytes) -> str:
    """Base64, with CloudFront's own stand-ins for what a cookie can't hold."""
    return base64.b64encode(value).decode().translate(str.maketrans("+=/", "-_~"))


def cookies(key: Key, site: str, now: float) -> dict[str, str]:
    # Only /media/* asks for cookies, so it needn't be named here as well
    allowed = {"Resource": f"{site}/*", "Condition": {"DateLessThan": {"AWS:EpochTime": int(now) + LASTS_SECONDS}}}
    policy = json.dumps({"Statement": [allowed]}, separators=(",", ":")).encode()
    # SHA-1 is the only kind CloudFront accepts here
    signature = key.private.sign(policy, padding.PKCS1v15(), hashes.SHA1())
    return dict(zip(COOKIES, (_encode(policy), _encode(signature), key.id), strict=True))


async def allow_photos(request: Request, response: Response) -> None:
    """Send this browser what it needs to load photos for the next week."""
    if key := await _get_key():
        # The site answers with and without "www.", and the cookies are for one address
        site = settings.frontend_url
        www = f"www.{urlsplit(site).netloc}"
        if request.headers.get("host") == www:
            site = f"https://{www}"
        for name, value in cookies(key, site, time.time()).items():
            response.set_cookie(
                name, value, max_age=LASTS_SECONDS, path="/media", secure=True, httponly=True, samesite="lax"
            )


def stop_photos(response: Response) -> None:
    for name in COOKIES:
        response.delete_cookie(name, path="/media", secure=True, httponly=True, samesite="lax")
