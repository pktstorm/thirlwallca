"""Who may call what.

The first tests walk every route in the app, so one added later without
protection fails here rather than reaching the internet.
"""

import re
import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
from httpx import ASGITransport, AsyncClient

from app.auth.cognito import get_current_user
from app.deps import get_db
from app.domain.enums import SignupStatus, UserRole
from app.domain.models import FamilyQuestion, OnboardToken, Person, SignupRequest, User
from app.main import create_app

pytestmark = pytest.mark.anyio

PUBLIC = {
    "GET /health",
    "POST /auth/login", "POST /auth/magic-link", "POST /auth/magic-link/verify", "POST /auth/refresh",
    "POST /auth/check-signup-code", "POST /auth/request-access", "POST /auth/setup-link",
    "GET /auth/onboard/validate", "GET /auth/onboard/people", "POST /auth/onboard/complete",
}

# Everything a viewer may change. Ownership is checked inside these.
VIEWER_WRITES = {
    "PUT /auth/me/linked-person", "DELETE /auth/me/linked-person",
    "POST /comments", "PUT /comments/{comment_id}", "DELETE /comments/{comment_id}", "POST /comments/{comment_id}/like",
    "POST /memories", "DELETE /memories/{memory_id}",
    "POST /questions", "POST /questions/{question_id}/answers",
    "PUT /questions/{question_id}/resolve", "DELETE /questions/{question_id}",
    "POST /research", "PUT /research/{note_id}", "DELETE /research/{note_id}",
    "POST /events/{event_id}/rsvp", "POST /events/{event_id}/photos", "POST /events/{event_id}/comments",
    "POST /challenges",  # the handler itself requires an admin
    "POST /challenges/{challenge_id}/progress",
}


def routes() -> list[tuple[str, str, str]]:
    """(name, method, callable path) for every API route."""
    paths = create_app().openapi()["paths"]
    return [
        (f"{method.upper()} {path.removeprefix('/api/v1')}", method.upper(), re.sub(r"\{\w+\}", str(uuid.uuid4()), path))
        for path, methods in paths.items()
        for method in methods
    ]


@pytest.fixture
def client_for(db):
    """Build a client signed in as the given user, or signed out."""

    def build(user: User | None = None) -> AsyncClient:
        app = create_app()

        async def session():
            yield db

        app.dependency_overrides[get_db] = session
        if user:
            app.dependency_overrides[get_current_user] = lambda: user
        return AsyncClient(transport=ASGITransport(app=app), base_url="http://test/api/v1")

    return build


@pytest.fixture
def add(db):
    async def _add(row):
        db.add(row)
        await db.flush()
        return row

    return _add


def user(role: UserRole = UserRole.VIEWER, **extra) -> User:
    uid = uuid.uuid4()
    return User(id=uid, cognito_sub=str(uid), email=f"{uid}@example.com", display_name="Someone", role=role, is_active=True, **extra)


def person(first: str = "Zebedee", **extra) -> Person:
    return Person(first_name=first, last_name="Testperson", **extra)


async def test_signed_out_visitors_are_refused_everywhere_else(client_for):
    async with client_for() as client:
        names = set()
        for name, method, path in routes():
            names.add(name)
            if name not in PUBLIC:
                response = await client.request(method, f"http://test{path}")
                assert response.status_code == 401, f"{name} answered {response.status_code} without sign-in"
    assert len(names) > 100
    assert PUBLIC <= names, "PUBLIC lists a route that no longer exists"


@pytest.mark.parametrize("role", [UserRole.VIEWER, UserRole.EDITOR])
async def test_roles_cannot_go_beyond_their_writes(client_for, role):
    admin_only = ("/admin", "/users", "/import")
    async with client_for(user(role)) as client:
        for name, method, path in routes():
            area = name.split(" ")[1]
            if name in PUBLIC or name in VIEWER_WRITES:
                continue
            if area.startswith(admin_only) or (method != "GET" and role == UserRole.VIEWER):
                response = await client.request(method, f"http://test{path}")
                assert response.status_code == 403, f"{name} answered {response.status_code} for a {role.value}"


