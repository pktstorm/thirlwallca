from __future__ import annotations
from uuid import UUID
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.models import Person, Relationship
from app.domain.enums import RelationshipType, Gender
from app.http.schemas.orbit import (
    OrbitResponse,
    OrbitPersonRef,
    OrbitAncestorNode,
    OrbitDescendantNode,
    OrbitSpouseRef,
)


MAX_DEPTH = 10


def _person_ref(p: Person) -> OrbitPersonRef:
    birth_year = p.birth_date.year if p.birth_date else None
    death_year = p.death_date.year if p.death_date else None
    sex = p.gender.value if p.gender else None
    return OrbitPersonRef(
        id=p.id,
        given_name=p.preferred_name or p.first_name or "",
        surname=p.last_name,
        birth_year=birth_year,
        death_year=death_year,
        is_living=p.is_living,
        photo_url=p.profile_photo_url,
        sex=sex,
    )


def _parent_slot_for(sex: str | None) -> str | None:
    if sex == Gender.MALE.value:
        return "father"
    if sex == Gender.FEMALE.value:
        return "mother"
    return None


async def _select_two_parents(
    db: AsyncSession, child_id: UUID
) -> list[tuple[Person, Relationship]]:
    """Return at most two parent (Person, Relationship) tuples for a child, deterministically.

    Selection order:
      1. Prefer one MALE + one FEMALE if both present.
      2. Otherwise take the two oldest by Relationship.created_at.
    """
    stmt = (
        select(Relationship, Person)
        .join(Person, Relationship.related_person_id == Person.id)
        .where(
            Relationship.person_id == child_id,
            Relationship.relationship == RelationshipType.PARENT_CHILD,
        )
        .order_by(Relationship.created_at.asc())
    )
    rows = (await db.execute(stmt)).all()
    if not rows:
        return []
    # Try father+mother pair first
    fathers = [(p, r) for r, p in rows if p.gender == Gender.MALE]
    mothers = [(p, r) for r, p in rows if p.gender == Gender.FEMALE]
    if fathers and mothers:
        return [(fathers[0][0], fathers[0][1]), (mothers[0][0], mothers[0][1])]
    # Fall back to first two by created_at
    return [(p, r) for r, p in rows[:2]]


async def _walk_ancestors(
    db: AsyncSession, focus_id: UUID, max_depth: int
) -> list[list[OrbitAncestorNode]]:
    """BFS up the ancestor tree, returning a list per generation.

    Each ancestor node records `parent_id` = the id of its child within the orbit (which is
    the focus for generation 0, or another already-visited ancestor for deeper generations).

    The same ancestor can appear twice, when cousins married. Only someone who is their
    own ancestor is a loop, and raises ValueError.
    """
    if max_depth <= 0:
        return []

    generations: list[list[OrbitAncestorNode]] = []

    # current_layer maps child_id -> list of (Person, parent_slot)
    current_children: list[tuple[UUID, frozenset[UUID]]] = [(focus_id, frozenset({focus_id}))]

    for gen in range(max_depth):
        next_layer: list[OrbitAncestorNode] = []
        next_children: list[tuple[UUID, frozenset[UUID]]] = []
        for child_id, path in current_children:
            parents = await _select_two_parents(db, child_id)
            for parent_person, _rel in parents:
                if parent_person.id in path:
                    raise ValueError(f"Loop detected: person {parent_person.id} is its own ancestor")
                ref = _person_ref(parent_person)
                node = OrbitAncestorNode(
                    **ref.model_dump(),
                    parent_slot=_parent_slot_for(ref.sex),
                    parent_id=child_id,
                )
                next_layer.append(node)
                next_children.append((parent_person.id, path | {parent_person.id}))
        if not next_layer:
            break
        generations.append(next_layer)
        current_children = next_children

    return generations


