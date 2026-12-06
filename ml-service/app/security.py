"""Server-side API-key authentication and CORS helpers for the ML service."""

import hmac
import os
from collections.abc import Callable

from fastapi import Request, status
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response

PUBLIC_HEALTH_PATHS = frozenset({"/health"})


def is_production_environment() -> bool:
    """Return True when running in a production or hosted deployment environment."""
    env_name = (
        os.getenv("APP_ENV")
        or os.getenv("WARDEN_ENV")
        or os.getenv("ENVIRONMENT")
        or os.getenv("ENV")
        or ""
    ).strip().lower()
    if env_name == "production":
        return True

    return any(
        bool(os.getenv(flag))
        for flag in ("RENDER", "FLY_APP_NAME", "RAILWAY_ENVIRONMENT")
    )


def parse_cors_origins() -> list[str]:
    """Parse CORS_ORIGINS comma-separated allowlist with safe defaults."""
    raw = os.getenv("CORS_ORIGINS")
    if raw is not None:
        origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
        return [origin for origin in origins if origin != "*"]

    if is_production_environment():
        return []

    return ["http://localhost:3000", "http://127.0.0.1:3000"]


class ApiKeyAuthMiddleware(BaseHTTPMiddleware):
    """Require a valid X-API-Key header on non-health ML service endpoints."""

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Response],
    ) -> Response:
        if request.method == "OPTIONS" or request.url.path in PUBLIC_HEALTH_PATHS:
            return await call_next(request)

        expected_key = (os.getenv("ML_SERVICE_API_KEY") or "").strip()
        if not expected_key:
            if is_production_environment():
                return JSONResponse(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    content={"detail": "ML service API key is not configured."},
                )
            return await call_next(request)

        supplied_key = (request.headers.get("X-API-Key") or "").strip()
        if not supplied_key or not hmac.compare_digest(
            supplied_key.encode("utf-8"),
            expected_key.encode("utf-8"),
        ):
            return JSONResponse(
                status_code=status.HTTP_401_UNAUTHORIZED,
                content={"detail": "Valid X-API-Key header is required."},
            )

        return await call_next(request)
