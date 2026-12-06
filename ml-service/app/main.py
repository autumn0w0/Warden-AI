from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.m2.router import router as m2_router
from app.m3.router import router as m3_router
from app.routers import health
from app.security import ApiKeyAuthMiddleware, parse_cors_origins


def create_app() -> FastAPI:
    """Create and configure the FastAPI application."""
    application = FastAPI(title="Warden AI ML Service", version="1.0.0")

    # Starlette executes middleware in reverse registration order:
    # CORSMiddleware runs first to handle OPTIONS preflight and attach CORS headers
    # even on 401/503 responses returned by ApiKeyAuthMiddleware.
    application.add_middleware(ApiKeyAuthMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=parse_cors_origins(),
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "X-API-Key"],
    )

    application.include_router(health.router)
    application.include_router(m2_router)
    application.include_router(m3_router)

    @application.get("/")
    def read_root():
        return {"message": "Warden AI ML Service API"}

    return application


app = create_app()
