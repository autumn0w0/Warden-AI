# Module M5: Scoring, Dashboard & Reporting

> Status: completed. Covers Issues `#15` (M5-A), `#16` (M5-B), `#17` (M5-C), and `#18` (M5-D).

## 1. Purpose

Module 5 aggregates findings and module-completion evidence from M1–M4 into:

1. **Deterministic Risk Scoring (M5-A):** Domain-level contributions and an overall `0–100` AI risk score (higher = riskier), persisted as immutable `ScoreSnapshot` history records.
2. **Risk Dashboards & Orchestration (M5-B):** Portfolio overview (`/`), per-system assessment overview (`/systems/[id]`) with Recharts visualizations, prioritised unresolved actions, and an orchestrated full-assessment runner.
3. **Audit-Ready Reporting & History Comparison (M5-C):** Grounded executive summaries via `LLMClient`, multi-page PDF and JSON exports (`/api/reports/[id]`, `/assessments/[id]/report`), and per-system assessment history with 2-run finding diffing (`/systems/[id]/history`).

### User Workflow

1. Create or select an AI system and assessment (`/systems/new` or `/systems/[id]`).
2. Run assessment modules (**M2** Data & Fairness, **M3** Explainability and/or explicitly authorized Security Scan, **M4** Governance Mapping) individually or via **Run full assessment**.
3. Compute and persist a score snapshot (`POST /api/assessments/[id]/score`).
4. Review the overall score, risk band, coverage, domain charts, and prioritised actions on `/systems/[id]`; update finding statuses (`PATCH /api/assessments/[id]/findings/[findingId]`) to automatically create updated snapshots.
5. Compare runs on `/systems/[id]/history` (`GET /api/systems/[id]/history`).
6. View, regenerate, print, or export the audit report on `/assessments/[id]/report` (`GET`/`POST /api/reports/[id]`).

---

## 2. Architecture & Data Flow

### Score Computation & Finding Remediation Pipeline

```mermaid
flowchart TD
  M2["M2 AnalysisJob (completed + risk floats)"] --> Evidence["determineAssessedDomains()"]
  M3Sec["M3 SecurityScan (completed)"] --> Evidence
  M3Exp["M3 ExplainabilityResult (present)"] --> Evidence
  M4["M4 ControlAssessment (rows > 0)"] --> Evidence
  Findings["Assessment Findings (open/in_progress/accepted_risk/resolved)"] --> Engine["computeAssessmentScore()"]
  Evidence --> Engine
  Engine --> Snapshot["Persist new ScoreSnapshot (domains JSON)"]
  Patch["PATCH /api/assessments/[id]/findings/[findingId]"] -->|"Atomic Prisma $transaction"| Engine
```

### Full Assessment Orchestration (`FullAssessmentRunner.tsx`)

```mermaid
flowchart LR
  Start["Click Run full assessment"] --> M2Post["POST /run/data-risk (202 jobId)"]
  M2Post --> M2Poll["Poll GET /run/data-risk?jobId=..."]
  M2Poll -->|"queued / running"| M2Poll
  M2Poll -->|"failed / timeout"| Abort["Stop & show error (no M4/Score)"]
  M2Poll -->|"completed"| M3Par["Parallel: POST /run/explainability + opt-in POST /run/security (poll)"]
  M3Par --> M4Gov["POST /run/governance (M4 Governance)"]
  M4Gov --> ScorePost["POST /score (M5 Risk Score) -> PATCH completed"]
```

> **Note:** `FullAssessmentRunner` includes an explicit opt-in checkbox (`Authorize controlled mock security scan (mock_vulnerable target only)`). When checked, it runs `M3 Explainability` and `M3 Mock Security` (with server-derived `authorizedBy`) in parallel (`Promise.all`), displays a `progressbar` and dismissible `ErrorToast` with `Retry` on failure, and marks the assessment `completed` via `PATCH /api/assessments/[id]`. When unchecked, `M3 Mock Security` is skipped and `security` remains `not_assessed`.

### Report Generation & History Comparison Flow

```mermaid
flowchart LR
  Load["Load completed Assessment + Scores + Findings + Controls + Module results"] --> Builder["buildAuditReport()"]
  Builder --> LLM["LLMClient (LLM_MODE=mock|live, grounded prompt)"]
  LLM --> Out["Typed AuditReport JSON / Multi-page PDF / Print HTML"]
  Runs["Two Assessments for Same AiSystem"] --> Compare["compareAssessments()"]
  Compare --> Diff["Resolved / New / Persisting Findings + scoreDelta"]
```

