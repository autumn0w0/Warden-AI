from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient

from app.routers import health
from app.security import ApiKeyAuthMiddleware, parse_cors_origins


def _build_minimal_app() -> FastAPI:
    app = FastAPI()
    app.add_middleware(ApiKeyAuthMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=parse_cors_origins(),
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "X-API-Key"],
    )
    app.include_router(health.router)

    @app.get("/m2/ping")
    def m2_ping():
        return {"ok": True}

    @app.post("/m3/ping")
    def m3_ping():
        return {"ok": True}

    return app


def test_missing_and_invalid_api_key_rejected(monkeypatch):
    monkeypatch.setenv("ML_SERVICE_API_KEY", "test-ml-api-key")
    client = TestClient(_build_minimal_app())

    missing = client.get("/m2/ping")
    assert missing.status_code == 401
    assert "test-ml-api-key" not in missing.text

    invalid = client.post("/m3/ping", headers={"X-API-Key": "wrong-key"})
    assert invalid.status_code == 401
    assert "test-ml-api-key" not in invalid.text

    valid = client.post("/m3/ping", headers={"X-API-Key": "test-ml-api-key"})
    assert valid.status_code == 200
    assert valid.json() == {"ok": True}


def test_health_is_public_and_minimal(monkeypatch):
    monkeypatch.setenv("ML_SERVICE_API_KEY", "test-ml-api-key")
    monkeypatch.setenv("APP_ENV", "production")
    client = TestClient(_build_minimal_app())

    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "service": "ml-service"}


def test_production_fails_closed_when_api_key_missing(monkeypatch):
    monkeypatch.delenv("ML_SERVICE_API_KEY", raising=False)
    monkeypatch.setenv("APP_ENV", "production")
    client = TestClient(_build_minimal_app())

    res = client.get("/m2/ping")
    assert res.status_code == 503


def test_cors_allows_configured_origins_and_rejects_unconfigured(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("ML_SERVICE_API_KEY", "test-ml-api-key")
    monkeypatch.setenv("CORS_ORIGINS", "https://wardenai.example.com")
    client = TestClient(_build_minimal_app())

    allowed_preflight = client.options(
        "/m2/ping",
        headers={
            "Origin": "https://wardenai.example.com",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert allowed_preflight.status_code == 200
    assert allowed_preflight.headers.get("access-control-allow-origin") == "https://wardenai.example.com"

    disallowed_preflight = client.options(
        "/m2/ping",
        headers={
            "Origin": "https://evil.example.com",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert disallowed_preflight.headers.get("access-control-allow-origin") is None
