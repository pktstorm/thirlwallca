"""Cognito JWT validation utilities.

In production: validates JWT against Cognito JWKS, extracts user claims,
and looks up/creates the User in the database.

In dev mode (cognito_user_pool_id is empty): accepts any Bearer token
and returns a dev admin user, auto-creating it in the database if needed.
"""

import logging
import time
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.deps import get_db
from app.domain.enums import UserRole
from app.domain.models import AuditLog, User
from app.services.change_log import act_as

logger = logging.getLogger(__name__)

security = HTTPBearer(auto_error=False)

LAST_LOGIN_PRECISION = timedelta(minutes=15)

# ---------------------------------------------------------------------------
# JWKS cache
# ---------------------------------------------------------------------------

_jwks_cache: dict[str, Any] | None = None
_jwks_fetched_at = 0.0
# How often an unknown key may make us ask Cognito again
JWKS_REFRESH_SECONDS = 300


async def _get_jwks(newer_than: float = 0.0) -> dict[str, Any]:
    """Fetch and cache the JWKS from the Cognito user pool."""
    global _jwks_cache, _jwks_fetched_at
    if _jwks_cache is not None and _jwks_fetched_at >= newer_than:
        return _jwks_cache

    jwks_url = (
        f"https://cognito-idp.{settings.cognito_region}.amazonaws.com/"
        f"{settings.cognito_user_pool_id}/.well-known/jwks.json"
    )
    async with httpx.AsyncClient() as client:
        resp = await client.get(jwks_url, timeout=10.0)
        resp.raise_for_status()
        _jwks_cache = resp.json()
        _jwks_fetched_at = time.monotonic()
    return _jwks_cache


def _get_signing_key(token: str, jwks: dict[str, Any]) -> dict[str, Any]:
    """Find the signing key in the JWKS that matches the token's kid."""
    unverified_header = jwt.get_unverified_header(token)
    kid = unverified_header.get("kid")
    if kid is None:
        raise jwt.PyJWTError("Token header missing 'kid'")

    for key in jwks.get("keys", []):
        if key.get("kid") == kid:
            return key

    raise jwt.PyJWTError(f"Unable to find matching key for kid: {kid}")


async def _find_signing_key(token: str) -> dict[str, Any]:
    """The key this token was signed with, asking Cognito again if its keys changed."""
    try:
        return _get_signing_key(token, await _get_jwks())
    except jwt.PyJWTError:
        return _get_signing_key(token, await _get_jwks(newer_than=time.monotonic() - JWKS_REFRESH_SECONDS))


# ---------------------------------------------------------------------------
# Token decoding
# ---------------------------------------------------------------------------


def _decode_cognito_token(token: str, signing_key: dict[str, Any]) -> dict[str, Any]:
    """Decode and validate a Cognito JWT access token."""
    issuer = (
        f"https://cognito-idp.{settings.cognito_region}.amazonaws.com/"
        f"{settings.cognito_user_pool_id}"
    )
    claims: dict[str, Any] = jwt.decode(
        token,
        jwt.PyJWK(signing_key, algorithm="RS256").key,
        algorithms=["RS256"],
        audience=settings.cognito_client_id,
        issuer=issuer,
        leeway=30,  # the server's clock may be a little slow
        options={"require": ["exp", "aud", "iss", "sub"]},
    )
    return claims


# ---------------------------------------------------------------------------
# User lookup / creation helpers
# ---------------------------------------------------------------------------

DEV_COGNITO_SUB = "dev-user"
DEV_EMAIL = "dev@thirlwall.ca"
DEV_DISPLAY_NAME = "Dev User"


async def _get_or_create_dev_user(db: AsyncSession) -> User:
    """Return the dev user, creating it if it does not exist."""
    result = await db.execute(
        select(User).where(User.cognito_sub == DEV_COGNITO_SUB)
    )
    user = result.scalars().first()
    if user is not None:
        return user

    user = User(
        cognito_sub=DEV_COGNITO_SUB,
        email=DEV_EMAIL,
        display_name=DEV_DISPLAY_NAME,
        role=UserRole.ADMIN,
        is_active=True,
    )
    db.add(user)
    await db.flush()
    return user


async def _get_or_create_user(
    db: AsyncSession,
    cognito_sub: str,
    email: str,
    role_claim: str | None,
    name_claim: str | None = None,
) -> User:
    """Look up a user by cognito_sub, or create one if it doesn't exist."""
    result = await db.execute(
        select(User).where(User.cognito_sub == cognito_sub)
    )
    user = result.scalars().first()

    # Determine role from claim
    try:
        role = UserRole(role_claim) if role_claim else UserRole.VIEWER
    except ValueError:
        role = UserRole.VIEWER

    if user is not None:
        # Not on every request: it locks the row, so a page's parallel requests
        # would wait for each other
        now = datetime.now(timezone.utc)
        if user.last_login_at is None or now - user.last_login_at > LAST_LOGIN_PRECISION:
            user.last_login_at = now
        # Sync email from token claims
        if email and user.email != email:
            user.email = email
        # Note: role is NOT synced from Cognito — the admin console is the source of truth
        await db.flush()
        return user

    # Their token outlives them by up to an hour, and must not bring them back
    deleted = await db.execute(
        select(AuditLog.id)
        .where(
            AuditLog.entity_type == "user",
            AuditLog.action == "delete",
            AuditLog.details["cognito_sub"].astext == cognito_sub,
        )
        .limit(1)
    )
    if deleted.first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This account has been removed.")

    # Auto-create user on first login: `make invite-user` relies on this
    display_name = name_claim if name_claim else email.split("@")[0]
    user = User(
        cognito_sub=cognito_sub,
        email=email,
        display_name=display_name,
        role=role,
        is_active=True,
        last_login_at=datetime.now(timezone.utc),
    )
    try:
        async with db.begin_nested():
            db.add(user)
    except IntegrityError:
        # Another request from the same first sign-in got there first
        user = (await db.execute(select(User).where(User.cognito_sub == cognito_sub))).scalars().first()
        if user is None:
            # The address belongs to an earlier sign-in. Never join them up here:
            # choosing a password from an emailed link does that safely.
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Your sign-in has changed. On the sign-in page, choose “First time signing in, or forgot your password?”.",
            ) from None
    return user


# ---------------------------------------------------------------------------
# FastAPI dependency
# ---------------------------------------------------------------------------


def _is_dev_mode() -> bool:
    """Dev mode is active when no Cognito user pool is configured."""
    return not settings.cognito_user_pool_id


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> User:
    """FastAPI dependency that validates the JWT and returns the current User.

    In dev mode (no cognito_user_pool_id configured), any Bearer token is
    accepted and a dev admin user is returned.
    """
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = credentials.credentials

    # ---- Dev mode: skip real JWT validation ----
    if _is_dev_mode():
        logger.debug("Dev mode: bypassing JWT validation")
        user = await _get_or_create_dev_user(db)
        act_as(db, user)
        return user

    # ---- Production: validate against Cognito JWKS ----
    try:
        signing_key = await _find_signing_key(token)
        claims = _decode_cognito_token(token, signing_key)
    except (jwt.PyJWTError, httpx.HTTPError, KeyError) as exc:
        logger.warning("JWT validation failed: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    cognito_sub: str | None = claims.get("sub")
    email: str | None = claims.get("email")
    role_claim: str | None = claims.get("custom:role")
    name_claim: str | None = claims.get("name")

    if not cognito_sub or not email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token missing required claims (sub, email)",
        )

    user = await _get_or_create_user(db, cognito_sub, email, role_claim, name_claim)

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is deactivated",
        )

    act_as(db, user)
    return user
