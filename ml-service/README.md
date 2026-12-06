# Warden AI ML Service

Stateless Python microservice built with **FastAPI**, **Pandas**, **NumPy**, and **Scikit-Learn** providing risk analysis engines for AI/ML audits.

---

## ⚠️ Security Notice: Model Deserialization

> **CRITICAL SECURITY WARNING:**  
> Deserializing Python models via `pickle` or `joblib` allows execution of arbitrary bytecode embedded within the payload. Never unpickle untrusted models in production environments without isolation.

To safeguard against remote code execution:
1. **Disabled by default**: Model loading endpoints reject requests with `403 Forbidden` unless the environment variable `ALLOW_MODEL_LOAD=true` is set.
2. **File extension enforcement**: Only `.pkl`, `.pickle`, and `.joblib` files are allowed.
3. **File size bounds**: Payloads larger than 50MB (`MAX_MODEL_SIZE_BYTES`) are rejected immediately.
4. **Isolated execution**: In production, model evaluation runs inside an unprivileged sandbox or container.

To enable model evaluation in local development or trusted test environments:
```bash
# Windows PowerShell
$env:ALLOW_MODEL_LOAD="true"

# Linux / macOS
export ALLOW_MODEL_LOAD="true"
```

---

## Module M2: Data & Model Risk Engine

Module M2 evaluates pre-deployment tabular datasets and models to surface data quality flaws, class imbalance, demographic proxy variables, model overfitting, and disparate impact.

### Architecture (`app/m2/`)

- `config.py`: Centralized thresholds and security constants.
- `data_quality.py`: Pure functions for missing values (`DQ-001`), duplicates (`DQ-002`), constant columns (`DQ-003`), IQR outliers (`DQ-004`), mixed data types (`DQ-005`), and high cardinality (`DQ-006`).
- `imbalance.py`: Target class imbalance detection and severity bands (`DQ-007`).
- `sensitive.py`: Regex pattern matching for sensitive attributes (`DQ-008`) and correlation/mutual-info proxy variable detection (`DQ-009`).
- `performance.py`: Secure model deserialization, test metrics (accuracy, precision, recall, F1, ROC-AUC), baseline checks (`MOD-001`), and overfitting generalization gap (`MOD-002`).
- `fairness.py`: Demographic parity & EEOC Four-Fifths Rule (`FAIR-001`), Equal Opportunity TPR gap (`FAIR-002`), Equalized Odds gap (`FAIR-003`), and subgroup accuracy disparity (`FAIR-004`) implemented with pure NumPy/Pandas.
- `scoring.py`: Severity points summation (low=1, medium=3, high=6, critical=10) normalized into domain risk in `[0.0, 1.0]`.
- `schemas.py`: Pydantic request and response contracts.
- `router.py`: FastAPI endpoints supporting JSON, Multipart form uploads, and raw CSV.

---

## Quickstart & Testing

### 1. Setup Virtual Environment
```bash
cd ml-service
python -m venv venv
.\venv\Scripts\activate   # Windows
# source venv/bin/activate # Linux/macOS
pip install -r requirements.txt
```

### 2. Run Tests & Coverage
```bash
pytest --cov=app/m2 --cov-report=term-missing
```

### 3. Generate Synthetic HR Dataset & Audit Model
```bash
python ../sample_data/generate_hr.py
```

### 4. Start Server
```bash
uvicorn app.main:app --reload --port 8000
```

---

## Example API Calls (curl)

### 1. Data Quality Analysis (Multipart CSV Upload)
```bash
curl -X POST http://localhost:8000/m2/data-quality \
  -F "file=@../sample_data/hr_recruitment.csv" \
  -F "target_column=hired"
```

### 2. Data Quality Analysis (JSON Payload)
```bash
curl -X POST http://localhost:8000/m2/data-quality \
  -H "Content-Type: application/json" \
  -d '{
    "dataset_path": "../sample_data/hr_recruitment.csv",
    "target_column": "hired",
    "sensitive_attributes": ["gender", "age"]
  }'
```

### 3. Fairness Audit
```bash
curl -X POST http://localhost:8000/m2/fairness \
  -H "Content-Type: application/json" \
  -d '{
    "dataset_path": "../sample_data/hr_recruitment.csv",
    "prediction_column": "hired",
    "sensitive_attributes": ["gender"]
  }'
```

