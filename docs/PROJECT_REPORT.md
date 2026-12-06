# Warden AI: Pre-Deployment AI/ML Risk Auditing and Governance Platform

**Project Report**

---

## 1. Title Page and Project Information

| Field | Details |
|---|---|
| **Project Title** | Warden AI — Pre-Deployment AI/ML Risk Auditing and Governance Platform |
| **Team Members** | Garima Sethi (`25MCAN0293`), Ankita Sharma (`25MCAN0033`) |
| **Institution / Department** | `[Institution / Department — Placeholder]` |
| **Supervisor / Guide** | `[Supervisor Name — Placeholder]` |
| **Academic Year** | `[Academic Year — Placeholder]` |
| **Repository** | `autumn0w0/Warden-AI` (Documentation & Integration Milestone `F3`) |

---

## 2. Abstract

Warden AI is a pre-deployment AI and machine learning (ML) risk auditing platform designed to evaluate tabular ML systems, large language model (LLM) endpoints, and governance documentation before production release. Rather than treating fairness, security, explainability, data quality, and compliance as disconnected manual reviews, Warden AI orchestrates five modular analysis stages (**M1–M5**) across a Next.js TypeScript web application (`web/`), a stateless Python FastAPI ML service (`ml-service/`), and a PostgreSQL persistence layer managed via Prisma ORM.

Every analysis engine emits findings conforming to a shared `Finding` contract across five domains (`data_quality`, `fairness`, `security`, `explainability`, `governance`). A deterministic scoring engine aggregates active findings into a `0–100` risk score (higher indicates greater risk), tracks explicit domain coverage so unassessed domains are never misrepresented as zero risk, ranks prioritised remediation actions, and exports multi-page PDF and JSON audit reports. Subsequent integration (**F1**) and deployment-hardening (**F2**) milestones added a seeded HR Recruitment AI case study, server-derived security consent attribution, Playwright end-to-end tests, Docker containerization, `X-API-Key` and CORS enforcement, private Vercel Blob storage with short-lived HMAC-signed large-model streaming, and Upstash Redis rate limiting.

---

## 3. Introduction and Background

Machine learning classifiers and LLM-powered applications are increasingly used in high-stakes domains such as hiring, credit scoring, and healthcare triage. Regulatory frameworks—including the **EU Artificial Intelligence Act** (Annex III high-risk systems), the **NIST AI Risk Management Framework (AI RMF)**, **ISO/IEC 42001**, the **OWASP Top 10 for LLM Applications**, and **MITRE ATLAS**—require organizations to demonstrate data quality, demographic fairness, adversarial robustness, interpretability, and auditable governance controls prior to deployment.

In practice, engineering and compliance teams often rely on ad-hoc notebooks for bias checks, separate scripts for SHAP explanations, manual spreadsheets for control mapping, and static documents for audit sign-off. Warden AI was built as a unified academic/prototype platform demonstrating how pre-deployment technical checks and governance tracking can be connected through a single typed contract and reproducible workflow.

---

## 4. Problem Statement

Teams preparing AI/ML systems for release face four recurring challenges:
1. **Fragmented Risk Signals:** Data-quality checks, fairness metrics, SHAP feature attributions, LLM security probes, and compliance checklists reside in separate tools with incompatible outputs.
2. **Opaque Risk Aggregation:** Without a deterministic scoring model and explicit coverage tracking, missing checks can be mistaken for low risk.
3. **Unsafe Artifact & Model Handling:** Deserializing untrusted `.pkl`/`.joblib` models executes arbitrary code, and naive browser-to-ML or local-disk architectures break under serverless cloud deployment.
4. **Lack of Audit-Ready Traceability:** Compliance reviewers require repeatable snapshots, finding-level remediation history, and structured PDF/JSON reports rather than ephemeral console output.

---

## 5. Objectives

