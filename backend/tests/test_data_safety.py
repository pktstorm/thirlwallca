"""Changes are saved whole, recorded, and refused with a reason when they make no sense."""

import uuid
from datetime import date, datetime

import pytest
from fastapi.routing import APIRoute
from sqlalchemy import select

from app.deps import get_db
from app.domain.enums import UserRole
from app.domain.models import AuditLog, Comment, FamilyTradition, Location, Person, Relationship, Story, User
from app.http.handlers.dashboard import FAMILY_TIME
from app.main import create_app
from app.services import location_service
from app.services.change_log import act_as
from app.services.family_graph import generations
from app.services.gedcom_service import _parse_date, parse_gedcom
from app.services.import_service import import_gedcom
from .test_access_control import person, user

pytestmark = pytest.mark.anyio


@pytest.fixture(autouse=True)
def no_map_lookups(monkeypatch):
    async def nowhere(*_args):
        return None

    monkeypatch.setattr(location_service, "geocode", nowhere)


def test_every_save_is_committed_before_the_answer_is_sent():
    def walk(dependant):
        for child in dependant.dependencies:
            yield child
            yield from walk(child)

    def all_routes(routes):
        for route in routes:
            if isinstance(route, APIRoute):
                yield route
            for nested in ("routes", "original_router"):
                inner = getattr(route, nested, None)
                if inner is not None:
                    yield from all_routes(getattr(inner, "routes", inner))

    found = 0
    for route in all_routes(create_app().routes):
        for dependency in walk(route.dependant):
            if dependency.call is get_db:
                found += 1
                assert dependency.scope == "function", f'{route.path}: use Depends(get_db, scope="function")'
    assert found > 100


@pytest.mark.parametrize("path, body, expected", [
    ("/persons", {"first_name": "x" * 200, "last_name": "y"}, 422),
    ("/persons", {"first_name": "x", "last_name": "y", "gender": "nonsense"}, 422),
    ("/comments", {"body": "Hi", "person_id": str(uuid.uuid4())}, 409),
    ("/events", {"title": "x", "event_date": "soon"}, 422),
])
async def test_bad_input_gets_an_explanation(client_for, add, path, body, expected):
    async with client_for(await add(user(UserRole.ADMIN))) as client:
        response = await client.post(path, json=body)
    assert response.status_code == expected, response.text
    assert response.json()["detail"]


async def test_bad_ids_are_refused(client_for, add):
    async with client_for(await add(user(UserRole.ADMIN))) as client:
        for path in ("/events/nonsense", "/admin/audit-logs?user_id=nonsense", "/persons?limit=-1"):
            assert (await client.get(path)).status_code == 422, path
        assert (await client.get("/search", params={"q": "   "})).status_code == 200


async def test_relationships_must_make_sense(client_for, add):
    child, parent, grandparent = [await add(person(n)) for n in ("Child", "Parent", "Grandparent")]
    async with client_for(await add(user(UserRole.EDITOR))) as client:
        async def link(a, b, kind="parent_child"):
            body = {"person_id": str(a.id), "related_person_id": str(b.id), "relationship": kind}
            return (await client.post("/relationships", json=body)).status_code

        assert await link(child, child) == 422
        assert await link(child, parent, "cousin") == 422
        assert [await link(child, parent), await link(parent, grandparent)] == [201, 201]
        assert await link(grandparent, child) == 409  # would be their own ancestor
        assert await link(child, parent) == 409
        assert await link(child, grandparent, "spouse") == 201
        assert await link(grandparent, child, "spouse") == 409


async def test_places_are_reused_and_can_be_cleared(client_for, add, db):
    # Two copies of a place, as older photo uploads left behind
    name = f"Haltwhistle {uuid.uuid4()}"
    for _ in range(2):
        await add(Location(name=name, country="England"))
    place = {"city": name, "country": "England"}
    async with client_for(await add(user(UserRole.EDITOR))) as client:
        assert (await client.post("/locations", json={"name": name, "country": "England"})).status_code == 201
        assert len((await db.execute(select(Location).where(Location.name == name))).all()) == 2
        made = (await client.post("/persons", json={"first_name": "A", "last_name": "B", "birth_place": place})).json()
        assert made["birth_location"]["city"] == name
        kept = (await client.put(f"/persons/{made['id']}", json={"bio": "Hello"})).json()
        assert kept["birth_place_text"] == f"{name}, England"
        cleared = (await client.put(f"/persons/{made['id']}", json={"birth_place": None})).json()
        assert (cleared["birth_location"], cleared["birth_place_text"]) == (None, None)


async def test_deleting_someone_linked_to_an_account_explains_why(client_for, add, db):
    linked, free = await add(person()), await add(person())
    await add(user(linked_person_id=linked.id))
    editor = await add(user(UserRole.EDITOR))
    tradition = await add(FamilyTradition(title="Pudding", content="x", author_id=editor.id, origin_person_id=free.id))
    async with client_for(editor) as client:
        refused = await client.delete(f"/persons/{linked.id}")
        assert (refused.status_code, "Someone" in refused.json()["detail"]) == (409, True)
        assert (await client.delete(f"/persons/{free.id}")).status_code == 204
    await db.refresh(tradition)
    assert tradition.origin_person_id is None


async def test_admins_cannot_lock_themselves_out(client_for, add):
    admin = await add(user(UserRole.ADMIN))
    async with client_for(admin) as client:
        assert (await client.put(f"/admin/users/{admin.id}/role?role=viewer")).status_code == 400
        assert (await client.put(f"/admin/users/{admin.id}/deactivate")).status_code == 400
        assert (await client.delete(f"/admin/users/{admin.id}")).status_code == 400


