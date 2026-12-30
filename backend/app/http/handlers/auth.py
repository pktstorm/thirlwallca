"""Who is signed in, and which person in the tree they are.

Signing in itself happens between the browser and Cognito.
"""

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.cognito import get_current_user
from app.auth.rbac import EDITORS
from app.deps import get_db
from app.domain.models import Person, User
from app.http.schemas.auth import LinkPersonRequest, UserResponse
from app.services.audit_service import log_audit
from app.services.media_access import allow_photos, stop_photos

router = APIRouter()


def _may_change_link(user: User) -> None:
    """Being linked to someone lets you edit their profile, so viewers choose once."""
    if user.linked_person_id is not None and user.role not in EDITORS:
        # 409, not 403: CloudFront replaces every 403 with the app's index.html
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You're already linked to someone in the tree. An admin can undo that if it's wrong.",
        )


@router.get("/me", response_model=UserResponse)
async def get_me(request: Request, response: Response, current_user: User = Depends(get_current_user)):
    """Return the currently authenticated user's profile, and let their browser load photos."""
    await allow_photos(request, response)
    return UserResponse.model_validate(current_user)


@router.delete("/me/photo-access", status_code=status.HTTP_204_NO_CONTENT)
async def end_photo_access(response: Response, current_user: User = Depends(get_current_user)):
    """Called on signing out, so the next person on this computer can't load photos."""
    stop_photos(response)


@router.put("/me/linked-person", response_model=UserResponse)
async def link_person(
    body: LinkPersonRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Link the current user to a person on the family tree."""
    # Verify the person exists
    result = await db.execute(select(Person).where(Person.id == body.person_id))
    person = result.scalar_one_or_none()
    if not person:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Person not found",
        )

    # Check no other user is already linked to this person
    result = await db.execute(
        select(User).where(
            User.linked_person_id == body.person_id,
            User.id != current_user.id,
        )
    )
    if result.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Another user is already linked to this person",
        )

    if current_user.linked_person_id == body.person_id:
        return UserResponse.model_validate(current_user)
    _may_change_link(current_user)
    current_user.linked_person_id = body.person_id
    await log_audit(db, user=current_user, action="link", entity_type="person", entity_id=person.id,
                    entity_label=f"{person.first_name} {person.last_name}")
    await db.flush()
    await db.refresh(current_user)
    return UserResponse.model_validate(current_user)


@router.delete("/me/linked-person", response_model=UserResponse)
async def unlink_person(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Unlink the current user from their linked person."""
    if current_user.linked_person_id is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No person linked",
        )

    _may_change_link(current_user)
    await log_audit(db, user=current_user, action="unlink", entity_type="person",
                    entity_id=current_user.linked_person_id)
    current_user.linked_person_id = None
    await db.flush()
    await db.refresh(current_user)
    return UserResponse.model_validate(current_user)
