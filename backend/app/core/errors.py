"""Domain errors and safe API error rendering."""
from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.core.logging import get_request_id

logger = logging.getLogger("zippy.errors")


class DomainError(Exception):
    """Expected business failure with a safe, user-facing message."""

    status_code = 400
    code = "request_error"

    def __init__(self, message: str, *, code: str | None = None, detail: Any = None):
        super().__init__(message)
        self.message = message
        self.code = code or self.code
        self.detail = detail


class ValidationError(DomainError):
    status_code = 422
    code = "validation_error"


class NotFoundError(DomainError):
    status_code = 404
    code = "not_found"


class ConflictError(DomainError):
    status_code = 409
    code = "conflict"


class AuthError(DomainError):
    status_code = 401
    code = "unauthorized"


class ForbiddenError(DomainError):
    status_code = 403
    code = "forbidden"


class RateLimitError(DomainError):
    status_code = 429
    code = "rate_limited"


class IntegrationUnavailableError(DomainError):
    status_code = 503
    code = "integration_unavailable"


def error_response(status_code: int, message: str, code: str, detail: Any = None) -> JSONResponse:
    body: dict[str, Any] = {"detail": message, "code": code, "request_id": get_request_id()}
    if detail is not None:
        body["errors"] = detail
    return JSONResponse(status_code=status_code, content=body)


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(DomainError)
    async def _domain(_: Request, exc: DomainError) -> JSONResponse:
        return error_response(exc.status_code, exc.message, exc.code, exc.detail)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        detail = [
            {"field": ".".join(str(part) for part in item.get("loc", [])[1:]), "message": item.get("msg", "")}
            for item in exc.errors()
        ]
        return error_response(422, "Some fields need attention.", "validation_error", detail)

    @app.exception_handler(IntegrityError)
    async def _integrity(_: Request, exc: IntegrityError) -> JSONResponse:
        logger.warning("integrity error", exc_info=exc)
        return error_response(409, "That change conflicts with existing data.", "conflict")

    @app.exception_handler(SQLAlchemyError)
    async def _database(_: Request, exc: SQLAlchemyError) -> JSONResponse:
        logger.exception("database error")
        return error_response(500, "A database error occurred. Please retry.", "database_error")

    @app.exception_handler(Exception)
    async def _unhandled(_: Request, exc: Exception) -> JSONResponse:
        logger.exception("unhandled error")
        return error_response(500, "Something went wrong. Please retry.", "internal_error")
