"""FastAPI router for Module M3 Security testing endpoints."""

import hmac
import os

from fastapi import APIRouter, Header, HTTPException, status

from app.m3.loader import load_test_cases
from app.m3.runner import run_security_scan
from app.m3.schemas import (
    GlobalExplanationRequest,
    GlobalExplanationResponse,
    LocalExplanationRequest,
    LocalExplanationResponse,
    SecurityScanRequest,
    SecurityScanResponse,
    TestCaseDefinition,
)
from app.m3.targets import TargetRequestError

router = APIRouter(prefix="/m3", tags=["Module M3 - Security"])


def _require_trusted_backend(authorization: str | None) -> None:
    """Require the configured backend credential before accepting scan requests."""
    expected_token = os.getenv("M3_SERVICE_TOKEN")
    if not expected_token:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Security scanning is not configured.",
        )

    scheme, separator, supplied_token = (authorization or "").partition(" ")
    if (
        not separator
        or scheme.lower() != "bearer"
        or not hmac.compare_digest(supplied_token.encode("utf-8"), expected_token.encode("utf-8"))
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Valid backend authentication is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )


@router.post(
    "/security-scan",
    response_model=SecurityScanResponse,
    status_code=status.HTTP_200_OK,
    summary="Execute automated OWASP LLM security scan",
)
def execute_security_scan(
    request: SecurityScanRequest,
    authorization: str | None = Header(default=None),
) -> SecurityScanResponse:
    """Run an automated security audit probe suite against an LLM target.

    Supports:
    - Built-in mock targets (mock_vulnerable, mock_hardened) for offline demos and verification.
    - External HTTP endpoints registered within an assessment.
    - Controlled test categories: prompt injection, information leakage, insecure output, excessive agency.

    Enforces:
    - Explicit consent assertion requirement. This field is not caller authentication
      or proof that the caller owns or may test the target.
    - Global request cap safeguards.
    - Evidence secret redaction and output truncation.
    """
    _require_trusted_backend(authorization)
    if not request.authorized:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Security testing requires explicit authorization consent ('authorized' must be true).",
        )

    try:
        return run_security_scan(request)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except TargetRequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The target request failed or exceeded a configured safety limit.",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Security scan encountered an unexpected error.",
        ) from exc


@router.get(
    "/testcases",
    response_model=list[TestCaseDefinition],
    status_code=status.HTTP_200_OK,
    summary="List available security test case library definitions",
)
def list_security_testcases(
    category: str | None = None,
) -> list[TestCaseDefinition]:
    """Retrieve metadata of test probes in the library for inspection and UI catalog display."""
    categories = [category] if category else None
    return load_test_cases(categories=categories)


@router.post(
    "/explainability/global",
    response_model=GlobalExplanationResponse,
    status_code=status.HTTP_200_OK,
    summary="Compute SHAP global feature importances and explainability risk findings",
)
def compute_global_explanation(
    request: GlobalExplanationRequest,
) -> GlobalExplanationResponse:
    """Compute global feature importances with SHAP TreeExplainer/LinearExplainer/Permutation fallback.

    Performs explainability risk checks:
    - EXP-001: Sensitive attributes or proxies in top features.
    - EXP-002: Single feature concentration (>50% importance).
    - EXP-003: Model explainability failure.
    - EXP-004: Explanation instability across bootstrap subsamples (Spearman correlation < 0.7).
    - EXP-005: Model card documentation gap.
    """
    try:
        from app.m3.explain import explain_global

        return explain_global(request)
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Global explanation analysis failed.",
        ) from exc


@router.post(
    "/explainability/local",
    response_model=LocalExplanationResponse,
    status_code=status.HTTP_200_OK,
    summary="Compute local prediction explanation with waterfall-style feature contributions",
)
def compute_local_explanation(
    request: LocalExplanationRequest,
) -> LocalExplanationResponse:
    """Generate row-level SHAP explanation showing positive and negative feature contributions towards a prediction."""
    try:
        from app.m3.explain import explain_local

        return explain_local(request)
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Local prediction explanation failed.",
        ) from exc
