"""Public signup and onboarding endpoints.

Handles access requests (unauthenticated) and magic-link onboarding
(set password + link to person).
"""

import logging
import secrets
from datetime import datetime, timedelta, timezone

import boto3
from botocore.exceptions import ClientError
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.deps import get_db
from app.domain.models import OnboardToken, SignupCode, SignupRequest, User
from app.domain.enums import SignupStatus, UserRole
from app.http.handlers.search import search_persons
from app.http.schemas.signup import (
    CheckSignupCodeBody,
    OnboardCompleteBody,
    OnboardPerson,
    OnboardValidateResponse,
    RequestAccessBody,
    RequestSetupLinkBody,
)
from app.http.schemas.auth import TokenResponse
from app.services.setup_link_service import (
    find_signup_request,
    find_user,
    issue_reset_link,
    issue_setup_link,
    recently_issued,
)

logger = logging.getLogger(__name__)

router = APIRouter()


@router.post("/check-signup-code")
async def check_signup_code(
    body: CheckSignupCodeBody,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Check if a string is a valid, active signup code. Does not consume it."""
    result = await db.execute(
        select(SignupCode).where(SignupCode.code == body.code)
    )
    code_obj = result.scalar_one_or_none()

    if not code_obj:
        return {"valid": False}
    if not code_obj.is_active:
        return {"valid": False}
    if code_obj.expires_at and code_obj.expires_at.replace(tzinfo=timezone.utc) < datetime.now(timezone.utc):
        return {"valid": False}
    if code_obj.max_uses and code_obj.use_count >= code_obj.max_uses:
        return {"valid": False}

    return {"valid": True}


@router.post("/request-access", status_code=201)
async def request_access(
    body: RequestAccessBody,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Submit a signup request. If a valid signup_code is provided, bypass approval."""
    # Phones capitalise the first letter; Cognito usernames may be case-sensitive.
    email = body.email.strip().lower()

    if await find_user(db, email):
        return {"detail": "An account with this email already exists. Please sign in."}

    # --- Signup code fast-path: bypass approval entirely ---
    if body.signup_code:
        result = await db.execute(
            select(SignupCode).where(SignupCode.code == body.signup_code)
        )
        code_obj = result.scalar_one_or_none()

        if not code_obj:
            raise HTTPException(status_code=400, detail="Invalid signup code.")
        if not code_obj.is_active:
            raise HTTPException(status_code=400, detail="This signup code is no longer active.")
        if code_obj.expires_at and code_obj.expires_at.replace(tzinfo=timezone.utc) < datetime.now(timezone.utc):
            raise HTTPException(status_code=400, detail="This signup code has expired.")
        if code_obj.max_uses and code_obj.use_count >= code_obj.max_uses:
            raise HTTPException(status_code=400, detail="This signup code has reached its maximum uses.")

        # Create Cognito user
        if settings.cognito_user_pool_id:
            client = boto3.client("cognito-idp", region_name=settings.cognito_region)
            try:
                temp_password = secrets.token_urlsafe(16) + "!A1"
                client.admin_create_user(
                    UserPoolId=settings.cognito_user_pool_id,
                    Username=email,
                    UserAttributes=[
                        {"Name": "email", "Value": email},
                        {"Name": "email_verified", "Value": "true"},
                        {"Name": "name", "Value": f"{body.first_name} {body.last_name}"},
                        {"Name": "custom:role", "Value": code_obj.role},
                    ],
                    TemporaryPassword=temp_password,
                    MessageAction="SUPPRESS",
                )
            except ClientError as exc:
                if exc.response["Error"]["Code"] != "UsernameExistsException":
                    logger.error("Failed to create Cognito user: %s", exc)
                    raise HTTPException(status_code=500, detail="Failed to create account.") from exc

        # Find or create signup request as already approved
        req = await find_signup_request(db, email)
        if req:
            req.status = SignupStatus.APPROVED
            req.first_name = body.first_name
            req.last_name = body.last_name
            req.reviewed_at = datetime.now(timezone.utc)
        else:
            req = SignupRequest(
                email=email,
                first_name=body.first_name,
                last_name=body.last_name,
                status=SignupStatus.APPROVED,
                reviewed_at=datetime.now(timezone.utc),
            )
            db.add(req)
        await db.flush()

        # Generate onboard token
        token = secrets.token_urlsafe(48)
        onboard = OnboardToken(
            signup_request_id=req.id,
            email=email,
            token=token,
            expires_at=datetime.now(timezone.utc) + timedelta(days=7),
        )
        db.add(onboard)

        # Increment use count
        code_obj.use_count += 1
        await db.flush()

        return {
            "detail": "Code accepted! Set up your password to complete registration.",
            "auto_approved": True,
            "onboard_token": token,
        }

    # --- Normal flow: submit for admin approval ---

    # Check for existing request
    existing = await find_signup_request(db, email)

    if existing:
        if existing.status == SignupStatus.PENDING:
            return {"detail": "Your request is already pending review."}
        if existing.status == SignupStatus.APPROVED:
            # Never hand the link back here: anyone can type someone else's
            # address into this form. It only goes to the inbox itself.
            if await recently_issued(db, email):
                return {
                    "detail": "You're approved! A setup link was created for you a moment ago. Check your inbox and "
                    "spam folder, and if nothing arrives, ask the family member who runs the site for the link."
                }
            link = await issue_setup_link(db, existing)
            if link.email and link.email.sent:
                return {"detail": "You're approved! We've emailed you a link to create your password."}
            return {
                "detail": "You're approved, but we couldn't email your setup link. "
                "Please ask the family member who runs the site to send it to you."
            }
        if existing.status == SignupStatus.REJECTED:
            existing.status = SignupStatus.PENDING
            existing.first_name = body.first_name
            existing.last_name = body.last_name
            existing.reviewed_by = None
            existing.reviewed_at = None
            existing.reject_reason = None
            await db.flush()
            return {"detail": "Your request has been resubmitted for review."}

    req = SignupRequest(
        email=email,
        first_name=body.first_name,
        last_name=body.last_name,
    )
    db.add(req)
    await db.flush()

    return {"detail": "Your request has been submitted. You'll receive an email when approved."}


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
    return await search_persons(q=q, place=None, occupation=None, skip=0, limit=10, db=db)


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

    # Set the password in Cognito
    if not settings.cognito_user_pool_id:
        logger.info("Dev mode: would set password for %s", email)
        cognito_sub = f"dev-sub-{secrets.token_hex(8)}"
        cognito_role = None
    else:
        client = boto3.client("cognito-idp", region_name=settings.cognito_region)
        try:
            # Set the user's password (permanent)
            client.admin_set_user_password(
                UserPoolId=settings.cognito_user_pool_id,
                Username=email,
                Password=body.password,
                Permanent=True,
            )

            # Get the cognito sub
            user_resp = client.admin_get_user(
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

    # Determine the role: use Cognito custom:role (set by signup code) or default to VIEWER
    assigned_role = UserRole.VIEWER
    if settings.cognito_user_pool_id and cognito_role:
        try:
            assigned_role = UserRole(cognito_role)
        except ValueError:
            pass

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
        if body.linked_person_id:
            user.linked_person_id = body.linked_person_id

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
        auth_response = client.initiate_auth(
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
