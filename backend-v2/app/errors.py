"""One error shape for every endpoint: {"error": {"code", "message", ...extra}}."""
from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, **extra: Any):
        self.status = status
        self.code = code
        self.message = message
        self.extra = extra

    def body(self) -> Dict[str, Any]:
        return {"error": {"code": self.code, "message": self.message, **self.extra}}


_DEFAULT_CODES = {400: "bad_request", 401: "unauthorized", 402: "payment_required", 403: "forbidden",
                  404: "not_found", 409: "conflict", 422: "invalid_request", 429: "rate_limited",
                  503: "unavailable"}


def install(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, e: ApiError):
        return JSONResponse(status_code=e.status, content=e.body())

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_: Request, e: StarletteHTTPException):
        detail: Optional[Any] = e.detail
        code = _DEFAULT_CODES.get(e.status_code, "error")
        if isinstance(detail, dict):
            # Domain errors with structure (e.g. the monthly token lock) keep it.
            code = str(detail.get("code") or detail.get("reason") or code)
            return JSONResponse(status_code=e.status_code, content={"error": {
                "code": code, "message": str(detail.get("message") or code), "detail": detail}})
        return JSONResponse(status_code=e.status_code,
                            content={"error": {"code": code, "message": str(detail) if detail else code}})

    # Domain models built inside a route (HealthSyncIn, ProfileIn, EnvSampleIn ...)
    # raise pydantic's ValidationError, not FastAPI's; without this a bad value
    # in a phone body was a 500.
    @app.exception_handler(ValidationError)
    async def _model_error(_: Request, e: ValidationError):
        return JSONResponse(status_code=422, content={"error": {
            "code": "invalid_request", "message": "Request body or parameters are invalid.",
            "fields": [{"loc": list(x.get("loc", [])), "msg": x.get("msg")} for x in e.errors()],
        }})

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, e: RequestValidationError):
        return JSONResponse(status_code=422, content={"error": {
            "code": "invalid_request", "message": "Request body or parameters are invalid.",
            "fields": [{"loc": list(x.get("loc", [])), "msg": x.get("msg")} for x in e.errors()],
        }})
