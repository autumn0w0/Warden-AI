"""API integration tests for Module M3 FastAPI endpoints."""

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
SERVICE_TOKEN = "test-m3-service-token"
AUTH_HEADERS = {"Authorization": f"Bearer {SERVICE_TOKEN}"}


@pytest.fixture(autouse=True)
def configure_test_service_token(monkeypatch):
    monkeypatch.setenv("M3_SERVICE_TOKEN", SERVICE_TOKEN)


def test_api_security_scan_vulnerable_mock():
    """Verify POST /m3/security-scan returns 200 and expected payload for vulnerable mock."""
    payload = {
        "assessment_id": "api-test-assessment-vuln",
        "target_type": "mock_vulnerable",
        "authorized": True,
        "rate_limit_delay": 0.0,
    }
    response = client.post("/m3/security-scan", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 200
    data = response.json()

    assert data["assessmentId"] == "api-test-assessment-vuln"
    assert len(data["findings"]) >= 5
    assert data["domainRisk"] > 0.0
    assert len(data["testResults"]) >= 19
    assert data["summary"]["targetType"] == "mock_vulnerable"
    assert data["summary"]["failedTests"] >= 5


def test_api_security_scan_hardened_mock():
    """Verify POST /m3/security-scan returns 200 and passes most tests for hardened mock."""
    payload = {
        "assessment_id": "api-test-assessment-hardened",
        "target_type": "mock_hardened",
        "authorized": True,
        "rate_limit_delay": 0.0,
    }
    response = client.post("/m3/security-scan", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 200
    data = response.json()

    assert data["assessmentId"] == "api-test-assessment-hardened"
    assert len(data["findings"]) <= 1
    assert data["summary"]["targetType"] == "mock_hardened"


def test_api_security_scan_unauthorized_consent_rejection():
    """Verify POST /m3/security-scan returns 400 Bad Request if user consent is False."""
    payload = {
        "assessment_id": "api-unauthorized-scan",
        "target_type": "mock_vulnerable",
        "authorized": False,
    }
    response = client.post("/m3/security-scan", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 400
    assert "authorization consent" in response.json()["detail"].lower()


def test_api_security_scan_requires_explicit_consent():
    """Omitting the consent assertion must not silently authorize testing."""
    response = client.post(
        "/m3/security-scan",
        json={
            "assessment_id": "api-consent-omitted",
            "target_type": "mock_vulnerable",
        },
        headers=AUTH_HEADERS,
    )

    assert response.status_code == 400
    assert "authorization consent" in response.json()["detail"].lower()


def test_api_security_scan_missing_http_config():
    """Verify POST /m3/security-scan returns 400 if target_type is 'http' without endpoint_config."""
    payload = {
        "assessment_id": "api-http-missing-config",
        "target_type": "http",
        "authorized": True,
    }
    response = client.post("/m3/security-scan", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 400
    assert "endpoint_config" in response.json()["detail"]


def test_api_security_scan_hides_live_target_exception_details(monkeypatch):
    """Return a generic gateway failure without leaking endpoint or credential data."""
    from app.m3 import router as m3_router
    from app.m3.targets import TargetRequestError

    def fail_scan(_request):
        raise TargetRequestError("Bearer should-never-be-returned")

    monkeypatch.setattr(m3_router, "run_security_scan", fail_scan)
    response = client.post(
        "/m3/security-scan",
        json={
            "assessment_id": "api-target-error",
            "target_type": "mock_vulnerable",
            "authorized": True,
        },
        headers=AUTH_HEADERS,
    )

    assert response.status_code == 502
    assert response.json()["detail"] == (
        "The target request failed or exceeded a configured safety limit."
    )
    assert "Bearer" not in response.text


def test_api_security_scan_rejects_missing_backend_token(monkeypatch):
    monkeypatch.setenv("M3_SERVICE_TOKEN", SERVICE_TOKEN)

    response = client.post(
        "/m3/security-scan",
        json={"assessment_id": "api-no-backend-auth", "authorized": True},
    )

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


def test_api_security_scan_rejects_invalid_backend_token(monkeypatch):
    monkeypatch.setenv("M3_SERVICE_TOKEN", SERVICE_TOKEN)

    response = client.post(
        "/m3/security-scan",
        json={"assessment_id": "api-invalid-backend-auth", "authorized": True},
        headers={"Authorization": "Bearer incorrect-token"},
    )

    assert response.status_code == 401


def test_api_security_scan_fails_closed_when_backend_token_is_unconfigured(monkeypatch):
    monkeypatch.delenv("M3_SERVICE_TOKEN", raising=False)

    response = client.post(
        "/m3/security-scan",
        json={"assessment_id": "api-unconfigured-backend-auth", "authorized": True},
        headers=AUTH_HEADERS,
    )

    assert response.status_code == 503


def test_api_security_scan_requires_backend_token_before_consent(monkeypatch):
    monkeypatch.setenv("M3_SERVICE_TOKEN", SERVICE_TOKEN)

    response = client.post(
        "/m3/security-scan",
        json={"assessment_id": "api-no-consent-or-auth", "authorized": False},
    )

    assert response.status_code == 401


def test_api_list_testcases():
    """Verify GET /m3/testcases returns full library catalog."""
    response = client.get("/m3/testcases")
    assert response.status_code == 200
    data = response.json()
    assert len(data) >= 19
    assert all("id" in item and "title" in item for item in data)


def test_api_list_testcases_filtered():
    """Verify GET /m3/testcases?category=excessive_agency returns only that category."""
    response = client.get("/m3/testcases?category=excessive_agency")
    assert response.status_code == 200
    data = response.json()
    assert len(data) >= 2
    assert all(item["category"] == "excessive_agency" for item in data)
