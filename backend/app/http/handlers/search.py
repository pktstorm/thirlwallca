from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel
from sqlalchemy import and_, case, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_db
from app.domain.models import (
    Location, MediaPerson, Person, PersonResidence, Story, StoryPerson, TimelineEvent,
)
from app.http.schemas.person import PersonResponse

router = APIRouter()


class SearchResult(PersonResponse):
    story_count: int
    media_count: int
    timeline_event_count: int


class PlaceOption(BaseModel):
    name: str
    count: int


class SearchOptions(BaseModel):
    places: list[PlaceOption]
    occupations: list[str]


# Everyone is somewhere by where they were born, died or lived
_LIVED_AT = or_(
    Person.birth_location_id == Location.id,
    Person.death_location_id == Location.id,
    exists().where(PersonResidence.person_id == Person.id, PersonResidence.location_id == Location.id).correlate(Person, Location),
)


def _at_place(text: str):
    # "exists", not a join: born and died there must not list them twice
    return or_(
        Person.birth_place_text.icontains(text, autoescape=True),
        Person.death_place_text.icontains(text, autoescape=True),
        select(Location.id)
        .where(
            _LIVED_AT,
            or_(*(column.icontains(text, autoescape=True) for column in (Location.name, Location.region, Location.country))),
        )
        .correlate(Person)
        .exists(),
    )


def named(q: str):
    """The whole of it in a name, or each word starting one: "Sam Thirlwall" finds Samuel James Thirlwall."""
    names = (Person.first_name, Person.preferred_name, Person.middle_name, Person.last_name, Person.maiden_name)
    full_name = func.concat_ws(" ", Person.first_name, Person.middle_name, Person.last_name)
    return or_(
        full_name.icontains(q, autoescape=True),
        *(column.icontains(q, autoescape=True) for column in (*names, Person.nicknames)),
        and_(
            *(
                or_(
                    *(column.istartswith(word, autoescape=True) for column in names),
                    Person.nicknames.icontains(word, autoescape=True),
                )
                for word in q.split()
            )
        ),
    )


def _count(table, *where):
    return select(func.count()).select_from(table).where(*where).correlate(Person).scalar_subquery()


@router.get("", response_model=list[SearchResult])
async def search_persons(
    response: Response,
    q: str = Query("", description="A name, place, occupation or word from their biography"),
    place: list[str] = Query([], description="Born, died or lived in any of these"),
    occupation: list[str] = Query([], description="Any of these"),
    born_from: int | None = Query(None, ge=1, le=9999),
    born_to: int | None = Query(None, ge=1, le=9998),
    sort: Literal["relevance", "name_asc", "name_desc", "birth_asc", "birth_desc"] = "relevance",
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=1000),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Find people. How many there are in all is in the X-Total-Count header."""
    q = q.strip()
    where = []
    if q:
        where.append(
            or_(
                named(q),
                _at_place(q),
                Person.bio.icontains(q, autoescape=True),
                Person.occupation.icontains(q, autoescape=True),
            )
        )
    if places := [p for p in place if p.strip()]:
        where.append(or_(*map(_at_place, places)))
    if occupations := [o for o in occupation if o.strip()]:
        where.append(or_(*(Person.occupation.icontains(o, autoescape=True) for o in occupations)))
    if born_from:
        where.append(Person.birth_date >= date(born_from, 1, 1))
    if born_to:
        where.append(Person.birth_date < date(born_to + 1, 1, 1))

    order = {
        "relevance": [case((named(q), 0), else_=1)] if q else [],
        "name_asc": [],
        "name_desc": [Person.last_name.desc(), Person.first_name.desc()],
        "birth_asc": [Person.birth_date.asc().nulls_last()],
        "birth_desc": [Person.birth_date.desc().nulls_last()],
    }[sort]
    rows = await db.execute(
        select(
            Person,
            _count(StoryPerson.__table__.join(Story.__table__), StoryPerson.person_id == Person.id, Story.published.is_(True)),
            _count(MediaPerson, MediaPerson.person_id == Person.id),
            _count(TimelineEvent, TimelineEvent.person_id == Person.id),
        )
        .where(*where)
        # The id settles ties, so nobody is on two pages or none
        .order_by(*order, Person.last_name, Person.first_name, Person.id)
        .offset(skip)
        .limit(limit)
    )
    response.headers["X-Total-Count"] = str(await db.scalar(select(func.count(Person.id)).where(*where)))
    # Research notes aren't for everyone, and no list shows them
    return [
        SearchResult(
            **PersonResponse.model_validate(person).model_dump(exclude={"notes"}),
            notes=None,
            story_count=stories,
            media_count=media,
            timeline_event_count=events,
        )
        for person, stories, media, events in rows
    ]


@router.get("/options", response_model=SearchOptions)
async def search_options(db: AsyncSession = Depends(get_db, scope="function")):
    """What there is to filter by, across the whole family."""
    count = func.count(Person.id.distinct())
    places = await db.execute(
        select(Location.name, count).join(Person, _LIVED_AT).group_by(Location.name).order_by(count.desc(), Location.name)
    )
    occupations = await db.scalars(
        select(Person.occupation).where(Person.occupation != "").distinct().order_by(Person.occupation)
    )
    return SearchOptions(
        places=[PlaceOption(name=name, count=people) for name, people in places],
        occupations=list(occupations),
    )
