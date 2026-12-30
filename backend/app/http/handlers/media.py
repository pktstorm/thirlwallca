import uuid
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from app.config import settings
from app.auth.cognito import get_current_user
from app.deps import get_db
from app.domain.enums import MediaType
from app.domain.models import Media, MediaPerson, Person, User
from app.http.schemas.media import (
    MediaCreate,
    MediaUpdate,
    MediaResponse,
    UploadUrlRequest,
    UploadUrlResponse,
    MediaTagRequest,
)
from app.services import storage

router = APIRouter()


@router.get("", response_model=list[MediaResponse])
async def list_media(
    media_type: MediaType | None = Query(None),
    person_id: uuid.UUID | None = Query(None),
    needs_date: bool | None = Query(None, description="Filter for undated items"),
    needs_tags: bool | None = Query(None, description="Filter for untagged items"),
    needs_title: bool | None = Query(None, description="Filter for untitled items"),
    needs_description: bool | None = Query(None, description="Filter for items without notes"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=1000),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    stmt = select(Media)
    if media_type:
        stmt = stmt.where(Media.media_type == media_type)
    if person_id:
        stmt = stmt.join(MediaPerson, MediaPerson.media_id == Media.id).where(
            MediaPerson.person_id == person_id
        )
    if needs_date:
        stmt = stmt.where(Media.date_taken.is_(None))
    if needs_title:
        stmt = stmt.where((Media.title.is_(None)) | (Media.title == ""))
    if needs_description:
        stmt = stmt.where((Media.description.is_(None)) | (Media.description == ""))
    if needs_tags:
        # Subquery: media IDs that have at least one tag
        from sqlalchemy import exists
        has_tag = exists().where(MediaPerson.media_id == Media.id)
        stmt = stmt.where(~has_tag)
    stmt = stmt.order_by(Media.created_at.desc()).offset(skip).limit(limit)
    result = await db.execute(stmt)
    return result.scalars().all()


@router.post("", response_model=MediaResponse, status_code=status.HTTP_201_CREATED)
async def create_media(
    data: MediaCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    storage.check_uploaded_key(data.s3_key)
    media = Media(
        **data.model_dump(),
        s3_bucket=settings.s3_media_bucket,
        mime_type=storage.type_of(data.s3_key),
        uploaded_by=current_user.id,
    )
    db.add(media)
    await db.flush()
    await db.refresh(media)
    return media


@router.get("/{media_id}", response_model=MediaResponse)
async def get_media(
    media_id: uuid.UUID,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    result = await db.execute(select(Media).where(Media.id == media_id))
    media = result.scalar_one_or_none()
    if not media:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media not found")
    return media


@router.put("/{media_id}", response_model=MediaResponse)
async def update_media(
    media_id: uuid.UUID,
    data: MediaUpdate,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    result = await db.execute(select(Media).where(Media.id == media_id))
    media = result.scalar_one_or_none()
    if not media:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media not found")
    update_data = data.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        setattr(media, key, value)
    await db.flush()
    await db.refresh(media)
    return media


@router.delete("/{media_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_media(
    media_id: uuid.UUID,
    background: BackgroundTasks,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    result = await db.execute(select(Media).where(Media.id == media_id))
    media = result.scalar_one_or_none()
    if not media:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media not found")
    keys = (media.s3_key, media.thumbnail_s3_key)
    await db.execute(
        update(Person).where(Person.profile_photo_url == f"/media/{media.s3_key}").values(profile_photo_url=None)
    )
    await db.delete(media)
    await db.flush()
    background.add_task(storage.delete_files, await storage.unused_keys(db, *keys))


@router.get("/{media_id}/tags")
async def list_media_tags(
    media_id: uuid.UUID,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """List all persons tagged in a media item."""
    result = await db.execute(
        select(MediaPerson.person_id, Person.first_name, Person.last_name)
        .join(Person, MediaPerson.person_id == Person.id)
        .where(MediaPerson.media_id == media_id)
    )
    return [
        {"person_id": str(pid), "person_name": f"{fn} {ln}"}
        for pid, fn, ln in result.all()
    ]


@router.post("/{media_id}/tag", status_code=status.HTTP_201_CREATED)
async def tag_person_in_media(
    media_id: uuid.UUID,
    data: MediaTagRequest,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Tag a person in a media item."""
    # Verify media exists
    result = await db.execute(select(Media).where(Media.id == media_id))
    media = result.scalar_one_or_none()
    if not media:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media not found")

    # Check if tag already exists
    existing = await db.execute(
        select(MediaPerson).where(
            MediaPerson.media_id == media_id,
            MediaPerson.person_id == data.person_id,
        )
    )
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Person already tagged in this media")

    tag = MediaPerson(media_id=media_id, person_id=data.person_id, label=data.label)
    db.add(tag)
    await db.flush()
    return {"media_id": str(media_id), "person_id": str(data.person_id), "label": data.label}


@router.delete("/{media_id}/tag/{person_id}", status_code=status.HTTP_204_NO_CONTENT)
async def untag_person_from_media(
    media_id: uuid.UUID,
    person_id: uuid.UUID,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Remove a person tag from a media item."""
    result = await db.execute(
        select(MediaPerson).where(
            MediaPerson.media_id == media_id,
            MediaPerson.person_id == person_id,
        )
    )
    tag = result.scalar_one_or_none()
    if not tag:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tag not found")
    await db.delete(tag)


@router.post("/upload-url", response_model=UploadUrlResponse)
async def generate_upload_url(
    data: UploadUrlRequest,
):
    """Generate a presigned S3 upload URL for media uploads."""
    upload_url, s3_key = await storage.upload_target("media", data.content_type)
    return UploadUrlResponse(upload_url=upload_url, s3_key=s3_key)


@router.post("/{media_id}/rotate")
async def rotate_media(
    media_id: uuid.UUID,
    background: BackgroundTasks,
    degrees: int = Query(90, ge=90, le=270, multiple_of=90, description="Clockwise"),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Permanently rotate a photo, everywhere it is shown."""
    media = (await db.execute(select(Media).where(Media.id == media_id).with_for_update())).scalar_one_or_none()
    if not media:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media not found")

    old_key, old_thumbnail = media.s3_key, media.thumbnail_s3_key
    media.s3_key, (media.width, media.height) = await storage.rotate_image(old_key, degrees)
    # A thumbnail would still be the old way up; the photo itself is used without one
    media.thumbnail_s3_key = None
    await db.execute(
        update(Person)
        .where(Person.profile_photo_url == f"/media/{old_key}")
        .values(profile_photo_url=f"/media/{media.s3_key}")
    )
    await db.flush()
    background.add_task(storage.delete_files, await storage.unused_keys(db, old_key, old_thumbnail))
    return {"s3_key": media.s3_key, "width": media.width, "height": media.height}
