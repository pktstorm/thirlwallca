from fastapi import Depends, FastAPI
from app.auth.cognito import get_current_user
from app.auth.rbac import editors_write, editors_write_or_own, require_role
from app.config import settings
from app.domain.enums import UserRole
from app.http.errors import setup_error_handlers
from app.middleware.cors import setup_cors
from app.http.handlers import (
    health,
    persons,
    auth,
    signup,
    admin,
    relationships,
    locations,
    tree,
    media,
    stories,
    comments,
    migrations,
    timeline_events,
    search,
    person_residences,
    person_alternate_names,
    map_data,
    import_handler,
    memories,
    photo_tags,
    traditions,
    dashboard,
    family_stats,
    historical_records,
    questions,
    research_notes,
    challenges,
    photo_comparisons,
    calendar_events,
    suggestions,
    family_stories,
    events,
)

# Who may use each router. Only health, auth and signup are public.
signed_in = [Depends(get_current_user)]
editors = [Depends(editors_write)]
own_profile = [Depends(editors_write_or_own)]
admin_only = [Depends(require_role(UserRole.ADMIN))]


def create_app() -> FastAPI:
    app = FastAPI(
        title="Thirlwall.ca API",
        version="0.1.0",
        # Only while developing; the live site has nobody to read them
        docs_url=None if settings.cognito_user_pool_id else "/api/docs",
        openapi_url=None if settings.cognito_user_pool_id else "/api/openapi.json",
        redirect_slashes=False,
    )

    setup_cors(app)

    setup_error_handlers(app)

    from app.middleware.error_capture import ErrorCaptureMiddleware
    app.add_middleware(ErrorCaptureMiddleware)

    app.include_router(health.router, prefix="/api/v1", tags=["health"])
    app.include_router(auth.router, prefix="/api/v1/auth", tags=["auth"])
    app.include_router(signup.router, prefix="/api/v1/auth", tags=["signup"])
    app.include_router(admin.router, prefix="/api/v1/admin", tags=["admin"], dependencies=admin_only)
    # Before persons, whose /{person_id} would otherwise swallow /suggestions
    app.include_router(suggestions.router, prefix="/api/v1/persons", tags=["suggestions"], dependencies=signed_in)
    app.include_router(persons.router, prefix="/api/v1/persons", tags=["persons"], dependencies=own_profile)
    app.include_router(relationships.router, prefix="/api/v1/relationships", tags=["relationships"], dependencies=editors)
    app.include_router(locations.router, prefix="/api/v1/locations", tags=["locations"], dependencies=editors)
    app.include_router(tree.router, prefix="/api/v1/tree", tags=["tree"], dependencies=signed_in)
    app.include_router(media.router, prefix="/api/v1/media", tags=["media"], dependencies=editors)
    app.include_router(stories.router, prefix="/api/v1/stories", tags=["stories"], dependencies=editors)
    app.include_router(comments.router, prefix="/api/v1/comments", tags=["comments"], dependencies=signed_in)
    app.include_router(migrations.router, prefix="/api/v1/migrations", tags=["migrations"], dependencies=editors)
    app.include_router(timeline_events.router, prefix="/api/v1/timeline-events", tags=["timeline-events"], dependencies=editors)
    app.include_router(search.router, prefix="/api/v1/search", tags=["search"], dependencies=signed_in)
    app.include_router(person_residences.router, prefix="/api/v1/persons", tags=["person-residences"], dependencies=own_profile)
    app.include_router(person_alternate_names.router, prefix="/api/v1/persons", tags=["person-alternate-names"], dependencies=own_profile)
    app.include_router(map_data.router, prefix="/api/v1/map", tags=["map"], dependencies=signed_in)
    app.include_router(import_handler.router, prefix="/api/v1/import", tags=["import"], dependencies=admin_only)
    app.include_router(memories.router, prefix="/api/v1/memories", tags=["memories"], dependencies=signed_in)
    app.include_router(photo_tags.router, prefix="/api/v1/photo-tags", tags=["photo-tags"], dependencies=editors)
    app.include_router(traditions.router, prefix="/api/v1/traditions", tags=["traditions"], dependencies=editors)
    app.include_router(dashboard.router, prefix="/api/v1/dashboard", tags=["dashboard"], dependencies=signed_in)
    app.include_router(family_stats.router, prefix="/api/v1/stats", tags=["family-stats"], dependencies=signed_in)
    app.include_router(historical_records.router, prefix="/api/v1/historical-records", tags=["historical-records"], dependencies=editors)
    app.include_router(questions.router, prefix="/api/v1/questions", tags=["questions"], dependencies=signed_in)
    app.include_router(research_notes.router, prefix="/api/v1/research", tags=["research"], dependencies=signed_in)
    app.include_router(challenges.router, prefix="/api/v1/challenges", tags=["challenges"], dependencies=signed_in)
    app.include_router(photo_comparisons.router, prefix="/api/v1/photo-comparisons", tags=["photo-comparisons"], dependencies=editors)
    app.include_router(calendar_events.router, prefix="/api/v1/calendar", tags=["calendar"], dependencies=signed_in)
    app.include_router(family_stories.router, prefix="/api/v1/family-stories", tags=["family-stories"], dependencies=editors)
    app.include_router(events.router, prefix="/api/v1/events", tags=["events"], dependencies=signed_in)

    return app

app = create_app()
