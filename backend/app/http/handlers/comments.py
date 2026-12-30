import uuid
from collections.abc import Sequence
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.auth.cognito import get_current_user
from app.auth.rbac import ensure_author
from app.deps import get_db
from app.domain.enums import UserRole
from app.domain.models import Comment, CommentLike, User
from app.http.schemas.comment import CommentCreate, CommentUpdate, CommentResponse

router = APIRouter()


async def with_names(db: AsyncSession, comments: Sequence[Comment], current_user: User) -> list[CommentResponse]:
    """Add who wrote each comment, and whether the reader liked it."""
    authors = {
        user.id: user for user in await db.scalars(select(User).where(User.id.in_({c.author_id for c in comments})))
    }
    liked = set(
        await db.scalars(
            select(CommentLike.comment_id).where(
                CommentLike.user_id == current_user.id, CommentLike.comment_id.in_({c.id for c in comments})
            )
        )
    )
    responses = []
    for comment in comments:
        response = CommentResponse.model_validate(comment)
        if author := authors.get(comment.author_id):
            response.author_name = author.display_name
            response.author_avatar_url = author.avatar_url
        response.liked_by_me = comment.id in liked
        responses.append(response)
    return responses


@router.get("", response_model=list[CommentResponse])
async def list_comments(
    person_id: uuid.UUID | None = Query(None),
    story_id: uuid.UUID | None = Query(None),
    media_id: uuid.UUID | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=1000),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    stmt = select(Comment)
    if person_id:
        stmt = stmt.where(Comment.person_id == person_id)
    if story_id:
        stmt = stmt.where(Comment.story_id == story_id)
    if media_id:
        stmt = stmt.where(Comment.media_id == media_id)
    stmt = stmt.order_by(Comment.created_at.desc()).offset(skip).limit(limit)
    return await with_names(db, (await db.scalars(stmt)).all(), current_user)


@router.post("", response_model=CommentResponse, status_code=status.HTTP_201_CREATED)
async def create_comment(
    data: CommentCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    # Validate that exactly one target is provided
    targets = [data.person_id, data.story_id, data.media_id]
    non_null_targets = [t for t in targets if t is not None]
    if len(non_null_targets) != 1:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Exactly one of person_id, story_id, or media_id must be provided",
        )
    comment = Comment(**data.model_dump(), author_id=current_user.id)
    db.add(comment)
    await db.flush()
    await db.refresh(comment)
    return (await with_names(db, [comment], current_user))[0]


@router.put("/{comment_id}", response_model=CommentResponse)
async def update_comment(
    comment_id: uuid.UUID,
    data: CommentUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    result = await db.execute(select(Comment).where(Comment.id == comment_id))
    comment = result.scalar_one_or_none()
    if not comment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found")
    ensure_author(comment.author_id, current_user)
    comment.body = data.body
    await db.flush()
    await db.refresh(comment)
    return (await with_names(db, [comment], current_user))[0]


@router.delete("/{comment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_comment(
    comment_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    result = await db.execute(select(Comment).where(Comment.id == comment_id))
    comment = result.scalar_one_or_none()
    if not comment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found")
    ensure_author(comment.author_id, current_user, UserRole.ADMIN)
    await db.delete(comment)


@router.post("/{comment_id}/like", status_code=status.HTTP_200_OK)
async def toggle_like(
    comment_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Toggle a like on a comment. If the like exists, remove it; otherwise, create it."""
    # Verify comment exists
    result = await db.execute(select(Comment).where(Comment.id == comment_id))
    comment = result.scalar_one_or_none()
    if not comment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found")

    # Check if like already exists
    existing = await db.execute(
        select(CommentLike).where(
            CommentLike.comment_id == comment_id,
            CommentLike.user_id == current_user.id,
        )
    )
    like = existing.scalar_one_or_none()

    if like:
        # Unlike
        await db.delete(like)
        comment.likes_count = max(0, comment.likes_count - 1)
        action = "unliked"
    else:
        # Like
        new_like = CommentLike(comment_id=comment_id, user_id=current_user.id)
        db.add(new_like)
        comment.likes_count = comment.likes_count + 1
        action = "liked"

    await db.flush()
    await db.refresh(comment)
    return {"action": action, "likes_count": comment.likes_count}
