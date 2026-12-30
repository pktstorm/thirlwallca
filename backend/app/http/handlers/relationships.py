import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from app.deps import get_db
from app.domain.enums import RelationshipType
from app.domain.models import Relationship
from app.services.family_graph import is_ancestor, parents_by_child
from app.http.schemas.relationship import RelationshipCreate, RelationshipUpdate, RelationshipResponse

router = APIRouter()


async def _check_makes_sense(
    db: AsyncSession, person_id: uuid.UUID, related_id: uuid.UUID, kind: RelationshipType
) -> None:
    """person_id is the child when kind is parent_child."""
    if person_id == related_id:
        raise HTTPException(status_code=422, detail="Someone can't be related to themselves.")
    either_way = or_(
        and_(Relationship.person_id == person_id, Relationship.related_person_id == related_id),
        and_(Relationship.person_id == related_id, Relationship.related_person_id == person_id),
    )
    same = select(Relationship.id).where(Relationship.relationship == kind, either_way).limit(1)
    if (await db.execute(same)).first():
        raise HTTPException(status_code=409, detail="These two people are already connected that way.")
    if kind == RelationshipType.PARENT_CHILD and is_ancestor(await parents_by_child(db), person_id, related_id):
        raise HTTPException(status_code=409, detail="That would make someone their own ancestor.")


@router.get("", response_model=list[RelationshipResponse])
async def list_relationships(
    person_id: uuid.UUID | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=1000),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    stmt = select(Relationship)
    if person_id:
        stmt = stmt.where(
            (Relationship.person_id == person_id) | (Relationship.related_person_id == person_id)
        )
    stmt = stmt.order_by(Relationship.created_at.desc()).offset(skip).limit(limit)
    result = await db.execute(stmt)
    return result.scalars().all()


@router.post("", response_model=RelationshipResponse, status_code=status.HTTP_201_CREATED)
async def create_relationship(
    data: RelationshipCreate,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    await _check_makes_sense(db, data.person_id, data.related_person_id, data.relationship)
    rel = Relationship(**data.model_dump())
    db.add(rel)
    await db.flush()
    await db.refresh(rel)
    return rel


@router.get("/{relationship_id}", response_model=RelationshipResponse)
async def get_relationship(
    relationship_id: uuid.UUID,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    result = await db.execute(select(Relationship).where(Relationship.id == relationship_id))
    rel = result.scalar_one_or_none()
    if not rel:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Relationship not found")
    return rel


@router.put("/{relationship_id}", response_model=RelationshipResponse)
async def update_relationship(
    relationship_id: uuid.UUID,
    data: RelationshipUpdate,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    result = await db.execute(select(Relationship).where(Relationship.id == relationship_id))
    rel = result.scalar_one_or_none()
    if not rel:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Relationship not found")
    update_data = data.model_dump(exclude_unset=True)
    if data.relationship and data.relationship != rel.relationship:
        await _check_makes_sense(db, rel.person_id, rel.related_person_id, data.relationship)
    for key, value in update_data.items():
        setattr(rel, key, value)
    await db.flush()
    await db.refresh(rel)
    return rel


@router.delete("/{relationship_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_relationship(
    relationship_id: uuid.UUID,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    result = await db.execute(select(Relationship).where(Relationship.id == relationship_id))
    rel = result.scalar_one_or_none()
    if not rel:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Relationship not found")
    await db.delete(rel)