1. Provide a structured **4-step intake wizard (M1)** with EU AI Act risk-tier suggestions and validated artifact storage (`StorageProvider`).
2. Implement stateless **data quality and group fairness checks (M2)** for tabular datasets and guarded model performance evaluation.
3. Implement **bounded LLM security probing and SHAP explainability (M3)** with explicit opt-in consent, secret redaction, and `ALLOW_MODEL_LOAD` safeguards.
4. Map technical findings and documentation gaps to **governance control catalogs (M4)** with remediation status and evidence tracking.
5. Compute deterministic **`0–100` risk scores (M5)** with coverage visibility, prioritised actions, run-to-run history comparison, and PDF/JSON reporting.
6. Harden **end-to-end integration and deployment readiness (F1–F2)** with containerization, `X-API-Key` service auth, private cloud storage, signed streaming transfer, and fail-closed rate limiting.

---

## 6. Scope and Assumptions

- **Educational / Prototype Scope:** Warden AI is an educational software-engineering project demonstrating pre-deployment AI auditing patterns; it is not a replacement for certified legal compliance audits or enterprise continuous-monitoring platforms.
- **Shared Demo Workspace:** On the current branch, authentication screens (`/login`, `/register`) are presentation-only and all routes resolve to a single shared demo workspace (`web/lib/demoWorkspace.ts`). Individual-user and multi-tenant isolation are out of scope for this release.
- **Stateless ML Service:** `ml-service/` never connects to PostgreSQL directly; `web/` API routes own all database persistence.
- **Offline LLM Mock Mode:** `LLMClient` supports `LLM_MODE=mock|live`, allowing deterministic report narratives without external LLM API keys.

---

## 7. Literature Review and Existing-Solution Comparison

Commercial AI governance, observability, and security platforms address parts of the AI lifecycle at enterprise scale. Warden AI draws conceptual inspiration from five established platforms while remaining a lightweight, pre-deployment academic prototype:

