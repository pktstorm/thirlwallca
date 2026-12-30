"""Merge two duplicate person records, keeping one and consolidating all references.

Usage:
    cd backend
    poetry run python -m scripts.merge_persons <keeper_id> <duplicate_id> [--dry-run]

The keeper's fields are preserved; only NULL/empty fields are filled from the duplicate.
All relationships, residences, alternate names, etc. are moved to the keeper.
The duplicate is then deleted.
"""

import argparse
import asyncio
import logging
import sys
import uuid

from sqlalchemy import and_, delete, select, text, update
from sqlalchemy.exc import IntegrityError

from app.deps import async_session
from app.domain.models import Base, Person

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
logger = logging.getLogger(__name__)

# Everything else that points at a person, read from the models so that a table
# added later can't be forgotten and lost with the duplicate.
PERSON_REFERENCES = [
    (table, column)
    for table in Base.metadata.tables.values()
    if table.name not in ("relationships", "users")
    for column in table.columns
    if any(key.column.table is Person.__table__ for key in column.foreign_keys)
]

# Fields that describe the record itself rather than the person
NOT_COPIED = {"id", "created_by", "created_at", "updated_at", "gedcom_xref"}


async def main(keeper_id: str, duplicate_id: str, dry_run: bool = False) -> None:
    keeper_uuid = uuid.UUID(keeper_id)
    dup_uuid = uuid.UUID(duplicate_id)

    async with async_session() as db:
        # Verify both persons exist
        for label, pid in [("Keeper", keeper_uuid), ("Duplicate", dup_uuid)]:
            row = await db.execute(
                text("SELECT id, first_name, last_name, birth_date FROM persons WHERE id = :id"),
                {"id": pid},
            )
            person = row.mappings().first()
            if not person:
                logger.error("%s person %s not found", label, pid)
                sys.exit(1)
            logger.info(
                "%s: %s %s (born %s) [%s]",
                label, person["first_name"], person["last_name"],
                person["birth_date"], person["id"],
            )

        # --- Fill empty fields on keeper from duplicate ---
        fill_cols = [c.name for c in Person.__table__.columns if c.name not in NOT_COPIED]
        row = await db.execute(
            text(f"SELECT {', '.join(fill_cols)} FROM persons WHERE id = :id"),
            {"id": keeper_uuid},
        )
        keeper_data = row.mappings().first()
        row = await db.execute(
            text(f"SELECT {', '.join(fill_cols)} FROM persons WHERE id = :id"),
            {"id": dup_uuid},
        )
        dup_data = row.mappings().first()

        updates = []
        for col in fill_cols:
            keeper_val = keeper_data[col]
            dup_val = dup_data[col]
            if (keeper_val is None or keeper_val == "") and dup_val is not None and dup_val != "":
                updates.append(col)
                logger.info("  Fill %s: %s (from duplicate)", col, dup_val)

        if updates:
            set_clause = ", ".join(f"{col} = :{col}" for col in updates)
            params = {col: dup_data[col] for col in updates}
            params["id"] = keeper_uuid
            if not dry_run:
                await db.execute(
                    text(f"UPDATE persons SET {set_clause} WHERE id = :id"),
                    params,
                )
            logger.info("Updated %d fields on keeper", len(updates))

        # --- Move relationships ---
        # A link between the two copies would become a link to themselves
        if not dry_run:
            await db.execute(
                text("""
                    DELETE FROM relationships
                    WHERE (person_id = :a AND related_person_id = :b) OR (person_id = :b AND related_person_id = :a)
                """),
                {"a": keeper_uuid, "b": dup_uuid},
            )
        # Handle person_id column (duplicate is the child/person)
        row = await db.execute(
            text("""
                SELECT id, person_id, related_person_id, relationship
                FROM relationships
                WHERE person_id = :dup_id
            """),
            {"dup_id": dup_uuid},
        )
        dup_as_person = row.mappings().all()

        moved_rels = 0
        skipped_rels = 0

        async def _relationship_exists(a: uuid.UUID, b: uuid.UUID, rel_type: str) -> bool:
            """Check if a relationship exists between a and b (in either direction for spouse)."""
            r = await db.execute(
                text("""
                    SELECT id FROM relationships
                    WHERE person_id = :a AND related_person_id = :b AND relationship = :t
                """),
                {"a": a, "b": b, "t": rel_type},
            )
            if r.first():
                return True
            if rel_type == "SPOUSE":
                r = await db.execute(
                    text("""
                        SELECT id FROM relationships
                        WHERE person_id = :b AND related_person_id = :a AND relationship = :t
                    """),
                    {"a": a, "b": b, "t": rel_type},
                )
                if r.first():
                    return True
            return False

        for rel in dup_as_person:
            other_id = rel["related_person_id"]
            if await _relationship_exists(keeper_uuid, other_id, rel["relationship"]):
                logger.info("  Skip relationship (exists): keeper <-> %s (%s)", other_id, rel["relationship"])
                if not dry_run:
                    await db.execute(text("DELETE FROM relationships WHERE id = :id"), {"id": rel["id"]})
                skipped_rels += 1
            else:
                logger.info("  Move relationship: person_id %s -> %s (related: %s, type: %s)",
                            dup_uuid, keeper_uuid, other_id, rel["relationship"])
                if not dry_run:
                    await db.execute(
                        text("UPDATE relationships SET person_id = :keeper_id WHERE id = :id"),
                        {"keeper_id": keeper_uuid, "id": rel["id"]},
                    )
                moved_rels += 1

        # Handle related_person_id column (duplicate is the parent/spouse)
        row = await db.execute(
            text("""
                SELECT id, person_id, related_person_id, relationship
                FROM relationships
                WHERE related_person_id = :dup_id
            """),
            {"dup_id": dup_uuid},
        )
        dup_as_related = row.mappings().all()

        for rel in dup_as_related:
            other_id = rel["person_id"]
            if await _relationship_exists(other_id, keeper_uuid, rel["relationship"]):
                logger.info("  Skip relationship (exists): %s <-> keeper (%s)", other_id, rel["relationship"])
                if not dry_run:
                    await db.execute(text("DELETE FROM relationships WHERE id = :id"), {"id": rel["id"]})
                skipped_rels += 1
            else:
                logger.info("  Move relationship: related_person_id %s -> %s (person: %s, type: %s)",
                            dup_uuid, keeper_uuid, other_id, rel["relationship"])
                if not dry_run:
                    await db.execute(
                        text("UPDATE relationships SET related_person_id = :keeper_id WHERE id = :id"),
                        {"keeper_id": keeper_uuid, "id": rel["id"]},
                    )
                moved_rels += 1

        logger.info("Relationships: %d moved, %d skipped (already existed)", moved_rels, skipped_rels)

        # --- Move user links ---
        row = await db.execute(
            text("SELECT id FROM users WHERE linked_person_id = :dup_id"),
            {"dup_id": dup_uuid},
        )
        linked_users = row.all()
        if linked_users:
            logger.info("  Moving %d user link(s) to keeper", len(linked_users))
            if not dry_run:
                await db.execute(
                    text("UPDATE users SET linked_person_id = :keeper_id WHERE linked_person_id = :dup_id"),
                    {"keeper_id": keeper_uuid, "dup_id": dup_uuid},
                )

        # --- Move other FK references ---
        for table, column in PERSON_REFERENCES:
            keys = [c for c in table.primary_key.columns]
            rows = (await db.execute(select(*keys).where(column == dup_uuid))).all()
            if rows:
                logger.info("  Moving %d row(s) in %s", len(rows), table.name)
            for row in rows if not dry_run else []:
                this_row = and_(*(c == value for c, value in zip(keys, row, strict=True)))
                try:
                    async with db.begin_nested():
                        await db.execute(update(table).where(this_row).values({column.name: keeper_uuid}))
                except IntegrityError:
                    logger.info("  Keeper already has this one in %s", table.name)
                    await db.execute(delete(table).where(this_row))

        # --- Add "Sam" as alternate name on keeper if not already present ---
        row = await db.execute(
            text("SELECT first_name FROM persons WHERE id = :dup_id"),
            {"dup_id": dup_uuid},
        )
        dup_first = row.scalar()
        row = await db.execute(
            text("SELECT first_name FROM persons WHERE id = :keeper_id"),
            {"keeper_id": keeper_uuid},
        )
        keeper_first = row.scalar()

        if dup_first and keeper_first and dup_first.lower() != keeper_first.lower():
            # Check if this alternate name already exists
            row = await db.execute(
                text("""
                    SELECT id FROM person_alternate_names
                    WHERE person_id = :keeper_id AND first_name = :first_name
                """),
                {"keeper_id": keeper_uuid, "first_name": dup_first},
            )
            if not row.first():
                logger.info("  Adding alternate name '%s' to keeper (keeper is '%s')", dup_first, keeper_first)
                if not dry_run:
                    await db.execute(
                        text("""
                            INSERT INTO person_alternate_names (id, person_id, first_name, name_type, created_at)
                            VALUES (:id, :person_id, :first_name, 'nickname', now())
                        """),
                        {"id": uuid.uuid4(), "person_id": keeper_uuid, "first_name": dup_first},
                    )

        # --- Delete duplicate person ---
        if not dry_run:
            await db.execute(
                text("DELETE FROM persons WHERE id = :dup_id"),
                {"dup_id": dup_uuid},
            )
            logger.info("Deleted duplicate person %s", dup_uuid)
            await db.commit()
            logger.info("Merge complete.")
        else:
            logger.info("[DRY RUN] No changes made.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Merge two duplicate person records")
    parser.add_argument("keeper_id", help="UUID of the person to keep")
    parser.add_argument("duplicate_id", help="UUID of the duplicate to merge and delete")
    parser.add_argument("--dry-run", action="store_true", help="Show what would happen without making changes")
    args = parser.parse_args()

    asyncio.run(main(args.keeper_id, args.duplicate_id, args.dry_run))
