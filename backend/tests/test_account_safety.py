"""Ways around the rules for who may sign in, and as whom."""

import uuid

import pytest
from botocore.exceptions import ClientError
from sqlalchemy import select

from app.auth.cognito import _get_or_create_user
from app.config import settings
from app.domain.enums import SignupStatus, UserRole
from app.domain.models import FamilyStory, OnboardToken, SignupCode, SignupRequest, Story, User
from app.services import media_access
from app.services.attempts import signup_code_attempts
from app.services.setup_link_service import issue_reset_link
from fastapi import HTTPException
from tests.test_access_control import person, user

pytestmark = pytest.mark.anyio


@pytest.fixture(autouse=True)
def _fresh_attempts():
    signup_code_attempts.reset()


async def test_someone_deleted_cannot_come_back_with_an_old_token(client_for, add, db):
    leaver = await add(user())
    sub, email = leaver.cognito_sub, leaver.email
    async with client_for(await add(user(UserRole.ADMIN))) as client:
        assert (await client.delete(f"/admin/users/{leaver.id}")).status_code == 204
    with pytest.raises(HTTPException) as refused:
        await _get_or_create_user(db, sub, email, "admin")
    assert refused.value.status_code == 409
    # Invited again, they have a new sign-in and are welcome
    assert (await _get_or_create_user(db, str(uuid.uuid4()), email, "viewer")).role == UserRole.VIEWER


async def test_a_new_sign_in_cannot_take_over_an_address(add, db):
    someone = await add(user())
    with pytest.raises(HTTPException) as refused:
        await _get_or_create_user(db, "another-sub", someone.email, "viewer")
    assert refused.value.status_code == 409


async def test_a_password_link_cannot_move_you_to_someone_else(client_for, add, db):
    mine, other = await add(person()), await add(person())
    viewer = await add(user(linked_person_id=mine.id))
    link = await issue_reset_link(db, viewer)
    body = {"token": link.url.rsplit("token=")[1], "password": "Long enough 1!", "linked_person_id": str(other.id)}
    async with client_for() as client:
        assert (await client.post("/auth/onboard/complete", json=body)).status_code == 200
    await db.refresh(viewer)
    assert viewer.linked_person_id == mine.id


@pytest.mark.parametrize(("stored", "given"), [("admin", "viewer"), ("editor", "editor"), ("viewer", "viewer")])
async def test_signing_up_never_makes_an_admin(client_for, add, db, monkeypatch, stored, given):
    sub = str(uuid.uuid4())

    class Cognito:
        def admin_set_user_password(self, **_):
            pass

        def admin_get_user(self, **_):
            return {"UserAttributes": [{"Name": "sub", "Value": sub}, {"Name": "custom:role", "Value": stored}]}

        def initiate_auth(self, **_):
            return {"AuthenticationResult": {"AccessToken": "x"}}

    monkeypatch.setattr(settings, "cognito_user_pool_id", "us-east-1_test")
    monkeypatch.setattr("boto3.client", lambda *a, **k: Cognito())
    email = f"{uuid.uuid4()}@example.com"
    req = await add(SignupRequest(email=email, first_name="A", last_name="B", status=SignupStatus.APPROVED))
    token = uuid.uuid4().hex
    from datetime import datetime, timedelta, timezone

    await add(OnboardToken(signup_request_id=req.id, email=email, token=token,
                           expires_at=datetime.now(timezone.utc) + timedelta(days=1)))
    async with client_for() as client:
        assert (await client.post("/auth/onboard/complete", json={"token": token, "password": "Long enough 1!"})).status_code == 200
    assert await db.scalar(select(User.role).where(User.cognito_sub == sub)) == given


