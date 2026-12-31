"""Public signup and onboarding endpoints.

Handles access requests (unauthenticated) and magic-link onboarding
(set password + link to person).
"""

import asyncio
import logging
import secrets
from datetime import datetime, timezone

import boto3
from botocore.exceptions import ClientError
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.deps import get_db
from app.domain.models import OnboardToken, Person, SignupCode, SignupRequest, User
from app.domain.enums import SignupStatus, UserRole
from app.http.handlers.search import named
from app.http.schemas.signup import (
    OnboardCompleteBody,
    OnboardPerson,
    OnboardValidateResponse,
    RequestAccessBody,
    RequestSetupLinkBody,
)
from app.http.schemas.auth import TokenResponse
from app.services.audit_service import log_audit
from app.services.attempts import signup_code_attempts
from app.services.setup_link_service import (
    find_signup_request,
    find_user,
    issue_reset_link,
    issue_setup_link,
    recently_issued,
)

logger = logging.getLogger(__name__)

router = APIRouter()


@router.post("/request-access", status_code=201)
async def request_access(
    body: RequestAccessBody,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Submit a signup request. If a valid signup_code is provided, bypass approval."""
    # Phones capitalise the first letter; Cognito usernames may be case-sensitive.
    email = body.email.strip().lower()

    user = await find_user(db, email)
    req = await find_signup_request(db, email)

    # Before looking anyone up, so a wrong code gets the same answer for every address
    if body.signup_code:
        await _check_code(body.signup_code, db)

    # A code skips the approval, but only for a new address: anyone can type
    # someone else's, and their link must only ever go to their inbox.
    if body.signup_code and not user and not (req and req.status == SignupStatus.APPROVED):
        return await _join_with_code(body, email, req, db)

    # The same answer in every case, so this can't be used to find out who has
    # an account. The real answer goes to the address itself.
    if user or (req and req.status == SignupStatus.APPROVED):
        if not await recently_issued(db, email):
            if user:
                if user.is_active:
                    await issue_reset_link(db, user)
            else:
                await issue_setup_link(db, req)
    elif req and req.status == SignupStatus.REJECTED:
        req.status = SignupStatus.PENDING
        req.first_name, req.last_name = body.first_name, body.last_name
        req.reviewed_by = req.reviewed_at = req.reject_reason = None
    elif not req:
        db.add(SignupRequest(email=email, first_name=body.first_name, last_name=body.last_name))
    return {"detail": ANSWER}


ANSWER = (
    "If you're new here, someone in the family will look at your request and you'll get an email. "
    "If you've already been approved, a link to choose your password is on its way: check your inbox and spam folder."
)


def _usable(code: str):
    now = datetime.now(timezone.utc)
    return (
        func.upper(SignupCode.code) == code.strip().upper(),
        SignupCode.is_active.is_(True),
        or_(SignupCode.expires_at.is_(None), SignupCode.expires_at > now),
        or_(SignupCode.max_uses.is_(None), SignupCode.use_count < SignupCode.max_uses),
    )


def _wrong_code() -> HTTPException:
    return HTTPException(
        status_code=400,
        detail="That code doesn't work. Check it, or leave it empty and someone will approve you.",
    )


async def _check_code(code: str, db: AsyncSession) -> None:
    signup_code_attempts.check()
    if not (await db.execute(select(SignupCode.id).where(*_usable(code)))).first():
        signup_code_attempts.failed()
        raise _wrong_code()


async def _join_with_code(body: RequestAccessBody, email: str, req: SignupRequest | None, db: AsyncSession) -> dict:
    """Approve someone straight away because they have a signup code."""
    now = datetime.now(timezone.utc)
    # Checked and counted in one step, so two people can't share the last use
    used = await db.execute(
        update(SignupCode)
        .where(*_usable(body.signup_code))
        .values(use_count=SignupCode.use_count + 1)
        .returning(SignupCode.role)
        .execution_options(synchronize_session=False)
    )
    role = used.scalars().first()
    if role is None:
        raise _wrong_code()  # someone else has just taken the last use

    if settings.cognito_user_pool_id:
        client = boto3.client("cognito-idp", region_name=settings.cognito_region)
        try:
            await asyncio.to_thread(
                client.admin_create_user,
                UserPoolId=settings.cognito_user_pool_id,
                Username=email,
                UserAttributes=[
                    {"Name": "email", "Value": email},
                    {"Name": "email_verified", "Value": "true"},
                    {"Name": "name", "Value": f"{body.first_name} {body.last_name}"},
                    {"Name": "custom:role", "Value": role if role in ("viewer", "editor") else "viewer"},
                ],
                TemporaryPassword=secrets.token_urlsafe(16) + "!A1",
                MessageAction="SUPPRESS",
            )
        except ClientError as exc:
            logger.error("Failed to create Cognito user: %s", exc)
            if exc.response["Error"]["Code"] == "UsernameExistsException":
                # Never hand out a link to a sign-in that already exists
                raise HTTPException(
                    status_code=409,
                    detail="That address can't use a code. Leave the code empty and someone will approve you.",
                ) from exc
            raise HTTPException(status_code=500, detail="Failed to create account.") from exc

    if not req:
        req = SignupRequest(email=email, first_name=body.first_name, last_name=body.last_name)
        db.add(req)
    req.first_name, req.last_name = body.first_name, body.last_name
    req.status, req.reviewed_at = SignupStatus.APPROVED, now
    await db.flush()

    link = await issue_setup_link(db, req, send_email=False)
    return {
        "detail": "Code accepted! Set up your password to complete registration.",
        "auto_approved": True,
        "onboard_token": link.url.rsplit("token=", 1)[1],
    }


@router.post("/setup-link")
async def request_setup_link(
    body: RequestSetupLinkBody,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Email a link to create or reset a password.

    The answer is always the same, so this can't be used to find out who has
    an account.
    """
    if not await recently_issued(db, body.email):
        user = await find_user(db, body.email)
        req = await find_signup_request(db, body.email)
        if user:
            if user.is_active:
                await issue_reset_link(db, user)
        elif req and req.status == SignupStatus.APPROVED:
            await issue_setup_link(db, req)

    return {
        "detail": "If that address has been approved, a link to create your password is on its way."
    }


async def _open_onboard_token(token: str, db: AsyncSession) -> OnboardToken:
    """Return the setup link's token, or raise 410 if it can't be used."""
    result = await db.execute(select(OnboardToken).where(OnboardToken.token == token))
    onboard = result.scalar_one_or_none()

    if not onboard:
        # 410, not 404: CloudFront replaces every 404 with the app's index.html
        # and a 200, which made bad links look valid.
        raise HTTPException(status_code=410, detail="This link isn't valid.")
    if onboard.used_at is not None:
        raise HTTPException(status_code=410, detail="This link has already been used.")
    if onboard.expires_at.replace(tzinfo=timezone.utc) < datetime.now(timezone.utc):
        raise HTTPException(status_code=410, detail="This link has expired.")
    return onboard


@router.get("/onboard/validate", response_model=OnboardValidateResponse)
async def validate_onboard_token(
    token: str = Query(...),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Validate an onboard token and return the signup request details."""
    onboard = await _open_onboard_token(token, db)

    # Get signup request
    result = await db.execute(
        select(SignupRequest).where(SignupRequest.id == onboard.signup_request_id)
    )
    req = result.scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=404, detail="Signup request not found.")

    return OnboardValidateResponse(
        email=req.email,
        first_name=req.first_name,
        last_name=req.last_name,
        valid=True,
    )


@router.get("/onboard/people", response_model=list[OnboardPerson])
async def search_onboard_people(
    token: str = Query(...),
    q: str = Query(..., min_length=2, max_length=100),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Find yourself in the tree while creating a password.

    There is no account to sign in with yet, so the setup link stands in for
    one, and only enough to recognise a person is returned.
    """
    await _open_onboard_token(token, db)
    people = await db.scalars(
        select(Person).where(named(q.strip())).order_by(Person.last_name, Person.first_name, Person.id).limit(20)
    )
    claimed = set((await db.execute(select(User.linked_person_id).where(User.linked_person_id.is_not(None)))).scalars())
    return [p for p in people if p.id not in claimed][:10]


@router.post("/onboard/complete", response_model=TokenResponse)
async def complete_onboard(
    body: OnboardCompleteBody,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Complete onboarding: set password in Cognito and optionally link to a person."""
    onboard = await _open_onboard_token(body.token, db)
    now = datetime.now(timezone.utc)

    email = onboard.email

    # Get signup request for display name
    result = await db.execute(
        select(SignupRequest).where(SignupRequest.id == onboard.signup_request_id)
    )
    req = result.scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=404, detail="Signup request not found.")

    # Before the password is set, because that can't be taken back
    if body.linked_person_id:
        if not await db.get(Person, body.linked_person_id):
            raise HTTPException(status_code=409, detail="That person is no longer in the tree. Please choose again.")
        taken = await db.execute(
            select(User.id).where(User.linked_person_id == body.linked_person_id, func.lower(User.email) != email.lower())
        )
        if taken.first():
            raise HTTPException(
                status_code=409,
                detail="Someone else is already linked to that person. Choose again, or skip this step.",
            )

    # Set the password in Cognito
    if not settings.cognito_user_pool_id:
        logger.info("Dev mode: would set password for %s", email)
        cognito_sub = f"dev-sub-{secrets.token_hex(8)}"
        cognito_role = None
    else:
        client = boto3.client("cognito-idp", region_name=settings.cognito_region)
        try:
            # Set the user's password (permanent)
            await asyncio.to_thread(
                client.admin_set_user_password,
                UserPoolId=settings.cognito_user_pool_id,
                Username=email,
                Password=body.password,
                Permanent=True,
            )

            # Get the cognito sub
            user_resp = await asyncio.to_thread(
                client.admin_get_user,
                UserPoolId=settings.cognito_user_pool_id,
                Username=email,
            )
            cognito_sub = None
            cognito_role = None
            for attr in user_resp.get("UserAttributes", []):
                if attr["Name"] == "sub":
                    cognito_sub = attr["Value"]
                elif attr["Name"] == "custom:role":
                    cognito_role = attr["Value"]
            if not cognito_sub:
                raise HTTPException(status_code=500, detail="Could not retrieve user identity.")

        except ClientError as exc:
            if exc.response["Error"]["Code"] == "InvalidPasswordException":
                raise HTTPException(
                    status_code=400,
                    detail="That password doesn't meet the requirements. Please try another.",
                ) from exc
            logger.error("Cognito error during onboard: %s", exc)
            raise HTTPException(status_code=500, detail="Failed to set password.") from exc

    # Create or update the User record in our database
    user = await find_user(db, email)

    # A signup code can make an editor. Old ones could make an admin; not any more.
    assigned_role = UserRole.EDITOR if cognito_role == UserRole.EDITOR.value else UserRole.VIEWER

    if not user:
        user = User(
            email=email,
            cognito_sub=cognito_sub,
            display_name=f"{req.first_name} {req.last_name}",
            role=assigned_role,
            linked_person_id=body.linked_person_id,
        )
        db.add(user)
    else:
        user.cognito_sub = cognito_sub
        # Being linked lets you edit that person, so a password link mustn't change it
        if body.linked_person_id and user.linked_person_id is None:
            user.linked_person_id = body.linked_person_id
            await log_audit(db, user=user, action="link", entity_type="user", entity_id=user.id,
                            entity_label=user.display_name, details={"person_id": str(body.linked_person_id)})

    # Retire this link and any others still outstanding for the same person
    await db.execute(
        update(OnboardToken)
        .where(OnboardToken.signup_request_id == req.id, OnboardToken.used_at.is_(None))
        .values(used_at=now)
    )
    # The password is already set in Cognito, so keep our side even if the
    # automatic sign-in below fails.
    await db.commit()

    # Log the user in by initiating auth
    if not settings.cognito_user_pool_id:
        return TokenResponse(
            access_token="dev-access-token",
            refresh_token="dev-refresh-token",
            id_token="dev-id-token",
            token_type="bearer",
            expires_in=3600,
        )

    try:
        client = boto3.client("cognito-idp", region_name=settings.cognito_region)
        auth_response = await asyncio.to_thread(
            client.initiate_auth,
            ClientId=settings.cognito_client_id,
            AuthFlow="USER_PASSWORD_AUTH",
            AuthParameters={
                "USERNAME": email,
                "PASSWORD": body.password,
            },
        )
        auth_result = auth_response.get("AuthenticationResult", {})
        return TokenResponse(
            access_token=auth_result["AccessToken"],
            refresh_token=auth_result.get("RefreshToken", ""),
            id_token=auth_result.get("IdToken", ""),
            token_type="bearer",
            expires_in=auth_result.get("ExpiresIn", 3600),
        )
    except ClientError as exc:
        logger.error("Cognito login after onboard failed: %s", exc)
        raise HTTPException(
            status_code=500,
            detail="Account created but auto-login failed. Please sign in manually.",
        ) from exc
