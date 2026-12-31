"""Admin endpoints for managing signup requests, users, and audit logs."""

import asyncio
import logging
import secrets
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Literal

import boto3
from botocore.exceptions import ClientError
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.cognito import get_current_user
from app.config import settings
from app.deps import get_db
from app.domain.enums import SignupStatus, UserRole
from app.domain.models import AuditLog, Base, ErrorLog, OnboardToken, SignupCode, SignupRequest, User
from app.http.schemas.signup import ApprovalResponse, RejectBody, SetupLinkResponse, SignupRequestResponse
from app.services.audit_service import log_audit
from app.services.setup_link_service import SetupLink, find_user, issue_reset_link, issue_setup_link

logger = logging.getLogger(__name__)

router = APIRouter()


def _require_admin(user: User) -> None:
    if user.role != UserRole.ADMIN:
        raise HTTPException(status_code=403, detail="Admin access required.")


def _setup_link_response(link: SetupLink) -> SetupLinkResponse:
    return SetupLinkResponse(
        setup_url=link.url,
        email_sent=bool(link.email and link.email.sent),
        email_error=link.email.error if link.email else None,
    )


@router.get("/signup-requests", response_model=list[SignupRequestResponse])
async def list_signup_requests(
    status_filter: SignupStatus | None = Query(None, alias="status"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """List signup requests. Optionally filter by status."""
    _require_admin(current_user)

    stmt = select(SignupRequest).order_by(SignupRequest.created_at.desc())
    if status_filter:
        stmt = stmt.where(SignupRequest.status == status_filter)

    requests = (await db.execute(stmt)).scalars().all()
    account_emails = set((await db.execute(select(func.lower(User.email)))).scalars().all())
    return [
        SignupRequestResponse.model_validate(r).model_copy(
            update={"has_account": r.email.lower() in account_emails}
        )
        for r in requests
    ]


@router.post("/signup-requests/{request_id}/approve", response_model=ApprovalResponse)
async def approve_signup_request(
    request_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Approve a signup request: create Cognito user, generate onboard token, send email."""
    _require_admin(current_user)

    result = await db.execute(
        select(SignupRequest).where(SignupRequest.id == request_id)
    )
    req = result.scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=404, detail="Signup request not found.")

    if req.status != SignupStatus.PENDING:
        raise HTTPException(status_code=400, detail=f"Request is already {req.status.value}.")

    # Create user in Cognito (with suppressed invite email — we send our own)
    if settings.cognito_user_pool_id:
        client = boto3.client("cognito-idp", region_name=settings.cognito_region)
        try:
            # Create user with a temporary random password (they'll set their own via onboard)
            temp_password = secrets.token_urlsafe(16) + "!A1"
            await asyncio.to_thread(
                client.admin_create_user,
                UserPoolId=settings.cognito_user_pool_id,
                Username=req.email,
                UserAttributes=[
                    {"Name": "email", "Value": req.email},
                    {"Name": "email_verified", "Value": "true"},
                    {"Name": "name", "Value": f"{req.first_name} {req.last_name}"},
                    {"Name": "custom:role", "Value": "viewer"},
                ],
                TemporaryPassword=temp_password,
                MessageAction="SUPPRESS",  # Don't send Cognito's default invite email
            )
            logger.info("Created Cognito user for %s", req.email)
        except ClientError as exc:
            error_code = exc.response["Error"]["Code"]
            if error_code == "UsernameExistsException":
                logger.info("Cognito user already exists for %s, proceeding", req.email)
            else:
                logger.error("Failed to create Cognito user: %s", exc)
                raise HTTPException(status_code=500, detail="Failed to create user account.") from exc
    else:
        logger.info("Dev mode: would create Cognito user for %s", req.email)

    req.status = SignupStatus.APPROVED
    req.reviewed_by = current_user.id
    req.reviewed_at = datetime.now(timezone.utc)
    await db.flush()

    link = await issue_setup_link(db, req)
    await log_audit(db, user=current_user, action="approve", entity_type="signup_request",
                    entity_id=req.id, entity_label=f"{req.first_name} {req.last_name}",
                    details={"email_sent": bool(link.email and link.email.sent)})

    await db.refresh(req)
    return ApprovalResponse(
        **SignupRequestResponse.model_validate(req).model_dump(),
        **_setup_link_response(link).model_dump(),
    )


@router.post("/signup-requests/{request_id}/setup-link", response_model=SetupLinkResponse)
async def create_setup_link(
    request_id: uuid.UUID,
    send_email: bool = Query(True, description="Email the link; false just returns it to share by hand"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Issue a fresh setup link for someone approved who has not chosen a password yet."""
    _require_admin(current_user)

    result = await db.execute(select(SignupRequest).where(SignupRequest.id == request_id))
    req = result.scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=404, detail="Signup request not found.")
    if req.status != SignupStatus.APPROVED:
        raise HTTPException(status_code=400, detail="Approve this request first.")
    if await find_user(db, req.email):
        raise HTTPException(status_code=400, detail="This person already has an account. Use Reset PW instead.")

    link = await issue_setup_link(db, req, send_email=send_email)
    await log_audit(db, user=current_user, action="update", entity_type="signup_request",
                    entity_id=req.id, entity_label=f"{req.first_name} {req.last_name}",
                    details={"action": "setup_link", "emailed": send_email})
    return _setup_link_response(link)


@router.post("/signup-requests/{request_id}/reject", response_model=SignupRequestResponse)
async def reject_signup_request(
    request_id: uuid.UUID,
    body: RejectBody,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Reject a signup request."""
    _require_admin(current_user)

    result = await db.execute(
        select(SignupRequest).where(SignupRequest.id == request_id)
    )
    req = result.scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=404, detail="Signup request not found.")

    if req.status != SignupStatus.PENDING:
        raise HTTPException(status_code=400, detail=f"Request is already {req.status.value}.")

    now = datetime.now(timezone.utc)
    req.status = SignupStatus.REJECTED
    req.reviewed_by = current_user.id
    req.reviewed_at = now
    req.reject_reason = body.reason
    await log_audit(db, user=current_user, action="reject", entity_type="signup_request",
                    entity_id=req.id, entity_label=f"{req.first_name} {req.last_name}")
    await db.flush()

    await db.refresh(req)
    return req


# ---------------------------------------------------------------------------
# Audit Logs
# ---------------------------------------------------------------------------


class AuditLogResponse(BaseModel):
    id: str
    user_id: str | None
    user_name: str | None
    action: str
    entity_type: str
    entity_id: str | None
    entity_label: str | None
    details: dict | None
    created_at: datetime


class AuditStatsResponse(BaseModel):
    total_entries: int
    actions: dict[str, int]
    entity_types: dict[str, int]
    top_users: list[dict]


def _start_of(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, tzinfo=timezone.utc)


@router.get("/audit-logs", response_model=list[AuditLogResponse])
async def list_audit_logs(
    user_id: uuid.UUID | None = Query(None),
    action: str | None = Query(None),
    entity_type: str | None = Query(None),
    date_from: date | None = Query(None),
    date_to: date | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=1000),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """List audit log entries with optional filters."""
    _require_admin(current_user)

    stmt = select(AuditLog).order_by(AuditLog.created_at.desc())

    if user_id:
        stmt = stmt.where(AuditLog.user_id == user_id)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if entity_type:
        stmt = stmt.where(AuditLog.entity_type == entity_type)
    if date_from:
        stmt = stmt.where(AuditLog.created_at >= _start_of(date_from))
    if date_to:
        stmt = stmt.where(AuditLog.created_at < _start_of(date_to) + timedelta(days=1))

    stmt = stmt.offset(skip).limit(limit)
    result = await db.execute(stmt)
    logs = result.scalars().all()

    return [
        AuditLogResponse(
            id=str(log.id),
            user_id=str(log.user_id) if log.user_id else None,
            user_name=log.user_name,
            action=log.action,
            entity_type=log.entity_type,
            entity_id=log.entity_id,
            entity_label=log.entity_label,
            details=log.details,
            created_at=log.created_at,
        )
        for log in logs
    ]


@router.get("/audit-stats", response_model=AuditStatsResponse)
async def get_audit_stats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Get aggregate stats for the audit log."""
    _require_admin(current_user)

    total = await db.execute(select(func.count(AuditLog.id)))
    total_count = total.scalar() or 0

    actions_result = await db.execute(
        select(AuditLog.action, func.count(AuditLog.id)).group_by(AuditLog.action)
    )
    actions = {row[0]: row[1] for row in actions_result.all()}

    entities_result = await db.execute(
        select(AuditLog.entity_type, func.count(AuditLog.id)).group_by(AuditLog.entity_type)
    )
    entity_types = {row[0]: row[1] for row in entities_result.all()}

    users_result = await db.execute(
        select(AuditLog.user_name, func.count(AuditLog.id))
        .where(AuditLog.user_name.isnot(None))
        .group_by(AuditLog.user_name)
        .order_by(func.count(AuditLog.id).desc())
        .limit(10)
    )
    top_users = [{"name": row[0], "count": row[1]} for row in users_result.all()]

    return AuditStatsResponse(
        total_entries=total_count, actions=actions,
        entity_types=entity_types, top_users=top_users,
    )


# ---------------------------------------------------------------------------
# User Management
# ---------------------------------------------------------------------------


class AdminUserResponse(BaseModel):
    id: str
    email: str
    display_name: str
    role: str
    is_active: bool
    last_login_at: datetime | None
    linked_person_id: str | None
    created_at: datetime


@router.get("/users", response_model=list[AdminUserResponse])
async def list_users(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """List all users."""
    _require_admin(current_user)
    result = await db.execute(select(User).order_by(User.display_name))
    users = result.scalars().all()
    return [
        AdminUserResponse(
            id=str(u.id), email=u.email, display_name=u.display_name,
            role=u.role.value if hasattr(u.role, "value") else str(u.role),
            is_active=u.is_active, last_login_at=u.last_login_at,
            linked_person_id=str(u.linked_person_id) if u.linked_person_id else None,
            created_at=u.created_at,
        )
        for u in users
    ]


@router.put("/users/{user_id}/role")
async def update_user_role(
    user_id: uuid.UUID,
    role: str = Query(..., description="admin, editor, or viewer"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Change a user's role."""
    _require_admin(current_user)
    if role not in ("admin", "editor", "viewer"):
        raise HTTPException(status_code=400, detail="Invalid role.")
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="You can't change your own role. Ask another admin.")
    old_role = user.role.value if hasattr(user.role, "value") else str(user.role)
    user.role = UserRole(role)
    await db.flush()
    await log_audit(db, user=current_user, action="update", entity_type="user",
                    entity_id=user_id, entity_label=user.display_name,
                    details={"field": "role", "from": old_role, "to": role})
    return {"detail": f"Role updated to {role}.", "role": role}


@router.put("/users/{user_id}/deactivate")
async def toggle_user_active(
    user_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Toggle a user's active status."""
    _require_admin(current_user)
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="You can't deactivate your own account.")
    user.is_active = not user.is_active
    await db.flush()
    await log_audit(db, user=current_user, action="update", entity_type="user",
                    entity_id=user_id, entity_label=user.display_name,
                    details={"field": "is_active", "value": user.is_active})
    return {"detail": f"User {'activated' if user.is_active else 'deactivated'}.", "is_active": user.is_active}


# ---------------------------------------------------------------------------
# Signup Codes
# ---------------------------------------------------------------------------


class SignupCodeResponse(BaseModel):
    id: str
    code: str
    label: str | None
    role: str
    max_uses: int | None
    use_count: int
    is_active: bool
    expires_at: datetime | None
    created_at: datetime


def _new_code() -> str:
    """Easy to read out, too long to guess. No 0/O or 1/I/L."""
    letters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
    return "-".join("".join(secrets.choice(letters) for _ in range(4)) for _ in range(3))


class CreateSignupCodeBody(BaseModel):
    label: str | None = Field(None, max_length=128)
    # Anyone who hears a code can use it, so it can never make an admin
    role: Literal["viewer", "editor"] = "viewer"
    max_uses: int | None = Field(None, ge=1)
    expires_at: AwareDatetime | None = None


@router.get("/signup-codes", response_model=list[SignupCodeResponse])
async def list_signup_codes(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """List all signup codes."""
    _require_admin(current_user)
    result = await db.execute(select(SignupCode).order_by(SignupCode.created_at.desc()))
    codes = result.scalars().all()
    return [
        SignupCodeResponse(
            id=str(c.id), code=c.code, label=c.label,
            role=c.role, max_uses=c.max_uses, use_count=c.use_count,
            is_active=c.is_active, expires_at=c.expires_at, created_at=c.created_at,
        )
        for c in codes
    ]


@router.post("/signup-codes", response_model=SignupCodeResponse, status_code=201)
async def create_signup_code(
    body: CreateSignupCodeBody,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Create a new signup code."""
    _require_admin(current_user)
    code = SignupCode(
        code=_new_code(), label=body.label, role=body.role,
        max_uses=body.max_uses, expires_at=body.expires_at,
        created_by=current_user.id,
    )
    db.add(code)
    await db.flush()
    await db.refresh(code)
    await log_audit(db, user=current_user, action="create", entity_type="signup_code",
                    entity_id=code.id, entity_label=code.label)

    return SignupCodeResponse(
        id=str(code.id), code=code.code, label=code.label,
        role=code.role, max_uses=code.max_uses, use_count=code.use_count,
        is_active=code.is_active, expires_at=code.expires_at, created_at=code.created_at,
    )


@router.put("/signup-codes/{code_id}/toggle")
async def toggle_signup_code(
    code_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Toggle a signup code active/inactive."""
    _require_admin(current_user)
    result = await db.execute(select(SignupCode).where(SignupCode.id == code_id))
    code = result.scalar_one_or_none()
    if not code:
        raise HTTPException(status_code=404, detail="Code not found.")
    code.is_active = not code.is_active
    await log_audit(db, user=current_user, action="update", entity_type="signup_code",
                    entity_id=code.id, entity_label=code.label, details={"is_active": code.is_active})
    await db.flush()
    return {"is_active": code.is_active}


@router.delete("/signup-codes/{code_id}", status_code=204)
async def delete_signup_code(
    code_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Delete a signup code."""
    _require_admin(current_user)
    result = await db.execute(select(SignupCode).where(SignupCode.id == code_id))
    code = result.scalar_one_or_none()
    if not code:
        raise HTTPException(status_code=404, detail="Code not found.")
    await db.delete(code)
    await log_audit(db, user=current_user, action="delete", entity_type="signup_code",
                    entity_id=code_id, entity_label=code.label)


@router.delete("/users/{user_id}/linked-person", status_code=204)
async def unlink_user(
    user_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Undo someone's "This is me", so they can choose again."""
    _require_admin(current_user)
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    await log_audit(db, user=current_user, action="unlink", entity_type="user", entity_id=user.id,
                    entity_label=user.display_name, details={"person_id": str(user.linked_person_id)})
    user.linked_person_id = None


# ---------------------------------------------------------------------------
# Delete User + Reset Password
# ---------------------------------------------------------------------------


@router.delete("/users/{user_id}", status_code=204)
async def delete_user(
    user_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Permanently delete a user: remove from Cognito and database."""
    _require_admin(current_user)

    if current_user.id == user_id:
        raise HTTPException(status_code=400, detail="You cannot delete your own account.")

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    user_label, user_email = user.display_name, user.email
    # Read by auth/cognito.py, so a token they still hold can't make them a new account
    details = {"cognito_sub": user.cognito_sub}

    # Database first: if it refuses, their sign-in is still intact
    await _detach_user(db, user)
    await db.execute(delete(OnboardToken).where(func.lower(OnboardToken.email) == user_email.lower()))
    await db.execute(delete(SignupRequest).where(func.lower(SignupRequest.email) == user_email.lower()))
    await db.delete(user)
    await db.flush()
    await log_audit(db, user=current_user, action="delete", entity_type="user",
                    entity_id=user_id, entity_label=user_label, details=details)
    await db.flush()

    if settings.cognito_user_pool_id:
        client = boto3.client("cognito-idp", region_name=settings.cognito_region)
        try:
            await asyncio.to_thread(
                client.admin_delete_user, UserPoolId=settings.cognito_user_pool_id, Username=user_email
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] != "UserNotFoundException":
                logger.error("Failed to delete Cognito user: %s", exc)
                raise HTTPException(status_code=502, detail="Failed to delete user from auth provider.") from exc


async def _detach_user(db: AsyncSession, user: User) -> None:
    """Clear optional references to a user, or refuse if they have written anything."""
    for table in Base.metadata.tables.values():
        for column in table.columns:
            if not any(key.column.table is User.__table__ for key in column.foreign_keys):
                continue
            if column.nullable:
                await db.execute(update(table).where(column == user.id).values({column.name: None}))
            elif not any(key.ondelete == "CASCADE" for key in column.foreign_keys):
                if (await db.execute(select(column).where(column == user.id).limit(1))).first():
                    raise HTTPException(
                        status_code=409,
                        detail=f"{user.display_name} has added photos, stories or comments, which would be lost. "
                        "Deactivate them instead: they won't be able to sign in.",
                    )


@router.post("/users/{user_id}/reset-password", response_model=SetupLinkResponse)
async def reset_user_password(
    user_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Reset a user's password: generate a new onboard token and send them an email."""
    _require_admin(current_user)

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    link = await issue_reset_link(db, user)

    await log_audit(db, user=current_user, action="update", entity_type="user",
                    entity_id=user_id, entity_label=user.display_name,
                    details={"action": "password_reset"})

    return _setup_link_response(link)


# ---------------------------------------------------------------------------
# Error Logs
# ---------------------------------------------------------------------------


class ErrorLogResponse(BaseModel):
    id: str
    method: str
    path: str
    status_code: int
    error_type: str
    error_message: str
    traceback: str | None
    user_agent: str | None
    ip_address: str | None
    request_body: str | None
    resolved: bool
    created_at: datetime


@router.get("/error-logs", response_model=list[ErrorLogResponse])
async def list_error_logs(
    resolved: bool | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=1000),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """List error logs, optionally filtered by resolved status."""
    _require_admin(current_user)
    stmt = select(ErrorLog).order_by(ErrorLog.created_at.desc())
    if resolved is not None:
        stmt = stmt.where(ErrorLog.resolved == resolved)
    stmt = stmt.offset(skip).limit(limit)
    result = await db.execute(stmt)
    return [
        ErrorLogResponse(
            id=str(e.id), method=e.method, path=e.path,
            status_code=e.status_code, error_type=e.error_type,
            error_message=e.error_message, traceback=e.traceback,
            user_agent=e.user_agent, ip_address=e.ip_address,
            request_body=e.request_body, resolved=e.resolved,
            created_at=e.created_at,
        )
        for e in result.scalars().all()
    ]


@router.get("/error-stats")
async def get_error_stats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Get error log summary stats."""
    _require_admin(current_user)
    total = await db.execute(select(func.count(ErrorLog.id)))
    unresolved = await db.execute(
        select(func.count(ErrorLog.id)).where(ErrorLog.resolved.is_(False))
    )
    recent_24h = await db.execute(
        select(func.count(ErrorLog.id)).where(
            ErrorLog.created_at >= datetime.now(timezone.utc) - timedelta(hours=24)
        )
    )
    return {
        "total": total.scalar() or 0,
        "unresolved": unresolved.scalar() or 0,
        "last_24h": recent_24h.scalar() or 0,
    }


@router.put("/error-logs/{error_id}/resolve")
async def toggle_error_resolved(
    error_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Toggle an error log's resolved status."""
    _require_admin(current_user)
    result = await db.execute(select(ErrorLog).where(ErrorLog.id == error_id))
    error = result.scalar_one_or_none()
    if not error:
        raise HTTPException(status_code=404, detail="Error log not found.")
    error.resolved = not error.resolved
    await db.flush()
    return {"resolved": error.resolved}


@router.delete("/error-logs/{error_id}", status_code=204)
async def delete_error_log(
    error_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Delete an error log entry."""
    _require_admin(current_user)
    result = await db.execute(select(ErrorLog).where(ErrorLog.id == error_id))
    error = result.scalar_one_or_none()
    if not error:
        raise HTTPException(status_code=404, detail="Error log not found.")
    await db.delete(error)
