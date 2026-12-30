import uuid
from datetime import date, datetime
from typing import Annotated

from pydantic import BaseModel, EmailStr, Field, StringConstraints

from app.domain.enums import SignupStatus


Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]


class RequestAccessBody(BaseModel):
    email: EmailStr = Field(max_length=255)
    first_name: Name
    last_name: Name
    signup_code: str | None = Field(None, max_length=64)


class SignupRequestResponse(BaseModel):
    id: uuid.UUID
    email: str
    first_name: str
    last_name: str
    status: SignupStatus
    reviewed_by: uuid.UUID | None
    reviewed_at: datetime | None
    reject_reason: str | None
    created_at: datetime

    # Whether they have chosen a password yet. Approved without this = stuck.
    has_account: bool = False

    model_config = {"from_attributes": True}


class SetupLinkResponse(BaseModel):
    """What happened to a setup link, so an admin can step in if email failed."""
    setup_url: str
    email_sent: bool
    email_error: str | None = None


class ApprovalResponse(SignupRequestResponse, SetupLinkResponse):
    pass


class RequestSetupLinkBody(BaseModel):
    email: EmailStr


class RejectBody(BaseModel):
    reason: str | None = None


class OnboardValidateResponse(BaseModel):
    email: str
    first_name: str
    last_name: str
    valid: bool


class OnboardCompleteBody(BaseModel):
    token: str
    password: str = Field(max_length=256)
    linked_person_id: uuid.UUID | None = None


class OnboardPerson(BaseModel):
    """Just enough to recognise yourself in the tree while signing up."""

    id: uuid.UUID
    first_name: str
    last_name: str
    birth_date: date | None = None
    gender: str | None = None

    model_config = {"from_attributes": True}
