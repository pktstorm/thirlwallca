"""Shared walks over parent and child links.

A parent_child row reads "person_id is the child of related_person_id".
"""

import uuid
from collections import defaultdict, deque

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.enums import RelationshipType
from app.domain.models import Relationship


async def parents_by_child(db: AsyncSession) -> dict[uuid.UUID, set[uuid.UUID]]:
    rows = await db.execute(
        select(Relationship.person_id, Relationship.related_person_id).where(
            Relationship.relationship == RelationshipType.PARENT_CHILD
        )
    )
    parents: dict[uuid.UUID, set[uuid.UUID]] = defaultdict(set)
    for child, parent in rows:
        parents[child].add(parent)
    return parents


def is_ancestor(parents: dict[uuid.UUID, set[uuid.UUID]], ancestor: uuid.UUID, person: uuid.UUID) -> bool:
    seen, queue = {person}, deque([person])
    while queue:
        for parent in parents.get(queue.popleft(), ()):
            if parent == ancestor:
                return True
            if parent not in seen:
                seen.add(parent)
                queue.append(parent)
    return False


def generations(parents: dict[uuid.UUID, set[uuid.UUID]]) -> dict[uuid.UUID, int]:
    """How many generations each person is below their earliest known ancestor (0)."""
    children: dict[uuid.UUID, set[uuid.UUID]] = defaultdict(set)
    waiting: dict[uuid.UUID, int] = {}
    for child, theirs in parents.items():
        waiting[child] = len(theirs)
        for parent in theirs:
            children[parent].add(child)
            waiting.setdefault(parent, 0)

    level = {person: 0 for person in waiting}
    queue = deque(person for person, count in waiting.items() if count == 0)
    while queue:  # each person once, after all of their parents
        person = queue.popleft()
        for child in children[person]:
            level[child] = max(level[child], level[person] + 1)
            waiting[child] -= 1
            if waiting[child] == 0:
                queue.append(child)
    return level
