"""Create and deliver the one-time links people use to choose a password.

One place for every route in: admin approval, admin resend, admin password
reset, and the public "email me a link" form.
"""

import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.domain.enums import SignupStatus
from app.domain.models import ErrorLog, OnboardToken, SignupRequest, User
from app.services.email_service import EmailResult, send_setup_email

SETUP_LINK_LIFETIME = timedelta(days=7)
# Public callers can't trigger more than one email per address in this window.
RESEND_COOLDOWN = timedelta(minutes=2)


@dataclass(frozen=True)
class SetupLink:
    url: str
    email: EmailResult | None  # None when no email was requested


async def find_signup_request(db: AsyncSession, email: str) -> SignupRequest | None:
    """Case-insensitive lookup; older rows may hold mixed-case addresses."""
    result = await db.execute(
        select(SignupRequest).where(func.lower(SignupRequest.email) == email.strip().lower())
    )
    return result.scalars().first()


async def find_user(db: AsyncSession, email: str) -> User | None:
    result = await db.execute(select(User).where(func.lower(User.email) == email.strip().lower()))
    return result.scalars().first()


async def recently_issued(db: AsyncSession, email: str) -> bool:
    newest = datetime.now(timezone.utc) + SETUP_LINK_LIFETIME - RESEND_COOLDOWN
    result = await db.execute(
        select(OnboardToken.id)
        .where(func.lower(OnboardToken.email) == email.strip().lower(), OnboardToken.expires_at > newest)
        .limit(1)
    )
    return result.scalar_one_or_none() is not None


async def issue_setup_link(
    db: AsyncSession,
    req: SignupRequest,
    *,
    email: str | None = None,
    is_reset: bool = False,
    send_email: bool = True,
) -> SetupLink:
    """Create a one-time link for an approved person and (optionally) email it.

    email: their Cognito username, when it is known to differ from the request's.
    """
    email = email or req.email
    token = secrets.token_urlsafe(48)
    db.add(
        OnboardToken(
            signup_request_id=req.id,
            email=email,
            token=token,
            expires_at=datetime.now(timezone.utc) + SETUP_LINK_LIFETIME,
        )
    )
    await db.flush()
    url = f"{settings.frontend_url}/onboard?token={token}"

    if not send_email:
        return SetupLink(url=url, email=None)

    result = await send_setup_email(email, req.first_name, url, is_reset=is_reset)
    if not result.sent and settings.cognito_user_pool_id:
        # Surface it in Admin > Errors as well as to whoever triggered it.
        db.add(
            ErrorLog(
                method="EMAIL",
                path="password-reset" if is_reset else "account-setup",
                status_code=502,
                error_type="EmailNotSent",
                error_message=f"To {email}: {result.error}",
            )
        )
        await db.flush()
    return SetupLink(url=url, email=result)


async def issue_reset_link(db: AsyncSession, user: User) -> SetupLink:
    """Setup link for someone who already has an account."""
    req = await find_signup_request(db, user.email)
    if not req:
        # Invited directly rather than through signup; tokens need a request row.
        first, _, last = (user.display_name or "there").partition(" ")
        req = SignupRequest(
            email=user.email,
            first_name=first,
            last_name=last,
            status=SignupStatus.APPROVED,
            reviewed_at=datetime.now(timezone.utc),
        )
        db.add(req)
        await db.flush()
    return await issue_setup_link(db, req, email=user.email, is_reset=True)
