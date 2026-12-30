"""Finding people."""

from datetime import date

import pytest
from app.domain.models import Location, PersonResidence
from tests.test_access_control import person, user

pytestmark = pytest.mark.anyio


async def test_filters_cover_everyone_and_combine(client_for, add):
    town = await add(Location(name="Zedtown", region="Zedshire", country="England"))
    old = await add(person("Zedlinga", birth_date=date(1801, 5, 1), birth_location_id=town.id, death_location_id=town.id))
    young = await add(person("Zedlingb", birth_date=date(1950, 5, 1), occupation="Zedsmith"))
    moved = await add(person("Zedlingc", birth_date=date(1900, 12, 31), notes="secret"))
    await add(PersonResidence(person_id=moved.id, location_id=town.id))

    async with client_for(await add(user())) as client:

        async def found(**params):
            answer = await client.get("/search", params=params)
            assert answer.status_code == 200, answer.text
            people = answer.json()
            assert answer.headers["X-Total-Count"] == str(len(people))
            assert all(p["notes"] is None for p in people)
            return [p["id"] for p in people]

        a, b, c = str(old.id), str(young.id), str(moved.id)
        assert await found(q="zedling") == [a, b, c]
        assert await found(q="zedling", sort="birth_desc") == [b, c, a]
        assert await found(q="zedling", born_from=1900, born_to=1900) == [c]
        assert await found(place="Zedtown") == [a, c]  # once each, and by where they lived
        assert await found(place=["Zedtown", "Nowhere"], born_to=1850) == [a]
        assert await found(occupation="Zedsmith") == [b]
        assert await found(q="Zedshire") == [a, c]
        assert await found(q="100%") == []

        first = await client.get("/search", params={"q": "zedling", "limit": 1})
        assert (len(first.json()), first.headers["X-Total-Count"]) == (1, "3")

        options = (await client.get("/search/options")).json()
        assert {"name": "Zedtown", "count": 2} in options["places"]
        assert "Zedsmith" in options["occupations"]