---

## 3. Data Model

M5 reuses the existing Prisma models in `web/prisma/schema.prisma` without requiring additional migrations:

- **`ScoreSnapshot`**:
  - `id` (`uuid`), `assessmentId` (`uuid`), `overall` (`Float`, stored as `0` when `band === 'not_assessed'`), `createdAt` (`DateTime`).
  - `domains` (`Json`): Stores `{ overall, band, coverage, coveragePercent, assessedDomains, notAssessedDomains, domains, topContributors, configVersion }`.
  - Every `POST /score` or status-changing `PATCH /findings/[findingId]` appends a new `ScoreSnapshot` row; prior snapshots are never overwritten.
- **`Finding`**:
  - `severity`: `'low' | 'medium' | 'high' | 'critical'`
  - `status`: `'open' | 'in_progress' | 'resolved' | 'accepted_risk'`
  - `domain`: `'security' | 'fairness' | 'data_quality' | 'governance' | 'explainability'`
- **Assessed-Domain Completion Evidence** (`computeScoreFromDb` in `web/lib/scoring/service.ts`):
  - `data_quality`: at least one `AnalysisJob` with `status === 'completed'` and non-null `dataQualityRisk`.
  - `fairness`: at least one `AnalysisJob` with `status === 'completed'` and non-null `fairnessRisk`.
  - `security`: at least one `SecurityScan` with `status === 'completed'`.
  - `explainability`: non-null `ExplainabilityResult` record.
  - `governance`: at least one `ControlAssessment` row (`Assessment.runGovernance` alone is **not** treated as assessed).
- **Reports:** Reports are generated on demand by `buildAuditReport()` from persisted assessment, score, finding, and control records rather than stored in a separate `Report` table.

---

## 4. Scoring Methodology (`web/lib/scoring/`)

All constants live in `web/lib/scoring/config.ts` (`SCORING_CONFIG_VERSION = "1.0.0"`, `applyTierModifier = false`).

### Constants

| Constant | Values |
|---|---|
| **Severity points** | `low = 1`, `medium = 3`, `high = 6`, `critical = 10` |
| **Status multipliers** | `open = 1`, `in_progress = 1`, `accepted_risk = 0.5`, `resolved = 0` |
| **Domain weights (sum = 100)** | `security = 25`, `fairness = 20`, `data_quality = 20`, `governance = 20`, `explainability = 15` |
| **Domain caps** | `data_quality = 20`, `fairness = 20`, `security = 40`, `explainability = 15`, `governance = 25` |
| **Risk bands** | `0–24` Low (`low`), `25–49` Medium (`medium`), `50–74` High (`high`), `75–100` Critical (`critical`), or `not_assessed` when 0 domains are assessed |

### Formulas

For each **assessed** domain $d$:

$$\text{raw}_d = \sum_{f \in \text{findings}_d} \text{severityPoints}(f) \times \text{statusMultiplier}(f)$$

$$\text{risk}_d = \min\left(1,\; \frac{\text{raw}_d}{\text{cap}_d}\right)$$

$$\text{contribution}_d = \text{round}\left(\text{weight}_d \times \text{risk}_d\right)$$

Across all assessed domains $A$:

$$\text{overall} = \sum_{d \in A} \text{contribution}_d \qquad \text{coverage} = \frac{\sum_{d \in A} \text{weight}_d}{100}$$

- Unassessed domains are excluded (`status = 'not_assessed'`, `contribution = null`) and **never** renormalized into assessed domains or counted as zero risk.
- A successfully completed domain with zero findings **is** assessed and contributes `0` risk while adding its weight to `coverage`.
- Duplicate finding IDs are validated via `assertValidFinding` before deduplication; findings belonging to a different `assessmentId` or with invalid `severity`/`status` throw an error.

### Worked Example (`72 / High`)

Verified by the golden test in `web/lib/scoring/engine.test.ts`:

