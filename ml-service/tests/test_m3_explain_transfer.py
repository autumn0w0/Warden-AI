import base64
from pathlib import Path

import pytest

from app.m2.config import MAX_MODEL_SIZE_BYTES
from app.m3.explain import load_model_from_request
from app.m3.schemas import GlobalExplanationRequest


def test_load_model_from_base64_uses_temp_file_and_cleans_up(monkeypatch, tmp_path):
    monkeypatch.setenv("ALLOW_MODEL_LOAD", "true")
    observed_paths: list[Path] = []

    def fake_safe_load(model_input, filename=""):
        p = Path(model_input)
        observed_paths.append(p)
        assert p.is_file()
        assert filename == "hr_model.joblib"
        return {"loaded": True}

    monkeypatch.setattr("app.m3.explain.safe_load_model", fake_safe_load)

    encoded = base64.b64encode(b"mock-joblib-content").decode("ascii")
    req = GlobalExplanationRequest(
        assessment_id="asmt-1",
        model_base64=encoded,
        model_filename="../nested/hr_model.joblib",
    )

    loaded = load_model_from_request(req)
    assert loaded == {"loaded": True}
    assert len(observed_paths) == 1
    assert not observed_paths[0].exists()
    assert not observed_paths[0].parent.exists()


def test_temp_file_cleaned_up_even_when_loader_fails(monkeypatch):
    monkeypatch.setenv("ALLOW_MODEL_LOAD", "false")
    observed_paths: list[Path] = []

    def failing_loader(model_input, filename=""):
        observed_paths.append(Path(model_input))
        raise PermissionError("ALLOW_MODEL_LOAD disabled")

    monkeypatch.setattr("app.m3.explain.safe_load_model", failing_loader)

    encoded = base64.b64encode(b"mock-joblib-content").decode("ascii")
    req = GlobalExplanationRequest(
        assessment_id="asmt-1",
        model_base64=encoded,
        model_filename="hr_model.joblib",
    )

    with pytest.raises(PermissionError):
        load_model_from_request(req)

    assert len(observed_paths) == 1
    assert not observed_paths[0].exists()


def test_rejects_oversized_and_unsupported_model_payloads():
    oversized_req = GlobalExplanationRequest(
        assessment_id="asmt-1",
        model_base64="A" * ((MAX_MODEL_SIZE_BYTES * 4) // 3 + 128),
        model_filename="model.joblib",
    )
    with pytest.raises(ValueError, match="maximum allowable size"):
        load_model_from_request(oversized_req)

    bad_ext_req = GlobalExplanationRequest(
        assessment_id="asmt-1",
        model_base64=base64.b64encode(b"data").decode("ascii"),
        model_filename="model.exe",
    )
    with pytest.raises(ValueError, match="Unsupported model extension"):
        load_model_from_request(bad_ext_req)


def test_rejects_arbitrary_filesystem_paths():
    traversal_req = GlobalExplanationRequest(
        assessment_id="asmt-1",
        model_path="../../etc/passwd",
    )
    with pytest.raises(ValueError, match="path traversal"):
        load_model_from_request(traversal_req)

    outside_req = GlobalExplanationRequest(
        assessment_id="asmt-1",
        model_path="/etc/passwd",
    )
    with pytest.raises(ValueError, match="outside permitted storage"):
        load_model_from_request(outside_req)
