"""The cookies CloudFront checks before it hands over a photo."""

import base64
import json

import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from app.services import media_access
from tests.test_access_control import user

pytestmark = pytest.mark.anyio

KEY = media_access.Key("K123", rsa.generate_private_key(public_exponent=65537, key_size=2048))


def decode(value: str) -> bytes:
    return base64.b64decode(value.translate(str.maketrans("-_~", "+=/")))


def test_cookies_are_signed_for_this_site_only():
    made = media_access.cookies(KEY, "https://thirlwall.ca", now=1000)
    policy = decode(made["CloudFront-Policy"])
    KEY.private.public_key().verify(decode(made["CloudFront-Signature"]), policy, padding.PKCS1v15(), hashes.SHA1())
    statement = json.loads(policy)["Statement"][0]
    assert statement["Resource"] == "https://thirlwall.ca/*"
    assert statement["Condition"]["DateLessThan"]["AWS:EpochTime"] == 1000 + media_access.LASTS_SECONDS
    assert made["CloudFront-Key-Pair-Id"] == "K123"


async def test_the_profile_brings_photo_access_and_signing_out_ends_it(client_for, add, monkeypatch):
    async def key():
        return KEY

    monkeypatch.setattr(media_access, "_get_key", key)
    async with client_for(await add(user())) as client:
        got = (await client.get("/auth/me", headers={"host": "www.thirlwall.ca"})).headers.get_list("set-cookie")
        assert len(got) == 3
        assert all("HttpOnly" in c and "Secure" in c and "Path=/media" in c for c in got)
        policy = next(c for c in got if c.startswith("CloudFront-Policy=")).split("=", 1)[1].split(";")[0]
        assert b"https://www.thirlwall.ca/*" in decode(policy)
        ended = (await client.delete("/auth/me/photo-access")).headers.get_list("set-cookie")
        assert len(ended) == 3 and all("Max-Age=0" in c for c in ended)


async def test_no_key_means_no_cookies(client_for, add):
    async with client_for(await add(user())) as client:
        response = await client.get("/auth/me")
        assert response.status_code == 200
        assert "set-cookie" not in response.headers
