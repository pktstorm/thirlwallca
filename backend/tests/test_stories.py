"""Life stories, and the discussion under them."""

import uuid

import pytest
from app.domain.enums import UserRole
from tests.test_access_control import person, user

pytestmark = pytest.mark.anyio


async def test_a_new_story_is_about_someone(client_for, add):
    editor, someone = await add(user(UserRole.EDITOR)), await add(person())
    story = {"title": "Her life", "content": {"text": "Born in Leeds."}}
    async with client_for(editor) as client:
        made = await client.post("/stories", json={**story, "person_ids": [str(someone.id)]})
        assert made.status_code == 201
        found = (await client.get("/stories", params={"person_id": str(someone.id)})).json()
        assert [s["id"] for s in found] == [made.json()["id"]]
        # Nothing is left behind when it's about nobody
        assert (await client.post("/stories", json={**story, "person_ids": [str(uuid.uuid4())]})).status_code == 422


async def test_comments_say_who_wrote_them_and_who_likes_them(client_for, add):
    author, other, someone = await add(user()), await add(user()), await add(person())
    async with client_for(author) as mine, client_for(other) as theirs:
        made = (await mine.post("/comments", json={"body": "Hi", "person_id": str(someone.id)})).json()
        assert made["author_name"] == "Someone"
        await theirs.post(f"/comments/{made['id']}/like")
        about = {"person_id": str(someone.id)}
        assert [c["liked_by_me"] for c in (await theirs.get("/comments", params=about)).json()] == [True]
        assert [c["liked_by_me"] for c in (await mine.get("/comments", params=about)).json()] == [False]
