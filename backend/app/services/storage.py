"""Photos, documents and recordings in S3.

Files are served from the site's own address, so what may be uploaded is a
fixed list and the stored name and type are always chosen here.
"""

import asyncio
import io
import logging
import re
import uuid

import boto3
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import HTTPException
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import Column, ColumnElement, exists, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.domain.models import Base

logger = logging.getLogger(__name__)

IMAGES = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/heic": "heic",
    "image/heif": "heif",
    "image/tiff": "tif",
}
FILES = {
    **IMAGES,
    "application/pdf": "pdf",
    "application/msword": "doc",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
    "audio/wav": "wav",
    "audio/ogg": "ogg",
    "audio/webm": "weba",
    "video/mp4": "mp4",
    "video/quicktime": "mov",
    "video/webm": "webm",
}
_KEY = re.compile(r"^(media|profiles/[0-9a-f-]{36})/[0-9a-f-]{36}\.[a-z0-9]{2,4}$")


def _client():
    return boto3.client("s3", region_name=settings.s3_region)


async def upload_target(folder: str, content_type: str, allowed: dict[str, str] = FILES) -> tuple[str, str]:
    """Where to put a new file: (address to PUT it to, key it will have)."""
    content_type = content_type.split(";")[0].strip().lower()
    if content_type not in allowed:
        raise HTTPException(
            status_code=422,
            detail="That kind of file can't be added. Try a photo (JPG, PNG), PDF, Word document, audio or video.",
        )
    key = f"{folder}/{uuid.uuid4()}.{allowed[content_type]}"
    params = {"Bucket": settings.s3_media_bucket, "Key": key, "ContentType": content_type}
    url = await asyncio.to_thread(
        lambda: _client().generate_presigned_url("put_object", Params=params, ExpiresIn=3600)
    )
    return url, key


def check_uploaded_key(key: str, folder: str = "media") -> str:
    """Refuse keys that upload_target couldn't have made for this folder."""
    if not _KEY.match(key) or key.rsplit("/", 1)[0] != folder:
        raise HTTPException(status_code=422, detail="That file wasn't uploaded here. Please upload it again.")
    return key


def type_of(key: str) -> str | None:
    """The type a file was uploaded as, from the ending chosen by upload_target."""
    ending = key.rsplit(".", 1)[-1]
    return next((mime for mime, ext in FILES.items() if ext == ending), None)


def _columns_with_files() -> list[tuple[Column, bool]]:
    """Every column that can point at a file, and whether it holds an address rather than a key."""
    return [
        (column, not column.name.endswith("s3_key"))
        for table in Base.metadata.tables.values()
        for column in table.columns
        if column.name.endswith(("s3_key", "image_url", "photo_url"))
    ]


def _points_at(column: Column, is_address: bool, key: str) -> ColumnElement[bool]:
    # Pictures can be typed in as a whole address, so only the end is certain
    return column.endswith(f"/media/{key}", autoescape=True) if is_address else column == key


async def unused_keys(db: AsyncSession, *keys: str | None) -> list[str]:
    """The keys nothing points at any more. Call after flushing the change."""
    unused = []
    for key in filter(None, keys):
        used = [exists().where(_points_at(column, address, key)) for column, address in _columns_with_files()]
        if not await db.scalar(select(or_(*used))):
            unused.append(key)
    return unused


async def replace_key(db: AsyncSession, old: str, new: str) -> None:
    """Point everything that shows one file at another."""
    for column, address in _columns_with_files():
        value = func.replace(column, old, new) if address else new
        await db.execute(
            update(column.table).where(_points_at(column, address, old)).values({column.name: value})
        )


def delete_files(keys: list[str]) -> None:
    """Remove files. Run as a background task, once the database change is saved.

    The bucket keeps old versions, so a mistake can still be undone.
    """
    for key in keys:
        try:
            _client().delete_object(Bucket=settings.s3_media_bucket, Key=key)
        except (BotoCoreError, ClientError):
            logger.exception("Could not delete %s from storage", key)


def _rotate(key: str, degrees: int) -> tuple[str, tuple[int, int]]:
    client = _client()
    original = client.get_object(Bucket=settings.s3_media_bucket, Key=key)
    image = Image.open(io.BytesIO(original["Body"].read()))
    fmt = image.format or "JPEG"
    # Phones store a turn as a note beside the picture. Apply it first, or the
    # note is lost on saving and the photo turns the wrong way.
    upright = ImageOps.exif_transpose(image)
    exif = upright.getexif()
    # Pillow turns anticlockwise
    turned = upright.rotate(-degrees, expand=True)
    buffer = io.BytesIO()
    options = {"quality": 92} if fmt in ("JPEG", "WEBP") else {}
    turned.save(buffer, format=fmt, exif=exif, **options)

    # A new name, because copies of the old address are cached everywhere
    new_key = f"{key.rsplit('/', 1)[0]}/{uuid.uuid4()}.{key.rsplit('.', 1)[-1].lower()}"
    client.put_object(
        Bucket=settings.s3_media_bucket, Key=new_key, Body=buffer.getvalue(), ContentType=Image.MIME[fmt]
    )
    return new_key, turned.size


async def rotate_image(key: str, degrees: int) -> tuple[str, tuple[int, int]]:
    """Save a turned copy of a photo; returns its key and size."""
    try:
        return await asyncio.to_thread(_rotate, key, degrees)
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Only photos can be rotated.") from exc
    except (BotoCoreError, ClientError) as exc:
        logger.exception("Could not rotate %s", key)
        raise HTTPException(status_code=502, detail="The photo store didn't answer. Please try again.") from exc