async def test_a_wrong_code_gets_the_same_answer_for_every_address(client_for, add):
    member = await add(user())
    code = await add(SignupCode(code=f"C{uuid.uuid4().hex[:8]}", role="viewer", max_uses=1))
    async with client_for() as client:
        def ask(email, given):
            return client.post("/auth/request-access", json={
                "email": email, "first_name": "A", "last_name": "B", "signup_code": given})

        known, unknown = await ask(member.email, "guess"), await ask(f"{uuid.uuid4()}@example.com", "guess")
        assert known.status_code == unknown.status_code == 400 and known.text == unknown.text
        for _ in range(20):
            await ask(member.email, "guess")
        assert (await ask(member.email, "guess")).status_code == 429
        signup_code_attempts.reset()
        # A member trying a real code doesn't use it up
        assert (await ask(member.email, code.code)).status_code == 201
        assert (await ask(f"{uuid.uuid4()}@example.com", code.code)).json()["auto_approved"] is True


async def test_drafts_stay_out_of_the_familys_news(client_for, add):
    someone = await add(person())
    async with client_for(await add(user(UserRole.EDITOR))) as editor:
        made = (await editor.post("/stories", json={"title": "Secret draft", "content": {}, "person_ids": [str(someone.id)]})).json()
        for n in range(5):
            await editor.put(f"/stories/{made['id']}", json={"title": f"Secret draft {n}"})
        async with client_for(await add(user())) as viewer:
            async def news():
                return [a["label"] for a in (await viewer.get("/dashboard")).json()["recent_activity"]]

            assert not any("Secret draft" in label for label in await news())
            assert (await editor.put(f"/stories/{made['id']}", json={"published": True})).status_code == 200
            assert sum("Secret draft" in label for label in await news()) == 1


async def test_photo_key_is_waited_for_and_asked_for_again(monkeypatch):
    import asyncio

    answers = [(None, media_access.RETRY_SECONDS), (media_access.Key("K", None), 0)]
    monkeypatch.setattr(settings, "cognito_user_pool_id", "us-east-1_test")
    monkeypatch.setattr(media_access, "_key", None)
    monkeypatch.setattr(media_access, "_look_again_at", 0.0)
    monkeypatch.setattr(media_access, "_loading", asyncio.Lock())
    monkeypatch.setattr(media_access, "_load", lambda: answers.pop(0))
    assert await media_access._get_key() is None
    assert await media_access._get_key() is None and len(answers) == 1  # not straight away
    monkeypatch.setattr(media_access, "_look_again_at", 0.0)
    got = await asyncio.gather(*(media_access._get_key() for _ in range(3)))
    assert [k and k.id for k in got] == ["K"] * 3


def test_only_a_missing_key_waits_long(monkeypatch):
    def client(code):
        class SSM:
            def get_parameter(self, **_):
                raise ClientError({"Error": {"Code": code}}, "GetParameter")

        return lambda *a, **k: SSM()

    for code, wait in (("ParameterNotFound", media_access.LOOK_AGAIN_SECONDS), ("ThrottlingException", media_access.RETRY_SECONDS)):
        monkeypatch.setattr("boto3.client", client(code))
        assert media_access._load() == (None, wait)


async def test_files_are_kept_while_any_page_shows_them(add, db):
    from app.services import storage

    key = f"media/{uuid.uuid4()}.jpg"
    author = await add(user(UserRole.EDITOR))
    story = await add(Story(title="S", content={}, author_id=author.id, cover_image_url=f"https://thirlwall.ca/media/{key}"))
    tale = await add(FamilyStory(title="T", slug=uuid.uuid4().hex, content="x", category="other", author_id=author.id,
                                 cover_image_url=f"/media/{key}"))
    assert await storage.unused_keys(db, key) == []
    new = f"media/{uuid.uuid4()}.jpg"
    await storage.replace_key(db, key, new)
    await db.refresh(story)
    await db.refresh(tale)
    assert (story.cover_image_url, tale.cover_image_url) == (f"https://thirlwall.ca/media/{new}", f"/media/{new}")
    assert await storage.unused_keys(db, key) == [key]