| Platform | Primary Focus (Official Capabilities) | Warden AI Implemented Overlap | Key Differences / Future Work |
|---|---|---|---|
| **Credo AI** | Enterprise AI governance, policy packs, EU AI Act / NIST AI RMF compliance workflows, vendor risk & model registry ([credo.ai](https://credo.ai/)) | Pre-deployment risk-tier suggestion, multi-framework control mapping (EU AI Act, NIST, ISO/IEC 42001), evidence notes, PDF/JSON reports | Credo AI provides multi-tenant enterprise policy workflows, approval gates, and vendor assessments; Warden AI uses a single demo workspace and static rule-based mapping. |
| **Fiddler AI** | Enterprise AI observability, production drift/performance monitoring, fairness dashboards, SHAP XAI, and LLM guardrails ([fiddler.ai](https://www.fiddler.ai/)) | Tabular fairness metrics (demographic parity, equalized odds, Four-Fifths Rule) and global/local SHAP explanations | Fiddler monitors live production traffic continuously and provides inline LLM guardrails; Warden AI is pre-deployment only. |
| **Robust Intelligence (Cisco AI Defense)** | Automated algorithmic red teaming (e.g., TAP), OWASP LLM / MITRE ATLAS mapping, and inline runtime AI Firewall ([cisco.com](https://www.cisco.com/site/us/en/products/security/ai-defense.html)) | Benign, bounded OWASP LLM / MITRE ATLAS probe catalog (`mock_vulnerable` / registered HTTP endpoints) with canary & redaction checks | Robust Intelligence performs adaptive multi-turn algorithmic red teaming and inline runtime firewalling; Warden AI runs fixed YAML probes pre-deployment. |
| **Arize AI (AX / Phoenix)** | End-to-end LLM/agent OpenInference tracing, LLM-as-a-Judge evaluations, golden datasets, and production observability ([arize.com](https://arize.com/)) | Deterministic tabular/LLM audit checks and persisted run-to-run comparison | Arize focuses on OpenTelemetry span tracing, RAG trajectory debugging, and online evals; Warden AI does not trace live agent spans. |
| **IBM watsonx.governance / OpenScale** | End-to-end AI FactSheets, policy gates, multi-cloud governance, and OpenScale runtime fairness, drift, and counterfactual explanations ([ibm.com](https://www.ibm.com/products/watsonx-governance), [OpenScale](https://www.ibm.com/products/openscale)) | Automated `AuditReport` generation, group fairness checks, and local SHAP contributions | IBM provides automated lifecycle FactSheets, counterfactual explanations, and production drift monitors across multi-cloud runtimes; Warden AI covers pre-deployment snapshots. |

---

## 8. Proposed System and Methodology

Warden AI follows a **contract-first modular methodology** defined in `AGENTS.md`:
1. **Shared `Finding` Contract:** Every M2, M3, and M4 analyzer outputs findings with `{ id, assessmentId, module, domain, checkId, title, description, severity, evidence, recommendation, status }`, validated identically by Pydantic v2 (`ml-service/`) and Zod (`web/`).
2. **Asynchronous Long-Running Jobs:** M2 data/fairness analysis and M3 security scanning return `HTTP 202` with a job/scan ID, execute work in Next.js `after()`, and expose polling endpoints (`GET`) so serverless requests do not time out.
3. **Fail-Closed Security Posture:** Model deserialization (`ALLOW_MODEL_LOAD=false`), production `ML_SERVICE_API_KEY`, private Blob storage (`STORAGE_PROVIDER=vercel_blob`), signed model transfers, and Upstash Redis rate limiting all fail closed when required production secrets are absent.

---

## 9. System Architecture

```mermaid
flowchart LR
  Browser["Browser (Next.js UI)"] -->|"HTTPS"| Proxy["Next.js 16 Proxy Rate Limiter (web/proxy.ts)"]
  Proxy -->|"API Routes"| WebAPI["Next.js App Router API (web/app/api/*)"]
  WebAPI -->|"Prisma ORM / SSL"| Postgres["PostgreSQL (Neon / Docker)"]
  WebAPI -->|"Private Blob SDK / Local Disk"| Storage["StorageProvider (Vercel Blob / Local)"]
  WebAPI -->|"Upstash REST"| Redis["Upstash Redis"]
  WebAPI -->|"Server-to-Server HTTPS + X-API-Key + Bearer M3_SERVICE_TOKEN"| ML["Stateless FastAPI ML Service (ml-service/)"]
  ML -->|"Short-lived HMAC + X-API-Key Stream (models > 2.5 MB)"| WebAPI
```

- **Web Layer (`web/`):** Next.js 16 App Router, React 19, TypeScript (strict), Tailwind CSS, Recharts, PDFKit, Zod, Playwright, Vitest.
- **ML Layer (`ml-service/`):** Python 3.11-slim Docker container, FastAPI, Uvicorn, Pydantic v2, pandas, numpy, scikit-learn, SHAP, httpx.
- **Same-Origin Health Check:** `/health` queries `GET /api/health`, which executes `SELECT 1` on PostgreSQL and calls `ml-service` `/health` server-side so internal URLs and `ML_SERVICE_API_KEY` never reach the browser.

---

## 10. Database Design and Important Entities

Defined in `web/prisma/schema.prisma` (20 models total; core auditing entities shown below):

```mermaid
erDiagram
  User ||--o{ AiSystem : owns
  AiSystem ||--o{ Assessment : undergoes
  Assessment ||--o{ Artifact : stores
  Assessment ||--o{ Finding : produces
  Assessment ||--o{ AnalysisJob : tracks_m2
  Assessment ||--o{ SecurityScan : tracks_m3_sec
  SecurityScan ||--o{ SecurityTestResult : records
  Assessment ||--o| ExplainabilityResult : stores_m3_exp
  Assessment ||--o{ ControlAssessment : maps_m4
  Control ||--o{ ControlAssessment : catalog_ref
  ControlAssessment ||--o{ ControlEvidenceNote : documents
  Assessment ||--o{ ScoreSnapshot : snapshots_m5
```

- **`AiSystem` / `Assessment` / `Artifact`:** System metadata, risk tier, scope flags (`runDataRisk`, `runSecurity`, `runGovernance`), status (`draft`, `intake_complete`, `running`, `completed`), and `storageKey` references.
- **`Finding` / `ScoreSnapshot`:** Normalized audit findings and immutable score history snapshots (`overall`, `domains` JSON, `createdAt`).
- **`AnalysisJob` / `SecurityScan` / `SecurityTestResult` / `ExplainabilityResult`:** Module execution states, server-derived `authorizedBy`, OWASP/MITRE probe results, and SHAP importance payloads.
- **`Control` / `ControlAssessment` / `ControlEvidenceNote`:** Seeded regulatory catalogs and per-assessment remediation tracking.
- *(Note: `Account`, `Session`, `VerificationToken`, `UserSettings`, `WorkspaceSettings`, `WorkspaceMember`, `WorkspaceInvitation` also exist in the schema for settings and future auth readiness.)*

---

## 11. End-to-End Workflow

```mermaid
flowchart LR
  S1["1. Register System & Upload Artifacts (/systems/new)"] --> S2["2. FullAssessmentRunner (/systems/[id])"]
  S2 -->|"POST /run/data-risk (202)"| M2["3. Poll M2 Data & Fairness"]
  M2 -->|"completed"| M3["4. Parallel: M3 Explainability + Opt-in M3 Mock Security"]
  M3 -->|"completed"| M4["5. M4 Governance Mapping"]
  M4 -->|"completed"| M5["6. POST /score -> PATCH completed"]
  M5 --> R["7. Dashboard, Priority Actions, History & PDF Report"]
```

1. If any module fails or times out, `FullAssessmentRunner` halts immediately, displays an accessible `ErrorToast` with a `Retry` button, and never marks the assessment `completed`.
2. `M3 Mock Security` executes only when the user explicitly checks **Authorize controlled mock security scan (`mock_vulnerable` target only)**.

---

## 12. Module-Wise Implementation (M1–M5)

| Module | Key Files | Implemented Capabilities |
|---|---|---|
| **M1: Intake & Registration** | `web/app/systems/new/page.tsx`, `web/app/api/systems/route.ts`, `web/lib/storage.ts`, `web/app/api/artifacts/[id]/route.ts` | 4-step wizard, EU AI Act risk-tier helper, multipart file validation, `LocalStorageProvider` & private `VercelBlobStorageProvider`, authenticated private download streaming (`?download=1`, `Cache-Control: private, no-store`). |
| **M2: Data & Model Risk** | `ml-service/app/m2/*.py`, `web/app/api/assessments/[id]/run/data-risk/route.ts`, `web/components/m2/DataRiskPanel.tsx` | Missing values, duplicates, constant columns, outliers (IQR), high cardinality, mixed types, class imbalance, sensitive-attribute correlations, demographic parity / equalized odds / Four-Fifths Rule, and `ALLOW_MODEL_LOAD`-guarded performance evaluation. |
| **M3: Security & Explainability** | `ml-service/app/m3/*.py`, `web/app/api/assessments/[id]/run/security/route.ts`, `.../explainability/route.ts`, `web/lib/m3-analysis.ts` | Bounded OWASP LLM / MITRE ATLAS probes (`M3_SERVICE_TOKEN` + server-derived `authorizedBy` via `getDemoAuditActor`), secret redaction, global & local SHAP (`EXP-001`–`EXP-005`), and small/large model byte transfer. |
| **M4: Governance Mapping** | `web/data/controls/*.json`, `web/lib/mapping/*.ts`, `web/app/api/assessments/[id]/run/governance/route.ts`, `web/components/m4/GovernancePanel.tsx` | Static control catalogs (EU AI Act, NIST AI RMF, ISO/IEC 42001, OWASP LLM, MITRE ATLAS), deterministic finding-to-control mapping, `.md`/`.txt` documentation section analyzer, and control status/evidence tracking. |
| **M5: Scoring, Dashboard & Reporting** | `web/lib/scoring/{config,engine,priority,service}.ts`, `web/lib/reporting/*.ts`, `web/components/m5/*.tsx`, `web/app/api/reports/[id]/route.ts` | Deterministic `0–100` scoring, Recharts visualizations, `PriorityActions` with atomic `PATCH` score recalculation, run comparison (`/systems/[id]/history`), and PDFKit multi-page PDF + JSON export (`/assessments/[id]/report`). |

---

## 13. Integration and Deployment Work (F1–F2)

- **F1 (End-to-End Integration):**
  - Updated `web/prisma/seed.js` to idempotently seed `HR Recruitment AI` (`hr-recruitment-assessment`) with `hr_recruitment.csv`, `hr_model.joblib`, `hr_model_card.md`, and `hr_llm_config.json`.
  - Fixed server-derived `authorizedBy` in `POST /api/assessments/[id]/run/security`, added `extractApiErrorMessage` (`web/lib/apiError.ts`) and `ErrorToast`, parallelized M3 in `FullAssessmentRunner`, and added Playwright E2E specs (`web/e2e/hr-assessment.spec.ts`) plus `docs/DEMO.md`.
- **F2 (Production Deployment Infrastructure):**
  - Containerized `ml-service/` (`ml-service/Dockerfile`, `.dockerignore`, `render.yaml`) using `python:3.11-slim`, non-root `appuser`, and `/health` `HEALTHCHECK`.
  - Added `ApiKeyAuthMiddleware` (`X-API-Key` / `ML_SERVICE_API_KEY`, `503` fail-closed in prod) and `CORS_ORIGINS` allowlist in `ml-service/app/security.py` + `ml-service/app/main.py`, wired server-side via `web/lib/mlClient.ts`, and added same-origin `GET /api/health`.
  - Implemented `VercelBlobStorageProvider` (`access: 'private'`, unbuffered `getFileStream`) and short-lived HMAC-signed streaming transfer (`web/lib/artifactTransfer.ts`, `GET /api/internal/artifacts/[id]/transfer`) with `ALLOWED_TRANSFER_ORIGINS` SSRF protection and `TemporaryDirectory` cleanup in `ml-service`.
  - Added Upstash Redis rate limiting (`web/lib/rateLimit.ts`, `web/proxy.ts`) with `expensive` (`10/60s`), `upload` (`20/60s`), `auth` (`10/60s`), and `general` (`60/60s`) policies, failing closed (`503`) in production, and documented deployment/rollback in `docs/DEPLOYMENT.md`.

---

## 14. Risk Scoring Methodology and Formulas

Implemented in `web/lib/scoring/config.ts` and `web/lib/scoring/engine.ts` (`SCORING_CONFIG_VERSION = "1.0.0"`):

- **Severity Points:** `low = 1`, `medium = 3`, `high = 6`, `critical = 10`
- **Status Multipliers:** `open = 1`, `in_progress = 1`, `accepted_risk = 0.5`, `resolved = 0`
- **Domain Weights & Caps:**

| Domain | Weight | Cap |
|---|---:|---:|
| `security` | 25 | 40 |
| `fairness` | 20 | 20 |
| `data_quality` | 20 | 20 |
| `governance` | 20 | 25 |
| `explainability` | 15 | 15 |

- **Formulas:**
  - Finding effective points: $p_f = \text{SEVERITY\_POINTS}[\text{severity}_f] \times \text{STATUS\_MULTIPLIERS}[\text{status}_f]$
  - Assessed domain raw points: $R_d = \sum_{f \in d} p_f$
  - Domain risk: $\text{risk}_d = \min\left(1,\ \frac{R_d}{\text{cap}_d}\right)$
  - Domain contribution: $C_d = \text{round}(\text{weight}_d \times \text{risk}_d)$
  - Overall score: $\text{overall} = \sum_{d \in \text{assessed}} C_d$ (or `null` when zero domains are assessed)
  - Coverage: $\text{coverage} = \frac{\sum_{d \in \text{assessed}} \text{weight}_d}{100}$ (`coveragePercent = Math.round(coverage * 100)`)
- **Risk Bands:** `0–24` Low, `25–49` Medium, `50–74` High, `75–100` Critical, `null` → `not_assessed`. Unassessed domains never default to zero risk.
- **Golden Fixture Note:** The unit test suite (`web/lib/scoring/engine.test.ts` / `m5-dashboard.test.tsx`) includes a deterministic golden fixture yielding **72 (High)**; this is a synthetic test fixture used to verify formula accuracy, **not** a verified live HR assessment result.

---

## 15. Testing Strategy and Verified Test Results

Warden AI uses Vitest + React Testing Library for web unit/integration tests, Playwright for browser E2E checks, TypeScript/ESLint/Next.js build checks, and Ruff + Pytest for `ml-service/`.

| Milestone / Stage | Command / Scope | Observed Result |
|---|---|---|
| **M5 Integration** | Web Vitest suite | **31 test files / 190 tests passed** |
| **F1 Integration** | Web Vitest suite (`npm test`) | **33 test files / 200 tests passed** |
| **F1 Playwright E2E** | `npm run test:e2e` (Edge, no `ml-service`) | **1 passed** (consent & failure guard); **1 blocked/timed out** waiting for `ml-service` |
| **F2 Final** | Web Vitest suite (`npm test`) | **42 test files / 231 tests passed** |
| **F2 Final** | Web TypeScript (`npx tsc --noEmit`) | **Passed** (exit code `0`) |
| **F2 Final** | Web scoped ESLint & Production Build (`npm run build`) | **Passed** (exit code `0`) |
| **F2 Final** | ML Service Ruff (`python -m ruff check app tests`) | **Passed** (`All checks passed!`) |
| **F2 Final** | ML Service non-native Pytest (`test_security_unit.py`, `test_security_middleware.py`, `test_main.py`, `test_m3_targets.py`, `test_m3_runner.py`) | **50 passed** |

> **Accuracy & Environment Notes:** These historical stage counts overlap and must not be summed. On the local Windows validation host, Python tests importing `shap`/`sklearn`/`pandas` were blocked during collection by Windows Application Control (`.pyd` DLL policy), Docker was not installed so container images were not locally built/run, and no live cloud deployment or production database migration was executed.

---

## 16. HR Recruitment Case-Study Walkthrough

The seeded **HR Recruitment AI** (`hr-recruitment-assessment`) example in `web/prisma/seed.js` links four assets from `sample_data/`:
- `hr_recruitment.csv` (`hr-recruitment-dataset`) — 2,000 synthetic candidate records with demographic attributes (`gender`, `age`).
- `hr_model.joblib` (`hr-recruitment-model`) — serialized tabular classifier.
- `hr_model_card.md` (`hr-recruitment-doc`) — model card containing **Intended Use** and **Data Provenance** sections while deliberately omitting limitations, ethical considerations, governance oversight, and monitoring sections to exercise M4 documentation checks.
- `hr_llm_config.json` (`hr-recruitment-llm-config`) — controlled `mock_vulnerable` target configuration for opt-in M3 security probing.

In a live environment with PostgreSQL and `ml-service` running, `FullAssessmentRunner` executes M2 → parallel M3 → M4 → M5 scoring, populates `PriorityActions`, and exports a multi-page PDF report. Because `ml-service` and PostgreSQL were not run end-to-end together on the local validation host, **live HR scores, finding counts, fairness ratios, and model accuracy metrics remain unverified (`TODO: capture in live Docker/cloud validation`)** and are not fabricated here.

---

## 17. Results and Discussion

- **What Works Verified:** All modular contracts, scoring math (including golden fixture `72` High), PDF/JSON report rendering, M4 catalog mapping and documentation gap detection, server-derived security consent, `X-API-Key` + CORS middleware, private Vercel Blob provider logic, signed HMAC streaming transfer, and Upstash Redis fail-closed rate limiting are verified by automated unit/integration tests (`42` web test files / `231` tests; `50` non-native Python tests) and `next build`.
- **What Remains Unverified Live:** Full live HR assessment execution across `web/` + `ml-service/` + PostgreSQL, live Docker image build/healthcheck, and live cloud smoke tests on Vercel/Render/Neon/Upstash.

---

## 18. Limitations

1. **Shared Demo Workspace:** No per-user login or multi-tenant isolation; all API visitors share `demo@wardenai.local`.
2. **Pre-Deployment Only:** No continuous production drift monitoring or inline runtime LLM firewalling.
3. **Rule-Based M3/M4 Checks:** Security probes use a fixed YAML catalog, and documentation analysis uses keyword/phrase matching on `.md`/`.txt` files (not PDF parsing).
4. **Known UI/Catalog Label Mismatch:** `docs/modules/M4_governance.md` notes an exact-string selector mismatch between `ISO/IEC 42001` and catalog records labeled `ISO/IEC 42001:2023`.
5. **Host & Free-Tier Constraints:** `ALLOW_MODEL_LOAD=true` carries pickle deserialization risk for untrusted models; free-tier serverless timeouts and container RAM (512 MB) constrain large SHAP/50 MB transfers.

---

## 19. Future Enhancements

1. **User Authentication & Multi-Tenancy:** Enable NextAuth/OAuth per-user and organization ownership enforcement across all routes.
2. **Additional Regulatory Frameworks & Richer Parsers:** Expand EU AI Act Annex III / ISO 42001 workflows and add PDF/DOCX parsing for model cards.
3. **Continuous Post-Deployment Monitoring:** Add scheduled drift, fairness, and hallucination telemetry alongside pre-deployment audits.
4. **Multi-Modal & Agentic Auditing:** Extend M2/M3 analyzers beyond tabular classifiers and single-turn HTTP LLM probes to RAG pipelines, multi-step agents, and vision models.

---

## 20. Conclusion

Warden AI demonstrates a cohesive, security-conscious architecture for pre-deployment AI/ML risk auditing. By combining a strict `Finding` contract, deterministic coverage-aware scoring, opt-in security probing, governance mapping, and production-hardened deployment abstractions (Docker, `X-API-Key`, private Vercel Blob streaming, and fail-closed rate limiting), the project establishes a solid foundation for academic evaluation and future production hardening.

---

## 21. References

1. [Credo AI](https://credo.ai/) — Enterprise AI Governance Platform (accessed 2026-12-02)
2. [Fiddler AI](https://www.fiddler.ai/) — AI Observability, Explainability, and Fairness Platform (accessed 2026-12-02)
3. [Robust Intelligence](https://www.robustintelligence.com/) / [Cisco AI Defense](https://www.cisco.com/site/us/en/products/security/ai-defense.html) — AI Security & Algorithmic Red Teaming (accessed 2026-12-02)
4. [Arize AI](https://arize.com/) — LLM & ML Observability and Evaluation Platform (accessed 2026-12-02)
5. [IBM watsonx.governance](https://www.ibm.com/products/watsonx-governance) — Enterprise AI Governance (accessed 2026-12-02)
6. [IBM Watson OpenScale](https://www.ibm.com/products/openscale) — AI Model Monitoring & Fairness (accessed 2026-12-02)
7. Internal Project Documentation: [Architecture](ARCHITECTURE.md), [User Guide](USER_GUIDE.md), [Demo Guide](DEMO.md), [Deployment Guide](DEPLOYMENT.md), and Module Guides ([M1](modules/M1_intake.md), [M2](modules/M2_data_model_risk.md), [M3](modules/M3_security_explainability.md), [M4](modules/M4_governance.md), [M5](modules/M5_scoring_dashboard_reporting.md)).
