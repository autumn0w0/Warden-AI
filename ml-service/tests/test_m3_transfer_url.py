from pathlib import Path

import httpx
import pytest

from app.m2.config import MAX_MODEL_SIZE_BYTES
from app.m3.explain import load_model_from_request
from app.m3.schemas import GlobalExplanationRequest


class _FakeStreamResponse:
    def __init__(self, status_code: int, chunks: list[bytes]):
        self.status_code = status_code
        self._chunks = chunks

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def iter_bytes(self):
        yield from self._chunks


class _FakeHttpxClient:
    def __init__(self, status_code: int = 200, chunks: list[bytes] | None = None, raise_exc: Exception | None = None):
        self.status_code = status_code
        self.chunks = chunks or []
        self.raise_exc = raise_exc
        self.last_headers: dict[str, str] | None = None

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def stream(self, method: str, url: str, headers: dict[str, str] | None = None):
        self.last_headers = headers
        if self.raise_exc is not None:
            raise self.raise_exc
        return _FakeStreamResponse(self.status_code, self.chunks)


def test_valid_transfer_url_downloads_loads_and_cleans_temp_file(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("ALLOWED_TRANSFER_ORIGINS", "https://wardenai.example.com")
    monkeypatch.setenv("ML_SERVICE_API_KEY", "ml-secret-key")

    fake_client = _FakeHttpxClient(200, [b"chunk1-", b"chunk2"])
    observed_client_kwargs: list[dict] = []

    def _client_factory(**kwargs):
        observed_client_kwargs.append(kwargs)
        return fake_client

    monkeypatch.setattr("app.m3.explain.httpx.Client", _client_factory)

    observed_paths: list[Path] = []

    def fake_safe_load(model_input, filename=""):
        p = Path(model_input)
        observed_paths.append(p)
        assert p.read_bytes() == b"chunk1-chunk2"
        assert filename == "hr_model.joblib"
        return {"loaded": True}

    monkeypatch.setattr("app.m3.explain.safe_load_model", fake_safe_load)

    req = GlobalExplanationRequest(
        assessment_id="asmt-1",
        model_transfer_url="https://wardenai.example.com/api/internal/artifacts/art-1/transfer?assessmentId=asmt-1&exp=9999999999&sig=abc",
        model_filename="hr_model.joblib",
    )
    assert load_model_from_request(req) == {"loaded": True}
    assert observed_client_kwargs[0]["follow_redirects"] is False
    assert fake_client.last_headers == {"X-API-Key": "ml-secret-key"}
    assert len(observed_paths) == 1
    assert not observed_paths[0].exists()
    assert not observed_paths[0].parent.exists()


def test_rejects_disallowed_origin_and_non_https_in_production(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("ALLOWED_TRANSFER_ORIGINS", "https://wardenai.example.com")

    ssrf_req = GlobalExplanationRequest(
        assessment_id="asmt-1",
        model_transfer_url="http://169.254.169.254/latest/meta-data/",
        model_filename="hr_model.joblib",
    )
    with pytest.raises(ValueError, match="HTTPS"):
        load_model_from_request(ssrf_req)

    disallowed_origin = GlobalExplanationRequest(
        assessment_id="asmt-1",
        model_transfer_url="https://evil.example.com/model.joblib",
        model_filename="hr_model.joblib",
    )
    with pytest.raises(ValueError, match="ALLOWED_TRANSFER_ORIGINS"):
        load_model_from_request(disallowed_origin)


def test_rejects_expired_oversized_and_timed_out_transfers(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("ALLOWED_TRANSFER_ORIGINS", "https://wardenai.example.com")

    # Expired / unauthorized status
    monkeypatch.setattr("app.m3.explain.httpx.Client", lambda **kwargs: _FakeHttpxClient(403))
    with pytest.raises(ValueError, match="status 403"):
        load_model_from_request(
            GlobalExplanationRequest(
                assessment_id="asmt-1",
                model_transfer_url="https://wardenai.example.com/api/internal/artifacts/art-1/transfer?exp=1&sig=bad",
                model_filename="hr_model.joblib",
            )
        )

    # Oversized stream (> 50 MB)
    oversized_chunk = b"x" * (MAX_MODEL_SIZE_BYTES + 1)
    monkeypatch.setattr(
        "app.m3.explain.httpx.Client",
        lambda **kwargs: _FakeHttpxClient(200, [oversized_chunk]),
    )
    with pytest.raises(ValueError, match="maximum allowable size"):
        load_model_from_request(
            GlobalExplanationRequest(
                assessment_id="asmt-1",
                model_transfer_url="https://wardenai.example.com/api/internal/artifacts/art-1/transfer?exp=9999999999&sig=ok",
                model_filename="hr_model.joblib",
            )
        )

    # Timeout
    monkeypatch.setattr(
        "app.m3.explain.httpx.Client",
        lambda **kwargs: _FakeHttpxClient(raise_exc=httpx.ReadTimeout("timed out")),
    )
    with pytest.raises(ValueError, match="timed out"):
        load_model_from_request(
            GlobalExplanationRequest(
                assessment_id="asmt-1",
                model_transfer_url="https://wardenai.example.com/api/internal/artifacts/art-1/transfer?exp=9999999999&sig=ok",
                model_filename="hr_model.joblib",
            )
        )