| Domain | Active Findings (Open) | Raw | Cap | Risk | Weight | Rounded Contribution |
|---|---|---:|---:|---:|---:|---:|
| Fairness | 1 critical (10) + 1 medium (3) + 1 low (1) | 14 | 20 | 0.700 | 20 | **14** |
| Security | 2 critical (20) + 1 high (6) + 1 medium (3) | 29 | 40 | 0.725 | 25 | `round(18.125)` = **18** |
| Explainability | 2 high (12) | 12 | 15 | 0.800 | 15 | **12** |
| Governance | 2 critical (20) | 20 | 25 | 0.800 | 20 | **16** |
| Data Quality | 2 high (12) | 12 | 20 | 0.600 | 20 | **12** |
| **Total** | **13 findings** | — | — | — | **100** | **72 (High)** |

### Sensitivity Example ("What if we resolve 2 high findings?")

- Resolving the **2 `high` findings in Data Quality** (`12` pts → `0` pts) drops Data Quality contribution from `12` to `0`, reducing the overall score from **`72` (High)** to **`60` (High)**.
- Resolving the **2 `high` findings in Explainability** (`12` pts → `0` pts) drops Explainability contribution from `12` to `0`, also reducing the overall score from **`72` (High)** to **`60` (High)**.
- Resolving **2 `high` findings in Fairness** (`14` → `2`, assuming 2 high + 2 low = 14) drops Fairness contribution from `14` to `2`, reducing the overall score from **`72` (High)** to **`60` (High)**.

### HR Demo Assessment Note

In `web/lib/store.ts`, the seeded HR example (`sys-hr-recruitment-01` / `asmt-hr-01`) starts at `intake_complete` with `hr_recruitment.csv` and `hr_model.joblib`, **zero** pre-seeded findings, and **zero** score snapshots. Its score is never hardcoded to `72`; it is computed from actual persisted M2, M3, and M4 results once executed. Because `sys-hr-recruitment-01` has no `llmConfig`, `security` remains `not_assessed` unless a mock security scan is explicitly authorized.

---

## 5. API Endpoints

All endpoints use `getDemoUser()` and `demoAssessmentAccess()` / `demoSystemAccess()` from `web/lib/demoWorkspace.ts` (never trusting client-supplied user IDs).

### `GET /api/assessments/[id]/score`
Returns the latest `ScoreSnapshot` and full snapshot history ordered newest-first.

```json
{
  "data": {
    "latest": {
      "id": "snap-1",
      "assessmentId": "asmt-hr-01",
      "overall": 72,
      "band": "high",
      "coverage": 1,
      "coveragePercent": 100,
      "assessedDomains": ["security", "fairness", "data_quality", "governance", "explainability"],
      "notAssessedDomains": [],
      "configVersion": "1.0.0",
      "createdAt": "2026-12-02T12:00:00.000Z"
    },
    "history": []
  }
}
```

### `POST /api/assessments/[id]/score`
Computes the current score from persisted completion evidence and findings, appends a new `ScoreSnapshot`, and returns `201`.

### `PATCH /api/assessments/[id]/findings/[findingId]`
Updates a finding's status (`open | in_progress | resolved | accepted_risk`).
- If the finding belongs to a different assessment, returns `404`.
- If the status is unchanged, returns `200` with `{ data: existing, score: null }` without creating a redundant snapshot.
- If the status changed, updates the finding and persists a new `ScoreSnapshot` atomically inside `prisma.$transaction`, returning `{ data: updated, score: snapshot }`.

### `GET /api/reports` & `GET / POST /api/reports/[id]`
- `GET /api/reports`: lists completed assessments for the workspace.
- `GET /api/reports/[id]?format=json|pdf`: validates `id` (`400` if invalid, `404` if missing, `409` if assessment is not `completed`) and returns either the typed `AuditReport` JSON or a multi-page `%PDF-1.4` attachment containing all 9 sections (title/metadata, executive summary, overall score & coverage, domain breakdown, module results, prioritised actions, findings by severity with evidence, governance control mappings, score history, and legal disclaimer).
- `POST /api/reports/[id]`: regenerates the report on demand and returns `{ data: AuditReport }`.

### `GET /api/systems/[id]/history`
Lists all assessments for system `[id]` with latest score, band, finding counts, and score delta vs the prior run.
- Optional query `?compareBase=<id>&compareTarget=<id>` returns `comparison` (`resolvedFindings`, `newFindings`, `persistingFindings`, `scoreDelta`) via `compareAssessments()`, rejecting IDs that do not belong to `[id]` (`404`).

