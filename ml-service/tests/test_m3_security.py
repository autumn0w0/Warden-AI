"""Regression tests integrating the security scan with the established M3 contracts."""

import sys
from types import ModuleType

import pytest
from fastapi import HTTPException

from app.m3 import router as m3_router
from app.m3.config import MAX_REQUEST_CAP
from app.m3.runner import run_security_scan
from app.m3.schemas import (
    GlobalExplanationRequest,
    LocalExplanationRequest,
    SecurityScanRequest,
    SecurityScanResponse,
)
from app.m3.targets import TargetRequestError


def test_security_scan_uses_existing_request_and_response_contract():
    """Keep the Issue #8 request and response shape while exercising the scanner."""
    request = SecurityScanRequest(
        assessment_id="security-contract-assessment",
        target_type="mock_vulnerable",
        authorized=True,
        rate_limit_delay=0,
    )

    response = run_security_scan(request)

    assert isinstance(response, SecurityScanResponse)
    assert response.assessmentId == "security-contract-assessment"
    assert len(response.testResults) >= 19
    assert response.summary["targetType"] == "mock_vulnerable"
    assert response.summary["failedTests"] == len(response.findings)
    assert all(finding.module == "M3" for finding in response.findings)


def test_consent_defaults_to_required_and_is_not_authentication():
    """An omitted consent assertion must not silently authorize a scan."""
    request = SecurityScanRequest(
        assessment_id="consent-required",
        target_type="mock_vulnerable",
        rate_limit_delay=0,
    )

    assert request.authorized is False
    with pytest.raises(ValueError, match="authorization consent"):
        run_security_scan(request)
    assert "does not authenticate" in SecurityScanRequest.model_fields["authorized"].description


def test_global_probe_cap_cannot_be_raised_by_request(monkeypatch):
    """Keep the PR's bounded-probe safeguard enforced server-side."""
    from app.m3 import runner

    testcase = runner.load_test_cases()[0]
    monkeypatch.setattr(
        runner,
        "load_test_cases",
        lambda **_kwargs: [
            testcase.model_copy(update={"id": f"{testcase.id}-{index}"})
            for index in range(MAX_REQUEST_CAP + 5)
        ],
    )
    request = SecurityScanRequest(
        assessment_id="capped-security-scan",
        target_type="mock_hardened",
        authorized=True,
        request_cap=MAX_REQUEST_CAP + 100,
        rate_limit_delay=0,
    )

    response = run_security_scan(request)

    assert len(response.testResults) == MAX_REQUEST_CAP


def test_unknown_category_is_rejected():
    """Do not silently treat an invalid category filter as a successful empty scan."""
    request = SecurityScanRequest(
        assessment_id="invalid-category",
        target_type="mock_hardened",
        authorized=True,
        selected_categories=["unknown_category"],
        rate_limit_delay=0,
    )

    with pytest.raises(ValueError, match="Unsupported categories"):
        run_security_scan(request)


@pytest.mark.parametrize(
    ("handler", "request_data"),
    [
        ("compute_global_explanation", GlobalExplanationRequest()),
        ("compute_local_explanation", LocalExplanationRequest()),
    ],
)
def test_explainability_errors_do_not_expose_exception_details(monkeypatch, handler, request_data):
    """Keep internal file paths and model errors out of explainability API responses."""
    fake_explain = ModuleType("app.m3.explain")

    def fail(_request):
        raise RuntimeError("sensitive model path and internal exception")

    fake_explain.explain_global = fail
    fake_explain.explain_local = fail
    monkeypatch.setitem(sys.modules, "app.m3.explain", fake_explain)

    with pytest.raises(HTTPException) as error:
        getattr(m3_router, handler)(request_data)

    assert error.value.status_code == 500
    assert "sensitive" not in error.value.detail


def test_scan_handler_rejects_missing_consent_without_authenticating_caller(monkeypatch):
    """Keep consent gating explicit while leaving identity to the trusted caller."""
    monkeypatch.setenv("M3_SERVICE_TOKEN", "test-m3-service-token")
    request = SecurityScanRequest(
        assessment_id="handler-consent-required",
        target_type="mock_vulnerable",
    )

    with pytest.raises(HTTPException) as error:
        m3_router.execute_security_scan(
            request,
            authorization="Bearer test-m3-service-token",
        )

    assert error.value.status_code == 400
    assert "authorization consent" in error.value.detail.lower()


@pytest.mark.parametrize(
    ("configured_token", "authorization", "expected_status"),
    [
        ("test-m3-service-token", None, 401),
        ("test-m3-service-token", "Bearer incorrect-token", 401),
        (None, "Bearer test-m3-service-token", 503),
    ],
)
def test_scan_handler_rejects_untrusted_or_unconfigured_backend(
    monkeypatch, configured_token, authorization, expected_status
):
    if configured_token is None:
        monkeypatch.delenv("M3_SERVICE_TOKEN", raising=False)
    else:
        monkeypatch.setenv("M3_SERVICE_TOKEN", configured_token)
    request = SecurityScanRequest(
        assessment_id="backend-auth-required",
        target_type="mock_vulnerable",
        authorized=True,
    )

    with pytest.raises(HTTPException) as error:
        m3_router.execute_security_scan(request, authorization=authorization)

    assert error.value.status_code == expected_status


def test_scan_handler_accepts_configured_backend_token(monkeypatch):
    from app.m3 import router as router_module

    monkeypatch.setenv("M3_SERVICE_TOKEN", "test-m3-service-token")
    request = SecurityScanRequest(
        assessment_id="backend-authenticated",
        target_type="mock_vulnerable",
        authorized=True,
    )
    expected = SecurityScanResponse(
        assessmentId=request.assessment_id,
        findings=[],
        domainRisk=0,
        testResults=[],
        summary={},
    )
    monkeypatch.setattr(router_module, "run_security_scan", lambda _request: expected)

    assert (
        router_module.execute_security_scan(
            request,
            authorization="Bearer test-m3-service-token",
        )
        is expected
    )


def test_scan_handler_returns_safe_gateway_error(monkeypatch):
    """Do not expose underlying target exceptions through the API response."""
    monkeypatch.setenv("M3_SERVICE_TOKEN", "test-m3-service-token")

    def fail_scan(_request):
        raise TargetRequestError("Bearer sensitive-token")

    monkeypatch.setattr(m3_router, "run_security_scan", fail_scan)
    request = SecurityScanRequest(
        assessment_id="handler-target-error",
        target_type="mock_vulnerable",
        authorized=True,
    )

    with pytest.raises(HTTPException) as error:
        m3_router.execute_security_scan(
            request,
            authorization="Bearer test-m3-service-token",
        )

    assert error.value.status_code == 502
    assert error.value.detail == (
        "The target request failed or exceeded a configured safety limit."
    )
    assert "sensitive-token" not in error.value.detail


def test_scan_handler_preserves_existing_testcase_catalog():
    """Keep the M3 testcase catalog endpoint alongside the integrated scanner."""
    testcases = m3_router.list_security_testcases()

    assert len(testcases) >= 19
    assert all(testcase.id.startswith("SEC-") for testcase in testcases)