async def build_orbit(
    db: AsyncSession,
    person_id: UUID,
    ancestor_depth: int,
    descendant_depth: int,
    include_siblings: bool,
    include_spouses: bool,
) -> OrbitResponse:
    ancestor_depth = max(0, min(ancestor_depth, MAX_DEPTH))
    descendant_depth = max(0, min(descendant_depth, MAX_DEPTH))

    focus = await db.get(Person, person_id)
    if focus is None:
        raise LookupError(f"Person {person_id} not found")

    ancestors = await _walk_ancestors(db, person_id, ancestor_depth)
    descendants = await _walk_descendants(db, person_id, frozenset({person_id}), descendant_depth)
    siblings: list[OrbitPersonRef] = []
    if include_siblings:
        siblings = [_person_ref(p) for p in await _siblings_of(db, person_id)]

    spouses: list[OrbitSpouseRef] = []
    if include_spouses:
        person_ids = [person_id] + _flatten_ancestor_ids(ancestors) + _flatten_descendant_ids(descendants)
        pairs = await _spouses_of_ids(db, person_ids)
        spouses = [OrbitSpouseRef(**_person_ref(p).model_dump(), spouse_of=partner_id) for p, partner_id in pairs]

    return OrbitResponse(
        focus=_person_ref(focus),
        ancestors_by_generation=ancestors,
        descendants=descendants,
        siblings=siblings,
        spouses=spouses,
    )


async def _children_of(db: AsyncSession, parent_id: UUID) -> list[Person]:
    stmt = (
        select(Person)
        .join(Relationship, Relationship.person_id == Person.id)
        .where(
            Relationship.related_person_id == parent_id,
            Relationship.relationship == RelationshipType.PARENT_CHILD,
        )
        .order_by(Person.birth_date.asc().nullslast(), Person.created_at.asc())
    )
    return list((await db.execute(stmt)).scalars().all())


async def _walk_descendants(
    db: AsyncSession,
    parent_id: UUID,
    path: frozenset[UUID],
    remaining_depth: int,
) -> list[OrbitDescendantNode]:
    if remaining_depth <= 0:
        return []
    children = await _children_of(db, parent_id)
    out: list[OrbitDescendantNode] = []
    for c in children:
        if c.id in path:
            raise ValueError(f"Loop detected: person {c.id} is its own descendant")
        ref = _person_ref(c)
        sub = await _walk_descendants(db, c.id, path | {c.id}, remaining_depth - 1)
        out.append(OrbitDescendantNode(
            **ref.model_dump(),
            parent_id=parent_id,
            children=sub,
        ))
    return out


async def _siblings_of(db: AsyncSession, focus_id: UUID) -> list[Person]:
    """Return persons who share at least one parent with focus, excluding focus itself."""
    parent_ids_stmt = select(Relationship.related_person_id).where(
        Relationship.person_id == focus_id,
        Relationship.relationship == RelationshipType.PARENT_CHILD,
    )
    parent_ids = list((await db.execute(parent_ids_stmt)).scalars().all())
    if not parent_ids:
        return []
    stmt = (
        select(Person)
        .join(Relationship, Relationship.person_id == Person.id)
        .where(
            Relationship.related_person_id.in_(parent_ids),
            Relationship.relationship == RelationshipType.PARENT_CHILD,
            Person.id != focus_id,
        )
        .distinct()
        .order_by(Person.birth_date.asc().nullslast(), Person.created_at.asc())
    )
    return list((await db.execute(stmt)).scalars().all())


async def _spouses_of_ids(db: AsyncSession, person_ids: list[UUID]) -> list[tuple[Person, UUID]]:
    """Return (spouse_person, partner_id) pairs for everyone in person_ids."""
    if not person_ids:
        return []
    # SPOUSE relationship is symmetric in storage convention but stored once.
    # Match either side.
    stmt_a = (
        select(Person, Relationship.person_id)
        .join(Relationship, Relationship.related_person_id == Person.id)
        .where(
            Relationship.person_id.in_(person_ids),
            Relationship.relationship == RelationshipType.SPOUSE,
        )
    )
    stmt_b = (
        select(Person, Relationship.related_person_id)
        .join(Relationship, Relationship.person_id == Person.id)
        .where(
            Relationship.related_person_id.in_(person_ids),
            Relationship.relationship == RelationshipType.SPOUSE,
        )
    )
    rows_a = (await db.execute(stmt_a)).all()
    rows_b = (await db.execute(stmt_b)).all()
    out: list[tuple[Person, UUID]] = []
    seen: set[tuple[UUID, UUID]] = set()
    for person, partner_id in list(rows_a) + list(rows_b):
        key = (person.id, partner_id)
        if key in seen:
            continue
        seen.add(key)
        out.append((person, partner_id))
    return out


def _flatten_descendant_ids(nodes: list[OrbitDescendantNode]) -> list[UUID]:
    out: list[UUID] = []
    for n in nodes:
        out.append(n.id)
        out.extend(_flatten_descendant_ids(n.children))
    return out


def _flatten_ancestor_ids(generations: list[list[OrbitAncestorNode]]) -> list[UUID]:
    return [a.id for gen in generations for a in gen]