async def test_deleting_users(client_for, add, db):
    admin, writer, quiet = await add(user(UserRole.ADMIN)), await add(user()), await add(user())
    await add(Comment(body="Hi", author_id=writer.id, person_id=(await add(person())).id))
    entry = await add(AuditLog(user_id=quiet.id, user_name="Someone", action="update", entity_type="story"))
    async with client_for(admin) as client:
        assert (await client.delete(f"/admin/users/{writer.id}")).status_code == 409
        assert (await client.delete(f"/admin/users/{quiet.id}")).status_code == 204
    await db.refresh(entry)
    assert (entry.user_id, entry.user_name) == (None, "Someone")
    assert await db.get(User, writer.id)


async def test_changes_are_recorded_without_the_handler_doing_anything(add, db):
    editor = await add(user(UserRole.EDITOR))
    act_as(db, editor)
    story = await add(Story(title="The long road", content={}, author_id=editor.id))
    story.title = "The longer road"
    await db.flush()
    await db.delete(story)
    await db.flush()
    await db.flush()
    rows = (await db.execute(select(AuditLog).where(AuditLog.entity_id == str(story.id)))).scalars().all()
    assert {(r.action, r.entity_type, r.user_id) for r in rows} == {
        (action, "story", editor.id) for action in ("create", "update", "delete")
    }


async def test_drafts_are_private(client_for, add):
    author, other = await add(user(UserRole.EDITOR)), await add(user())
    draft = await add(Story(title="Draft", content={}, author_id=author.id, published=False))
    async with client_for(other) as theirs, client_for(author) as mine:
        assert (await theirs.get(f"/stories/{draft.id}")).status_code == 404
        assert str(draft.id) not in (await theirs.get("/stories?limit=1000")).text
        assert (await mine.get(f"/stories/{draft.id}")).status_code == 200


async def test_only_admins_see_admin_numbers(client_for, add):
    async with client_for(await add(user())) as viewer, client_for(await add(user(UserRole.ADMIN))) as admin:
        assert (await viewer.get("/dashboard?user_role=admin")).json()["admin_stats"] is None
        assert (await admin.get("/dashboard")).json()["admin_stats"]


async def test_approximate_birthdays_are_left_off_the_calendar(client_for, add):
    unsure = await add(person("Unsure", birth_date=date(1946, 1, 1), birth_date_approx=True))
    exact = await add(person("Exact", birth_date=date(1946, 1, 1)))
    async with client_for(await add(user())) as client:
        listed = (await client.get("/calendar?month=1")).text
    assert str(exact.id) in listed and str(unsure.id) not in listed


async def test_weddings_known_only_by_year_are_nobodys_anniversary(client_for, add):
    today = datetime.now(FAMILY_TIME).date().replace(year=1904)
    async def wedding(name, approx):
        one, other = await add(person(name)), await add(person(name))
        return await add(Relationship(person_id=one.id, related_person_id=other.id, relationship="spouse",
                                      marriage_date=today, marriage_date_approx=approx))

    exact, unsure = await wedding("Exactwed", False), await wedding("Unsurewed", True)
    async with client_for(await add(user())) as client:
        for page in ("/dashboard", f"/calendar?month={today.month}", "/calendar/ical"):
            shown = (await client.get(page)).text
            assert "Exactwed" in shown and "Unsurewed" not in shown, page
    async with client_for(await add(user(UserRole.EDITOR))) as editor:
        # Once someone finds the real day, it counts
        saved = await editor.put(f"/relationships/{unsure.id}", json={"marriage_date_approx": False})
        assert saved.json()["marriage_date_approx"] is False
        assert "Unsurewed" in (await editor.get("/dashboard")).text
    assert exact.marriage_date_approx is False


@pytest.mark.parametrize(("written", "approx"), [("3 JUN 1880", False), ("JUN 1880", True), ("1880", True), ("ABT 3 JUN 1880", True)])
def test_imported_dates_say_when_the_day_is_a_guess(written, approx):
    assert _parse_date(written).is_approx is approx


def test_generations_count_down_from_the_oldest():
    old, middle, young, spouse = (uuid.uuid4() for _ in range(4))
    # spouse married in with no known parents, so counts as a first generation
    assert generations({middle: {old}, young: {middle, spouse}}) == {old: 0, middle: 1, young: 2, spouse: 0}


GEDCOM = """0 HEAD
0 @I1@ INDI
1 NAME Zebedee /Importson/
0 @I2@ INDI
1 NAME Zebedee /Importson/
0 @I3@ INDI
1 NAME {long} /Importson/
0 @F1@ FAM
1 HUSB @I1@
1 CHIL @I2@
0 TRLR
"""


async def test_import_keeps_namesakes_apart_and_survives_a_bad_record(db):
    tag = uuid.uuid4().hex[:8]
    text = GEDCOM.format(long="x" * 300)
    for n in "123":
        text = text.replace(f"@I{n}@", f"@{tag}{n}@")
    summary = await import_gedcom(db, parse_gedcom(text))
    assert (summary.persons_created, summary.relationships_created, len(summary.errors)) == (2, 1, 1)
    saved = (await db.execute(select(Person).where(Person.gedcom_xref.contains(tag)))).scalars().all()
    assert len(saved) == 2


def test_merging_people_moves_everything_that_points_at_them():
    from scripts.merge_persons import PERSON_REFERENCES

    tables = {table.name for table, _ in PERSON_REFERENCES}
    assert {"memories", "person_photo_tags", "historical_records", "family_story_persons",
            "family_traditions", "media_persons", "comments"} <= tables
