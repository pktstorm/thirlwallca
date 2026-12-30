"""Signup codes, "this is me", uploads: what the outside world is allowed to do."""

import io
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from PIL import Image

from app.domain.enums import MediaType, SignupStatus, UserRole
from app.domain.models import Media, SignupCode, SignupRequest
from app.services import storage
from app.services.attempts import signup_code_attempts
from tests.test_access_control import person, user
from tests.test_setup_links import aws  # noqa: F401

pytestmark = pytest.mark.anyio


@pytest.fixture(autouse=True)
def fresh_limits():
    signup_code_attempts.reset()


def newcomer(**extra) -> dict:
    return {"email": f"{uuid.uuid4().hex}@example.com", "first_name": "Ada", "last_name": "T", **extra}


def code(**extra) -> SignupCode:
    return SignupCode(code=uuid.uuid4().hex, role="viewer", use_count=0, is_active=True, **extra)


# --- Signup codes ---

async def test_a_code_works_until_it_is_used_up(client_for, add):
    invite = await add(code(max_uses=1))
    async with client_for() as client:
        first = await client.post("/auth/request-access", json=newcomer(signup_code=f" {invite.code.upper()} "))
        second = await client.post("/auth/request-access", json=newcomer(signup_code=invite.code))
    assert first.json()["onboard_token"]
    assert second.status_code == 400


async def test_every_bad_code_gets_the_same_answer(client_for, add):
    yesterday = datetime.now(timezone.utc) - timedelta(days=1)
    off = await add(code())
    off.is_active = False
    bad = ["never-existed", off.code, (await add(code(expires_at=yesterday))).code, (await add(code(max_uses=0))).code]
    async with client_for() as client:
        answers = {(await client.post("/auth/request-access", json=newcomer(signup_code=c))).text for c in bad}
    assert len(answers) == 1


async def test_guessing_codes_is_slowed_down_but_asking_still_works(client_for, add):
    invite = await add(code())
    async with client_for() as client:
        for _ in range(20):
            await client.post("/auth/request-access", json=newcomer(signup_code="guess"))
        assert (await client.post("/auth/request-access", json=newcomer(signup_code=invite.code))).status_code == 429
        assert (await client.post("/auth/request-access", json=newcomer())).status_code == 201


async def test_a_code_never_opens_someone_elses_account(client_for, add, aws):  # noqa: F811
    invite = await add(code())
    member = await add(user())
    approved = await add(SignupRequest(**newcomer(), status=SignupStatus.APPROVED))
    async with client_for() as client:
        for email in (member.email, approved.email):
            res = await client.post("/auth/request-access", json=newcomer(signup_code=invite.code) | {"email": email})
            assert set(res.json()) == {"detail"}


async def test_asking_for_access_does_not_reveal_who_has_an_account(client_for, add, aws):  # noqa: F811
    member = await add(user())
    async with client_for() as client:
        known = await client.post("/auth/request-access", json=newcomer() | {"email": member.email})
        unknown = await client.post("/auth/request-access", json=newcomer())
    assert known.json() == unknown.json()


async def test_admins_get_codes_that_cannot_be_guessed(client_for, add):
    async with client_for(await add(user(UserRole.ADMIN))) as client:
        made = (await client.post("/admin/signup-codes", json={"label": "Reunion", "code": "THIRLWALL"})).json()
        assert (len(made["code"]), made["role"]) == (14, "viewer")
        assert (await client.post("/admin/signup-codes", json={"role": "admin"})).status_code == 422


# --- "This is me" ---

async def test_viewers_choose_themselves_once(client_for, add):
    me, someone = await add(person("Me")), await add(person("Someone"))
    viewer, admin = await add(user()), await add(user(UserRole.ADMIN))
    async with client_for(viewer) as client, client_for(admin) as as_admin:
        link = lambda p: client.put("/auth/me/linked-person", json={"person_id": str(p.id)})  # noqa: E731
        assert (await link(me)).status_code == 200
        assert (await link(me)).status_code == 200
        assert (await link(someone)).status_code == 409
        assert (await client.delete("/auth/me/linked-person")).status_code == 409
        assert (await as_admin.delete(f"/admin/users/{viewer.id}/linked-person")).status_code == 204
        assert (await link(someone)).status_code == 200


async def test_someone_already_claimed_is_caught_before_the_password_is_set(client_for, add):
    invite = await add(code())
    name = f"Zed{uuid.uuid4().hex[:8]}"
    claimed, free = await add(person(name)), await add(person(name))
    await add(user(linked_person_id=claimed.id))
    async with client_for() as client:
        token = (await client.post("/auth/request-access", json=newcomer(signup_code=invite.code))).json()["onboard_token"]
        people = (await client.get("/auth/onboard/people", params={"token": token, "q": name})).json()
        assert [p["id"] for p in people] == [str(free.id)]
        body = {"token": token, "password": "Long-enough-1", "linked_person_id": str(claimed.id)}
        assert (await client.post("/auth/onboard/complete", json=body)).status_code == 409
        # The link still works, so they can choose again
        assert (await client.post("/auth/onboard/complete", json=body | {"linked_person_id": str(free.id)})).status_code == 200


async def test_research_notes_are_for_editors(client_for, add):
    someone = await add(person("Noted", notes="Ask Aunt May"))
    viewer = await add(user(linked_person_id=someone.id))
    async with client_for(viewer) as client:
        for path in (f"/persons/{someone.id}", "/persons?limit=1000", "/search?q=Noted"):
            assert "Aunt May" not in (await client.get(path)).text, path
        # Saving their own profile must not wipe what they can't see
        assert (await client.put(f"/persons/{someone.id}", json={"notes": None, "bio": "Hi"})).json()["bio"] == "Hi"
    async with client_for(await add(user(UserRole.EDITOR))) as client:
        assert (await client.get(f"/persons/{someone.id}")).json()["notes"] == "Ask Aunt May"


