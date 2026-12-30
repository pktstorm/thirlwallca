"""Real Cognito-style tokens, checked the way production checks them."""

import time

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from app.auth import cognito
from app.deps import get_db
from app.main import create_app
from httpx import ASGITransport, AsyncClient

POOL, CLIENT = "us-east-1_test", "test-client"
SUB = "token-test-sub"


def _new_key():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private = key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    ).decode()
    return private, key.public_key()


PRIVATE, PUBLIC = _new_key()
OTHER_PRIVATE, _ = _new_key()


def _token(key=PRIVATE, alg="RS256", kid="k1", **changes):
    claims = {
        "sub": SUB,
        "email": "token-test@example.com",
        "aud": CLIENT,
        "iss": f"https://cognito-idp.us-east-1.amazonaws.com/{POOL}",
        "exp": int(time.time()) + 600,
        **changes,
    }
    return jwt.encode({k: v for k, v in claims.items() if v is not None}, key, algorithm=alg, headers={"kid": kid})


@pytest.fixture
async def client(db, monkeypatch):
    public_jwk = {**jwt.algorithms.RSAAlgorithm.to_jwk(PUBLIC, as_dict=True), "kid": "k1", "alg": "RS256", "use": "sig"}
    monkeypatch.setattr(cognito.settings, "cognito_user_pool_id", POOL)
    monkeypatch.setattr(cognito.settings, "cognito_client_id", CLIENT)
    monkeypatch.setattr(cognito, "_jwks_cache", {"keys": [public_jwk]})
    app = create_app()

    async def _db():
        yield db

    app.dependency_overrides[get_db] = _db
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


async def _status(client, token):
    res = await client.get("/api/v1/persons", headers={"Authorization": f"Bearer {token}"})
    return res.status_code


@pytest.mark.anyio
async def test_a_genuine_token_is_accepted(client):
    assert await _status(client, _token()) == 200


@pytest.mark.anyio
@pytest.mark.parametrize(
    "token",
    [
        pytest.param("test", id="made up"),
        pytest.param(_token(key=OTHER_PRIVATE), id="signed by someone else"),
        pytest.param(_token(kid="unknown"), id="unknown key"),
        pytest.param(_token(key="guess", alg="HS256"), id="wrong algorithm"),
        pytest.param(_token(exp=int(time.time()) - 60), id="expired"),
        pytest.param(_token(exp=None), id="never expires"),
        pytest.param(_token(key="", alg="none"), id="not signed"),
        pytest.param(_token(aud="another-app"), id="another app"),
        pytest.param(_token(iss="https://example.com"), id="another issuer"),
    ],
)
async def test_anything_else_is_refused(client, token):
    assert await _status(client, token) == 401
