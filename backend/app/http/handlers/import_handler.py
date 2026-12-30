import logging
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.rbac import require_role
from app.deps import get_db
from app.domain.enums import UserRole
from app.domain.models import User
from app.http.schemas.import_schema import ImportSummaryResponse
from app.services.audit_service import log_audit
from app.services.change_log import QUIET
from app.services.gedcom_service import parse_gedcom
from app.services.import_service import import_gedcom

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post(
    "/gedcom",
    response_model=ImportSummaryResponse,
    status_code=status.HTTP_200_OK,
)
async def import_gedcom_file(
    file: UploadFile = File(...),
    current_user: User = Depends(require_role(UserRole.ADMIN)),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    """Import a GEDCOM (.ged) file. Admin-only."""
    if file.filename and not file.filename.lower().endswith(".ged"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File must be a .ged (GEDCOM) file",
        )

    content_bytes = await file.read()
    try:
        content = content_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        content = content_bytes.decode("cp1252", errors="replace")  # older Windows programs

    try:
        gedcom_data = parse_gedcom(content)
    except Exception as e:
        logger.exception("GEDCOM parsing failed")
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Failed to parse GEDCOM file: {e}",
        )

    db.info[QUIET] = True  # one entry for the import, not thousands
    summary = await import_gedcom(db, gedcom_data, user_id=current_user.id)
    await log_audit(db, user=current_user, action="import", entity_type="gedcom", entity_label=file.filename,
                    details={"people_added": summary.persons_created, "people_updated": summary.persons_updated,
                             "errors": len(summary.errors)})

    return ImportSummaryResponse(
        persons_created=summary.persons_created,
        persons_updated=summary.persons_updated,
        persons_skipped=summary.persons_skipped,
        relationships_created=summary.relationships_created,
        relationships_skipped=summary.relationships_skipped,
        locations_created=summary.locations_created,
        locations_reused=summary.locations_reused,
        residences_created=summary.residences_created,
        alternate_names_created=summary.alternate_names_created,
        errors=summary.errors,
    )
