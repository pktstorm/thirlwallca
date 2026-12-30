"""Turn database refusals into answers a person can act on, instead of a 500."""

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DBAPIError

# https://www.postgresql.org/docs/current/errcodes-appendix.html
MESSAGES = {
    "23503": (409, "Something else in the family tree still depends on this, or it no longer exists."),
    "23505": (409, "That already exists."),
}


async def database_error(_request: Request, exc: Exception) -> JSONResponse:
    code = getattr(getattr(exc, "orig", None), "sqlstate", None) or ""
    if code in MESSAGES:
        status, detail = MESSAGES[code]
    elif code.startswith(("22", "23")):  # wrong type, too long, missing or not allowed
        status, detail = 422, "Some of those details aren't valid. Please check them and try again."
    else:
        raise exc
    return JSONResponse({"detail": detail}, status_code=status)


def setup_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(DBAPIError, database_error)