# --- Uploads ---

class Bucket(dict):
    """Stands in for S3."""

    def generate_presigned_url(self, _operation, Params, ExpiresIn):  # noqa: N803
        return f"https://s3.example/{Params['Key']}"

    def get_object(self, Bucket, Key):  # noqa: N803
        return {"Body": io.BytesIO(self[Key])}

    def put_object(self, Bucket, Key, Body, ContentType):  # noqa: N803
        self[Key] = Body

    def delete_object(self, Bucket, Key):  # noqa: N803
        self.pop(Key, None)


@pytest.fixture
def bucket(monkeypatch):
    fake = Bucket()
    monkeypatch.setattr(storage, "_client", lambda: fake)
    return fake


def photo(size=(40, 20), turned: int | None = None) -> bytes:
    image, exif = Image.new("RGB", size, "red"), Image.Exif()
    if turned:
        exif[0x0112] = turned
    image.save(buffer := io.BytesIO(), "JPEG", exif=exif)
    return buffer.getvalue()


@pytest.mark.parametrize("kind", ["text/html", "image/svg+xml", "application/javascript", ""])
async def test_only_photos_documents_and_recordings_can_be_added(client_for, add, bucket, kind):
    someone = await add(person())
    async with client_for(await add(user(UserRole.EDITOR))) as client:
        for path in ("/media/upload-url", f"/persons/{someone.id}/profile-photo/upload-url"):
            assert (await client.post(path, json={"filename": "x.jpg", "content_type": kind})).status_code == 422


async def test_the_server_names_the_file(client_for, add, bucket):
    async with client_for(await add(user(UserRole.EDITOR))) as client:
        file = {"filename": "../../index.html", "content_type": "image/jpeg"}
        key = (await client.post("/media/upload-url", json=file)).json()["s3_key"]
        assert key.startswith("media/") and key.endswith(".jpg") and "index" not in key
        body = {"media_type": "photo", "s3_key": key, "mime_type": "text/html", "s3_bucket": "elsewhere"}
        made = await client.post("/media", json=body)
        assert made.json()["mime_type"] == "image/jpeg" and made.json()["s3_bucket"] != "elsewhere"
        assert (await client.post("/media", json=body | {"s3_key": "index.html"})).status_code == 422


async def _stored(add, bucket, data) -> Media:
    key = f"media/{uuid.uuid4()}.jpg"
    bucket[key] = data
    owner = await add(user(UserRole.EDITOR))
    return await add(Media(media_type=MediaType.PHOTO, s3_key=key, s3_bucket="b", mime_type="image/jpeg", uploaded_by=owner.id))


async def test_deleting_a_photo_deletes_the_file(client_for, add, bucket, db):
    media = await _stored(add, bucket, photo())
    shown = await add(person(profile_photo_url=f"/media/{media.s3_key}"))
    async with client_for(await add(user(UserRole.EDITOR))) as client:
        assert (await client.delete(f"/media/{media.id}")).status_code == 204
    assert not bucket
    await db.refresh(shown)
    assert shown.profile_photo_url is None


async def test_rotating_makes_a_new_file_the_right_way_up(client_for, add, bucket, db):
    # Taken with the phone on its side: stored 40x20, seen as 20x40
    media = await _stored(add, bucket, photo(turned=6))
    old_key = media.s3_key
    shown = await add(person(profile_photo_url=f"/media/{old_key}"))
    async with client_for(await add(user(UserRole.EDITOR))) as client:
        turned = (await client.post(f"/media/{media.id}/rotate?degrees=90"))
        assert turned.status_code == 200, turned.text
        turned = turned.json()
        await db.refresh(shown)
        assert list(bucket) == [turned["s3_key"]] and turned["s3_key"] != old_key
        assert shown.profile_photo_url == f"/media/{turned['s3_key']}"
        assert (turned["width"], turned["height"]) == (40, 20)
        assert Image.open(io.BytesIO(bucket[turned["s3_key"]])).getexif().get(0x0112) in (None, 1)
        document = await _stored(add, bucket, b"not a photo")
        assert (await client.post(f"/media/{document.id}/rotate")).status_code == 422


async def test_lists_do_not_ask_the_database_about_each_item(client_for, add, db):
    from sqlalchemy import event as sa_event

    from app.domain.models import FamilyEvent, FamilyTradition, Location

    editor = await add(user(UserRole.EDITOR))
    asked = []
    connection = (await db.connection()).sync_connection
    sa_event.listen(connection, "before_cursor_execute", lambda *args: asked.append(args[2]))

    async def cost(client, path):
        db.expunge_all()
        asked.clear()
        assert (await client.get(path)).status_code == 200
        return len(asked)

    async with client_for(editor) as client:
        paths = ("/events", "/traditions?limit=1000", "/persons?limit=1000")
        before = [await cost(client, p) for p in paths]
        for n in range(3):
            place = await add(Location(name=f"Place {uuid.uuid4()}"))
            await add(person(birth_location_id=place.id))
            await add(FamilyEvent(title=f"E{n}", organizer_id=editor.id, category="reunion", published=True))
            await add(FamilyTradition(title=f"T{n}", content="x", author_id=editor.id))
        assert [await cost(client, p) for p in paths] == before
