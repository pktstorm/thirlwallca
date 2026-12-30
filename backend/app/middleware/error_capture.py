"""Middleware that captures unhandled exceptions and logs them to the error_logs table."""

import logging
import traceback as tb_module
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

from app.deps import async_session_factory
from app.domain.models import ErrorLog

logger = logging.getLogger(__name__)

KEEP_ERRORS = timedelta(days=90)


class ErrorCaptureMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        try:
            response = await call_next(request)
            return response
        except Exception as exc:
            # Capture the error details
            error_type = type(exc).__name__
            error_message = str(exc)
            traceback_str = tb_module.format_exc()

            # Query strings and bodies are left out: they can hold setup links and passwords
            method = request.method
            path = str(request.url.path)
            user_agent = request.headers.get("user-agent", "")[:512]
            ip_address = request.client.host if request.client else None

            # Log to database
            try:
                async with async_session_factory() as db:
                    await db.execute(
                        delete(ErrorLog).where(ErrorLog.created_at < datetime.now(timezone.utc) - KEEP_ERRORS)
                    )
                    error_log = ErrorLog(
                        method=method[:8],
                        path=path[:512],
                        status_code=500,
                        error_type=error_type[:255],
                        error_message=error_message[:5000],
                        traceback=traceback_str[:10000] if traceback_str else None,
                        user_agent=user_agent,
                        ip_address=ip_address,
                    )
                    db.add(error_log)
                    await db.commit()
            except Exception as db_exc:
                logger.error("Failed to log error to database: %s", db_exc)

            # Also log to stdout for journalctl
            logger.error("Unhandled %s on %s %s: %s", error_type, method, path, error_message)

            # Return 500 response
            return JSONResponse(
                status_code=500,
                content={"detail": "Internal server error"},
            )