async def test_nobody_can_make_themselves_admin(client_for, add):
    me = await add(user(UserRole.EDITOR))
    async with client_for(me) as client:
        assert (await client.put(f"/users/{me.id}/role", json={"role": "admin"})).status_code == 403
        assert (await client.put(f"/admin/users/{me.id}/role?role=admin")).status_code == 403
    assert me.role == UserRole.EDITOR


async def test_viewers_edit_only_their_own_profile(client_for, add):
    mine, other = await add(person()), await add(person())
    me = await add(user(linked_person_id=mine.id))
    async with client_for(me) as client:
        assert (await client.put(f"/persons/{mine.id}", json={"occupation": "Baker"})).status_code == 200
        assert (await client.put(f"/persons/{other.id}", json={"occupation": "Baker"})).status_code == 403
        assert (await client.delete(f"/persons/{mine.id}")).status_code == 403


async def test_editors_can_still_edit(client_for, add):
    someone, editor = await add(person()), await add(user(UserRole.EDITOR))
    async with client_for(editor) as client:
        assert (await client.put(f"/persons/{someone.id}", json={"occupation": "Baker"})).status_code == 200
        story = await client.post("/stories", json={"title": "Hello", "content": {}})
        assert (story.status_code, story.json()["author_id"]) == (201, str(editor.id))
        tag = await client.post(
            "/relationships",
            json={"person_id": str(someone.id), "related_person_id": str((await add(person())).id), "relationship": "spouse"},
        )
        assert tag.status_code == 201, tag.text


async def test_posts_carry_the_name_of_whoever_is_signed_in(client_for, add):
    me, victim, someone = await add(user()), await add(user()), await add(person())
    fake = {"author_id": str(victim.id)}
    async with client_for(me) as client:
        for path, body in [
            ("/comments", {"body": "Hi", "person_id": str(someone.id)}),
            ("/memories", {"body": "Hi", "person_id": str(someone.id)}),
            ("/questions", {"title": "Hi"}),
            ("/research", {"title": "Hi", "body": "Hi"}),
        ]:
            response = await client.post(path, json=body | fake)
            assert (response.status_code, response.json()["author_id"]) == (201, str(me.id)), path


async def test_comments_belong_to_their_author(client_for, add):
    author, other, admin = await add(user()), await add(user()), await add(user(UserRole.ADMIN))
    someone = await add(person())
    async with client_for(author) as mine, client_for(other) as theirs, client_for(admin) as admins:
        comment = f"/comments/{(await mine.post('/comments', json={'body': 'Hi', 'person_id': str(someone.id)})).json()['id']}"
        assert (await theirs.post(f"{comment}/like")).json()["action"] == "liked"
        assert (await theirs.put(comment, json={"body": "Changed"})).status_code == 403
        assert (await theirs.delete(comment)).status_code == 403
        assert (await admins.put(comment, json={"body": "Changed"})).status_code == 403
        assert (await mine.put(comment, json={"body": "Changed"})).status_code == 200


async def test_questions_are_resolved_by_their_author_or_an_editor(client_for, add):
    author, other, editor = await add(user()), await add(user()), await add(user(UserRole.EDITOR))
    question = await add(FamilyQuestion(title="Who?", author_id=author.id))
    for who, expected in [(other, 403), (author, 200), (editor, 200)]:
        async with client_for(who) as client:
            assert (await client.put(f"/questions/{question.id}/resolve")).status_code == expected


async def test_setup_link_can_search_the_tree_but_reveals_little(client_for, add):
    await add(person(birth_date=date(1990, 1, 2), notes="private", bio="private"))
    request = await add(SignupRequest(email=f"{uuid.uuid4()}@example.com", first_name="A", last_name="B", status=SignupStatus.APPROVED))
    link = await add(OnboardToken(
        token=str(uuid.uuid4()), email=request.email, signup_request_id=request.id,
        expires_at=datetime.now(timezone.utc) + timedelta(days=1),
    ))
    async with client_for() as client:
        found = await client.get("/auth/onboard/people", params={"token": link.token, "q": "Zebedee"})
        assert found.status_code == 200
        assert set(found.json()[0]) == {"id", "first_name", "last_name", "birth_date", "gender"}
        assert (await client.get("/auth/onboard/people", params={"token": "nope", "q": "Zebedee"})).status_code == 410
