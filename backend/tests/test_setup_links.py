"""Approval → email → password: nobody approved should be left without a way in."""

import uuid

import pytest
from botocore.exceptions import ClientError, NoCredentialsError
from sqlalchemy import delete, select

from app.config import settings
from app.domain.enums import SignupStatus
from app.domain.models import ErrorLog, OnboardToken, SignupRequest, User
from app.services import email_service

pytestmark = pytest.mark.anyio


class FakeAWS:
    """Stands in for both the SES and Cognito clients."""

    def __init__(self, ses_error: Exception | None = None):
        self.ses_error = ses_error
        self.emails: list[dict] = []

    def send_email(self, **kwargs):
        if self.ses_error:
            raise self.ses_error
        self.emails.append(kwargs)

    def admin_create_user(self, **kwargs):
        pass


def _ses_error(code: str, message: str) -> ClientError:
    return ClientError({"Error": {"Code": code, "Message": message}}, "SendEmail")


SANDBOX_ERROR = _ses_error(
    "MessageRejected",
    "Email address is not verified. The following identities failed the check in region US-EAST-1: x@example.com",
)


@pytest.fixture
def aws(monkeypatch):
    fake = FakeAWS()
    monkeypatch.setattr(settings, "cognito_user_pool_id", "us-east-1_test")
    monkeypatch.setattr("boto3.client", lambda *a, **k: fake)
    return fake


@pytest.fixture
async def signup(db):
    """A signup request with a unique, mixed-case address. Removed afterwards."""
    req = SignupRequest(
        email=f"Rel-{uuid.uuid4().hex[:8]}@Example.com", first_name="Mia", last_name="Robson"
    )
    db.add(req)
    await db.flush()
    req_id, email = req.id, req.email
    yield req
    await db.rollback()
    await db.execute(delete(OnboardToken).where(OnboardToken.signup_request_id == req_id))
    await db.execute(delete(SignupRequest).where(SignupRequest.id == req_id))
    await db.execute(delete(User).where(User.email == email))
    await db.commit()


async def _approve(client, req) -> dict:
    res = await client.post(f"/api/v1/admin/signup-requests/{req.id}/approve")
    assert res.status_code == 200, res.text
    return res.json()


async def _tokens(db, req) -> list[OnboardToken]:
    rows = await db.execute(select(OnboardToken).where(OnboardToken.signup_request_id == req.id))
    return list(rows.scalars().all())


async def test_approving_emails_the_setup_link(async_client, signup, aws):
    body = await _approve(async_client, signup)

    assert body["status"] == "approved"
    assert body["email_sent"] is True
    assert body["email_error"] is None
    [email] = aws.emails
    assert email["Destination"]["ToAddresses"] == [signup.email]
    assert body["setup_url"] in email["Message"]["Body"]["Text"]["Data"]


async def test_admin_is_told_when_ses_is_in_sandbox(async_client, db, signup, aws):
    aws.ses_error = SANDBOX_ERROR
    body = await _approve(async_client, signup)

    assert body["status"] == "approved"
    assert body["email_sent"] is False
    assert "sandbox" in body["email_error"]
    assert "/onboard?token=" in body["setup_url"]  # still something to pass on
    logged = (await db.execute(select(ErrorLog).where(ErrorLog.error_message.contains(signup.email)))).scalars().all()
    assert len(logged) == 1


async def test_missing_credentials_are_reported_not_raised(async_client, signup, aws):
    aws.ses_error = NoCredentialsError()
    body = await _approve(async_client, signup)
    assert body["email_sent"] is False
    assert "Could not reach Amazon SES" in body["email_error"]


async def test_stuck_people_are_visible_and_can_be_resent(async_client, signup, aws):
    await _approve(async_client, signup)
    listed = (await async_client.get("/api/v1/admin/signup-requests", params={"status": "approved"})).json()
    assert next(r for r in listed if r["id"] == str(signup.id))["has_account"] is False

    url = f"/api/v1/admin/signup-requests/{signup.id}/setup-link"
    assert (await async_client.post(url)).json()["email_sent"] is True
    assert len(aws.emails) == 2
    copied = (await async_client.post(url, params={"send_email": False})).json()
    assert copied["email_sent"] is False and copied["email_error"] is None
    assert len(aws.emails) == 2


async def test_public_form_never_reveals_someone_elses_link(async_client, db, signup, aws):
    signup.status = SignupStatus.APPROVED
    await db.flush()
    payload = {"email": signup.email.lower(), "first_name": "Not", "last_name": "Mia"}
    res = await async_client.post("/api/v1/auth/request-access", json=payload)

    assert set(res.json()) == {"detail"}
    [token] = await _tokens(db, signup)
    assert token.token not in res.text
    assert aws.emails[0]["Destination"]["ToAddresses"] == [signup.email]


async def test_setup_link_form_same_answer_for_everyone_and_rate_limited(async_client, db, signup, aws):
    signup.status = SignupStatus.APPROVED
    await db.flush()
    unknown = await async_client.post("/api/v1/auth/setup-link", json={"email": "nobody@example.com"})
    known = await async_client.post("/api/v1/auth/setup-link", json={"email": signup.email.lower()})
    await async_client.post("/api/v1/auth/setup-link", json={"email": signup.email})

    assert unknown.json() == known.json()
    assert len(aws.emails) == 1


async def test_pending_people_get_no_link(async_client, db, signup, aws):
    await async_client.post("/api/v1/auth/setup-link", json={"email": signup.email})
    assert await _tokens(db, signup) == []


async def test_bad_token_is_410_so_cloudfront_leaves_it_alone(async_client):
    res = await async_client.get("/api/v1/auth/onboard/validate", params={"token": "nope"})
    assert res.status_code == 410


async def test_choosing_a_password_retires_every_outstanding_link(async_client, db, signup):
    # No Cognito configured: exercises the dev path end to end.
    await _approve(async_client, signup)
    await async_client.post(f"/api/v1/admin/signup-requests/{signup.id}/setup-link")
    first, second = await _tokens(db, signup)

    done = await async_client.post(
        "/api/v1/auth/onboard/complete", json={"token": first.token, "password": "Hadrian122"}
    )
    assert done.status_code == 200
    reused = await async_client.get("/api/v1/auth/onboard/validate", params={"token": second.token})
    assert reused.status_code == 410


async def test_names_are_escaped_in_email_html():
    html = email_service._render('<a href="https://evil.test">x</a>', "intro", "Go", "https://t/?a=1", "bye")
    assert "<a href=\"https://evil.test\"" not in html