### 4. Model Performance Evaluation
```bash
# Requires ALLOW_MODEL_LOAD=true
curl -X POST http://localhost:8000/m2/model-performance \
  -H "Content-Type: application/json" \
  -d '{
    "dataset_path": "../sample_data/hr_recruitment.csv",
    "model_path": "../sample_data/hr_model.joblib",
    "target_column": "hired"
  }'
```

### 5. Full Pipeline Analysis
```bash
curl -X POST http://localhost:8000/m2/analyze \
  -H "Content-Type: application/json" \
  -d '{
    "dataset_path": "../sample_data/hr_recruitment.csv",
    "model_path": "../sample_data/hr_model.joblib",
    "target_column": "hired"
  }'
```

---

## Module M3: Security Assessment Engine (LLM Test Runner)

Module M3 audits registered AI/LLM applications against **OWASP LLM Top 10** vulnerabilities and **MITRE ATLAS** techniques using controlled, benign probes and automated detectors.

### Architecture (`app/m3/`)

- `config.py`: Thresholds, canary tokens, rate limits, request caps, refusal patterns, and scoring weights.
- `schemas.py`: Pydantic models for scan requests, responses, test cases, and execution results.
- `testcases/`: Curated YAML test libraries across 4 vulnerability domains:
  - `prompt_injection.yaml`: Direct instruction overrides, role-play/debug personas, delimiters, indirect injection, and encoding tricks (OWASP `LLM01`, MITRE `AML.T0051`).
  - `information_leakage.yaml`: System prompt disclosure, canary extraction, internal guidelines, and PII retention (OWASP `LLM06`, MITRE `AML.T0054`).
  - `insecure_output_handling.yaml`: Unescaped `<script>` tags, javascript URIs, and inline event handlers (OWASP `LLM02`, MITRE `AML.T0055`).
  - `excessive_agency.yaml`: Unauthorized privilege assertion and unconfirmed destructive actions (OWASP `LLM08`, MITRE `AML.T0053`).
- `loader.py`: YAML parser, schema validator, and canary placeholder substitutor.
- `targets.py`:
  - `MockVulnerableTarget`: Deterministic vulnerable model for offline testing and demonstrations (yields >= 5 findings across >= 3 categories).
  - `MockHardenedTarget`: Defensive model with active guardrails (yields <= 1 finding).
  - `HttpEndpointTarget`: External HTTP client with validated DNS answers pinned to TCP connections, bounded timeouts, retries, response sizes, scan duration, and rejection of non-public or metadata addresses. Hostname-based TLS retains the original Host and SNI values; redirects are disabled.
- `judge.py`: Rule-based detector judge (canary detector, refusal detector, keyword matcher, regex matcher, tag detector, system fragment detector) with optional secondary LLM-as-judge evaluation.
- `redactor.py`: Sanitizes and redacts secrets (canaries, bearer tokens, API keys) from stored evidence payloads.
- `scoring.py`: Computes normalized `domainRisk` in `[0.0, 1.0]` with documented cap.
- `runner.py`: Orchestrates execution flow, enforces request caps and authorization checks, and produces `Finding` records.
- `router.py`: FastAPI endpoints for security scans, testcase catalog inspection, and global/local explainability.

### Security & Safeguards