---

## 6. Dashboard, Reporting & History UI

- **Global Dashboard (`/` — `web/app/page.tsx`):** Displays portfolio metrics, score band summary & filter pills (`All`, `Critical`, `High`, `Medium`, `Low`, `Not assessed`), sort control (`Last assessed`, `Highest risk score`, `System name`), and recent audits with score band badges.
- **System Overview (`/systems/[id]` — `web/app/systems/[id]/page.tsx`):**
  - `RiskScoreCard`: dark maroon card with score (`X / 100` or `—`), band badge, coverage %, and per-domain `Assessed` / `Not assessed` status.
  - `FullAssessmentRunner`: polls async `202` M2 jobs (`GET /run/data-risk?jobId=...`) until `completed`, handles failure/timeout without invoking M4/Score, labels M3 as `M3 Explainability`, and cleans up polling on unmount.
  - `ScoringCharts`: Recharts domain breakdown donut, horizontal domain contributions bar chart, severity distribution & module counts (`M2`/`M3`/`M4`), and `ScoreSnapshot` trend line with delta.
  - `PriorityActions`: unresolved findings ranked by `SEVERITY_POINTS * STATUS_MULTIPLIERS * DOMAIN_WEIGHTS` (excluding `resolved`), with inline status updates and `#finding-${id}` deep links.
- **Report View (`/assessments/[id]/report`):** Print-optimised report (`@media print` / `Print view`), `Download PDF`, `Export JSON`, `Regenerate`, and legal disclaimer.
- **History & Comparison (`/systems/[id]/history`):** Assessment run list with score deltas and side-by-side `Resolved` / `New` / `Persisting` comparison.

---

## 7. How to Run & Test

Environment variables (from `.env.example`):
- `DATABASE_URL`: PostgreSQL connection string
- `ML_SERVICE_URL`: FastAPI ML service URL (default `http://localhost:8000`)
- `LLM_MODE`: `mock` (default, deterministic/offline-safe) or `live`
- `STORAGE_PROVIDER`, `STORAGE_DIR`, `BLOB_READ_WRITE_TOKEN`, `ML_SERVICE_API_KEY`, `ARTIFACT_TRANSFER_SECRET`, `M3_SERVICE_TOKEN`, `ALLOW_MODEL_LOAD`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`: see [.env.example](../../.env.example) and [DEPLOYMENT.md](../DEPLOYMENT.md) for the complete production environment-variable reference.

Run tests and checks from `web/`:

```bash
# Focused M5 tests
npx vitest run lib/scoring/engine.test.ts "app/api/assessments/[id]/score/route.test.ts" "app/api/assessments/[id]/findings/[findingId]/route.test.ts" components/m5/m5-dashboard.test.tsx components/m5/FullAssessmentRunner.test.tsx lib/reporting/reporting.test.ts "app/api/reports/[id]/route.test.ts" "app/api/systems/[id]/history/route.test.ts"

# Full web test suite
npm test

# TypeScript, lint, and production build
npx tsc --noEmit
npm run lint
npm run build
```

---

## 8. Screenshots

> Live UI screenshots are pending local PostgreSQL + `ml-service` runtime capture (`docs/modules/images/m5-*.png` not yet captured in this offline worktree).

---

## 9. Limitations & Future Work

- **Heuristic weights and caps:** Domain weights and caps in `web/lib/scoring/config.ts` are configurable heuristics (`CONFIG_VERSION = "1.0.0"`), not calibrated statistical probabilities.
- **Shared demo workspace:** Active endpoints use `web/lib/demoWorkspace.ts` (see [Demo mode](../demo-mode.md)); do not expose publicly without restoring user authentication.
- **On-demand report generation:** Reports are computed on demand via `buildAuditReport()` rather than persisted in a dedicated `Report` database table.
- **`dbStore` fallback limitations:** `computeAndPersistMemoryScore` marks `governance` as `not_assessed` because `dbStore` does not persist M4 `ControlAssessment` rows; `PATCH /api/assessments/[id]/findings/[findingId]` returns `503` when PostgreSQL is unavailable.
- **Security scan authorization:** `FullAssessmentRunner` never runs `POST /run/security` unless the user explicitly checks the mock-target consent box (or triggers a scan on the **Security & Explainability** tab).
