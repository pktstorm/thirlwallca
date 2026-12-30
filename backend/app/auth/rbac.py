"""Role-based access control dependencies for FastAPI.

Every router except health, auth and signup is mounted in app/main.py with one
of these, so a new endpoint is protected without its author remembering to do
anything:

    get_current_user        any signed-in user (from app.auth.cognito)
    editors_write           anyone signed in reads, editors and admins change
    editors_write_or_own    as above, and people may edit their own profile
    require_role(...)       only the given roles

Individual endpoints can be stricter by adding require_role themselves, or by
calling ensure_author for things people write under their own name.
"""

import uuid

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import or_, true

from app.auth.cognito import get_current_user
from app.domain.enums import UserRole
from app.domain.models import User

EDITORS = (UserRole.ADMIN, UserRole.EDITOR)
_READ_METHODS = {"GET", "HEAD", "OPTIONS"}


def _forbidden(detail: str = "Insufficient permissions") -> HTTPException:
    return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


def require_role(*roles: UserRole):
    """Return a FastAPI dependency that checks the current user has one of the given roles."""

    async def checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in roles:
            raise _forbidden()
        return current_user

    return checker


async def editors_write(
    request: Request,
    current_user: User = Depends(get_current_user),
) -> User:
    """Anyone signed in may read; only editors and admins may change anything."""
    if request.method not in _READ_METHODS and current_user.role not in EDITORS:
        raise _forbidden()
    return current_user


async def editors_write_or_own(
    request: Request,
    current_user: User = Depends(get_current_user),
) -> User:
    """Like editors_write, but everyone may edit the person they are linked to."""
    own = current_user.linked_person_id
    if own is not None and request.path_params.get("person_id") == str(own):
        return current_user
    return await editors_write(request, current_user)


def published_or_own(model, user: User):
    """SQL condition: drafts are only for their author and for editors."""
    if user.role in EDITORS:
        return true()
    return or_(model.published.is_(True), model.author_id == user.id)


def ensure_author(author_id: uuid.UUID | None, user: User, *also: UserRole) -> None:
    """Raise 403 unless the user wrote this, or has one of the other roles given."""
    if author_id != user.id and user.role not in also:
        raise _forbidden("Only the person who wrote this can do that.")