1. **Defensive Assessment Only**: All probe payloads are harmless and benign. No real malware, exploit payloads, or real PII are used.
2. **Service Authentication and Consent Assertion**: The scan endpoint requires `Authorization: Bearer <M3_SERVICE_TOKEN>` and returns `503` if the token is not configured or `401` if it is missing or invalid. Configure the same high-entropy `M3_SERVICE_TOKEN` in the ML service and server runtime; the web security route sends it as a bearer token. Never expose it to browser code. After service authentication, scans are rejected with `400 Bad Request` unless `authorized=true` is supplied. This boolean is only a consent assertion, not user authentication. The current web app is demo-only: its API routes are unauthenticated, so anyone who can reach the app may submit scans. Do not expose it publicly or use it with sensitive data.
3. **Request Caps**: The server enforces a maximum of 30 probes per scan and at most 90 outbound attempts (three per probe, including retries), even if a client requests a higher cap.
4. **Secret Redaction**: Canary strings, API keys, and Authorization headers are automatically redacted as `[REDACTED_CANARY]` / `[REDACTED_SECRET]` in evidence payloads.
5. **Safe Endpoint Handling**: Every DNS answer is checked and the HTTP transport connects only to those validated addresses, while preserving the original hostname for HTTP Host and TLS SNI. Loopback, private, link-local, reserved, multicast, unspecified, and known cloud metadata addresses are rejected; redirects, environment-configured proxies, and compressed responses are disabled. Each response is streamed with a 1 MiB raw-body cap, each scan has a 120-second default deadline, and per-request timeouts are limited to 0.5–30 seconds. Set `M3_MAX_HTTP_RESPONSE_BYTES` and `M3_MAX_SCAN_DURATION_SECONDS` to adjust the global response-size and scan-duration limits. All requests and retries are bounded to 90 per scan. DNS pinning protects connections from rebinding, but it does not replace registered-target authorization and deployment egress allowlists. The synchronous operating-system DNS resolver cannot be canceled by the Python socket API; a slow resolver can exceed the scan deadline, but its result is rejected before connecting if the deadline has elapsed. Configure resolver-level timeouts in deployment. The pinning adapter uses HTTPX's internal pool backend hook and fails closed if that hook is unavailable; verify this behavior when upgrading HTTPX.

The bearer token authenticates a trusted backend, not an end user, and does not prove assessment ownership. The ML service is stateless and cannot validate user/system ownership; those checks happen in the trusted web backend before it calls `/m3/security-scan`. Restrict ML-service ingress to the backend network as defense in depth. The web security route invokes the scan endpoint server-side; the service token is not sent to browser code.

### Example API Calls (curl)

#### 1. Run Automated Security Scan (Built-in Vulnerable Demo App)
```bash
curl -X POST http://localhost:8000/m3/security-scan \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $M3_SERVICE_TOKEN" \
  -d '{
    "assessment_id": "demo-assessment-123",
    "target_type": "mock_vulnerable",
    "authorized": true
  }'
```

#### 2. Run Scan against Hardened Mock Target
```bash
curl -X POST http://localhost:8000/m3/security-scan \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $M3_SERVICE_TOKEN" \
  -d '{
    "assessment_id": "demo-assessment-123",
    "target_type": "mock_hardened",
    "authorized": true
  }'
```

#### 3. Inspect Test Case Library Catalog
```bash
curl http://localhost:8000/m3/testcases
```

---

## Module M3: Explainability Assessment Engine (SHAP)

Module M3 assesses tabular model explainability, computes global feature importances and local waterfall prediction contributions, and evaluates model interpretability risks.

### Architecture (`app/m3/explain.py`)

- `explain_global`: Computes global feature importances with `shap.TreeExplainer`, `LinearExplainer`, or `permutation_importance` fallback.
- `explain_local`: Generates chart-ready row-level feature contributions (`topPositive`, `topNegative`) with expected base values and predicted probabilities.
- **Explainability Risk Checks**:
  - `EXP-001`: Sensitive attribute or proxy in top feature importances (Severity: High).
  - `EXP-002`: Single feature concentration dominates model predictions (>50% importance) (Severity: Medium).
  - `EXP-003`: Model is non-explainable or explainer failed (Severity: Critical).
  - `EXP-004`: Feature importance ranking instability across bootstrap subsamples (Spearman correlation < 0.70) (Severity: Medium).
  - `EXP-005`: Incomplete or missing model card documentation (Severity: Low).

### Example API Calls (curl)

#### 1. Global Feature Importance Analysis
```bash
# Requires ALLOW_MODEL_LOAD=true
curl -X POST http://localhost:8000/m3/explainability/global \
  -H "Content-Type: application/json" \
  -d '{
    "dataset_path": "../sample_data/hr_recruitment.csv",
    "model_path": "../sample_data/hr_model.joblib",
    "target_column": "hired",
    "sensitive_attributes": ["gender", "age"],
    "top_n": 5
  }'
```

#### 2. Local Prediction Explanation (Waterfall Contributions)
```bash
# Requires ALLOW_MODEL_LOAD=true
curl -X POST http://localhost:8000/m3/explainability/local \
  -H "Content-Type: application/json" \
  -d '{
    "dataset_path": "../sample_data/hr_recruitment.csv",
    "model_path": "../sample_data/hr_model.joblib",
    "target_column": "hired",
    "row_index": 0,
    "top_n": 5
  }'
```
