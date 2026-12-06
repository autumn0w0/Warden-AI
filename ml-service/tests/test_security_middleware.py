from fastapi.testclient import TestClient

from app.main import create_app


def test_app_enforces_api_key_and_preserves_m3_service_token(monkeypatch):
    monkeypatch.setenv("ML_SERVICE_API_KEY", "test-ml-api-key")
    monkeypatch.setenv("M3_SERVICE_TOKEN", "test-m3-token")
    client = TestClient(create_app())

    assert client.get("/health").status_code == 200
    assert client.get("/").status_code == 401
    assert client.get("/", headers={"X-API-Key": "test-ml-api-key"}).status_code == 200

    # Valid X-API-Key reaches M3 router, which still enforces M3_SERVICE_TOKEN independently
    no_m3_token = client.post(
        "/m3/security-scan",
        headers={"X-API-Key": "test-ml-api-key"},
        json={
            "assessmentId": "asmt-1",
            "authorized": True,
            "useMockTarget": True,
            "mockMode": "mock_vulnerable",
        },
    )
    assert no_m3_token.status_code == 401

    with_m3_token = client.post(
        "/m3/security-scan",
        headers={
            "X-API-Key": "test-ml-api-key",
            "Authorization": "Bearer test-m3-token",
        },
        json={
            "assessmentId": "asmt-1",
            "authorized": True,
            "useMockTarget": True,
            "mockMode": "mock_vulnerable",
        },
    )
    assert with_m3_token.status_code == 200
