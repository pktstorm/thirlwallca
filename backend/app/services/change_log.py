"""Record who changed what, for every change made through the ORM.

A listener does this rather than each handler, so a new endpoint can't forget.
Accounts, people and signups are left to explicit log_audit() calls, which can
say more about what happened.
"""

from typing import Any

from sqlalchemy import event, inspect
from sqlalchemy.orm import Session

from app.domain.models import AuditLog, ErrorLog, OnboardToken, Person, SignupCode, SignupRequest, User

HANDLED_ELSEWHERE = (AuditLog, ErrorLog, OnboardToken, Person, SignupCode, SignupRequest, User)
# Set session.info[QUIET] for bulk work that writes its own single entry
QUIET = "change_log_quiet"
ACTOR = "change_log_actor"

ENTITY_NAMES = {
    "stories": "story", "family_stories": "family_story", "media": "media",
    "memories": "memory", "media_persons": "photo_tag",
}


def _entity_type(row: Any) -> str:
    table = row.__tablename__
    return ENTITY_NAMES.get(table) or table.removesuffix("s")


def _label(row: Any) -> str | None:
    text = getattr(row, "title", None) or getattr(row, "name", None) or getattr(row, "full_name", None)
    return str(text)[:255] if text else None


@event.listens_for(Session, "before_flush")
def _set_creator(session: Session, _context: Any, _instances: Any) -> None:
    actor = session.info.get(ACTOR)
    for row in session.new:
        if actor and hasattr(row, "created_by") and row.created_by is None:
            row.created_by = actor[0]


@event.listens_for(Session, "after_flush")
def _record_changes(session: Session, _context: Any) -> None:
    if session.info.get(QUIET):
        return
    actor_id, actor_name = session.info.get(ACTOR) or (None, "System")
    changed = [row for row in session.dirty if session.is_modified(row)]
    for action, rows in (("create", session.new), ("update", changed), ("delete", session.deleted)):
        for row in list(rows):
            if isinstance(row, HANDLED_ELSEWHERE):
                continue
            key = inspect(row).identity or inspect(row).mapper.primary_key_from_instance(row)
            session.add(AuditLog(
                user_id=actor_id, user_name=actor_name, action=action,
                entity_type=_entity_type(row), entity_id=str(key[0]), entity_label=_label(row),
            ))


def act_as(session: Any, user: User) -> None:
    """Changes made in this session from now on belong to this user."""
    session.info[ACTOR] = (user.id, user.display_name)
