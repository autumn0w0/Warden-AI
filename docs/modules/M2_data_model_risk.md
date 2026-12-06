# Module M2: Data & Model Risk

## 1. Purpose

M2 evaluates tabular dataset quality, class balance, sensitive-attribute exposure, group fairness, and (when the ML service permits trusted model loading) model performance. Findings use the shared `Finding` contract and are persisted by the web API against an assessment.

## 2. Architecture & data flow

```mermaid
sequenceDiagram
    participant UI as Assessment page
    participant API as Next.js M2 API
    participant DB as PostgreSQL
    participant ML as Stateless FastAPI M2
    UI->>API: POST /run/data-risk
    API->>DB: Create AnalysisJob; mark assessment running
    API-->>UI: 202 Accepted + job ID
    Note over API: Next.js after() continues the analysis
    API->>DB: Load assessment artifacts
    API->>ML: Dataset content + target/sensitive columns
    ML-->>API: Findings, domain risks, group metrics
    API->>DB: Replace M2 findings; save risks/metrics; mark completed
    UI->>API: GET /run/data-risk?jobId=...
    API-->>UI: Job status, findings, chart metrics
```

The route stores a PostgreSQL `AnalysisJob` row and uses Next.js `after()` for post-response work; the UI polls the same endpoint until the job finishes. This avoids holding the initial request open while keeping status and chart metrics available after refresh. A database-backed job row is not a distributed queue: deployments must support Next.js `after()` for the configured route duration.

The M2 service remains stateless. The web API reads uploaded artifact bytes through `getStorageProvider()` (`LocalStorageProvider` in development or `VercelBlobStorageProvider` with private Blob access in production) and sends CSV/model bytes to the ML service via `web/lib/mlClient.ts`, which attaches `X-API-Key` (`ML_SERVICE_API_KEY`) strictly server-side. `ml-service` enforces `X-API-Key` middleware and explicit `CORS_ORIGINS` allowlists in production (`ml-service/app/security.py`). Only the web API persists findings and run metrics.

On the Next.js edge/proxy (`web/proxy.ts`), `POST /api/assessments/{assessmentId}/run/data-risk` is governed by the `expensive` rate-limit policy (`10 req / 60 s`), while `GET` status polling uses the `general` policy (`60 req / 60 s`).

## 3. Data model

- `Finding`: persisted with the M2 engine's `id`, `assessmentId`, `module`, `domain`, `checkId`, `title`, `description`, `severity`, `evidence`, `recommendation`, and `status` unchanged.
- `AnalysisJob`: records `queued`, `running`, `completed`, or `failed`, optional target column and error, the data-quality and fairness risk values, and chart metrics.
- The `Assessment` status changes to `running` when a job is queued and to `completed` after successful persistence. Failed jobs return it to `intake_complete`.

An M2 rerun is idempotent: the successful result transaction deletes only that assessment's existing M2 findings and inserts the new M2 findings. Findings from other modules remain unchanged.

## 4. API endpoints

### Start a run

`POST /api/assessments/{assessmentId}/run/data-risk`

Optional JSON body:

```json
{ "targetColumn": "hired" }
```

If omitted, the API attempts to recognize a common outcome/prediction header (`hired`, `approved`, `prediction`, `label`, `target`, etc.).

Successful response (`202 Accepted`):

```json
{
  "data": {
    "jobId": "4b5e28c0-6395-412e-a0cc-3f41d7b121de",
    "status": "queued",
    "statusUrl": "/api/assessments/{assessmentId}/run/data-risk?jobId=4b5e28c0-6395-412e-a0cc-3f41d7b121de"
  }
}
```

An assessment must have M2 enabled and a dataset artifact. Invalid requests return a 4xx response; service, storage, and timeout failures are saved on the job and returned by polling.

### Read results and poll status

`GET /api/assessments/{assessmentId}/run/data-risk` returns the latest job; append `?jobId={jobId}` to poll a specific run. The response includes the job, persisted M2 findings, data-quality/fairness risks, and chart data for selection rates, missing values, and the target-class distribution. It returns `data: null` before the first run.

## 5. Checks and visualizations

- Data quality calls `/m2/data-quality` for missing values, duplicates, constants, outliers, mixed types, cardinality, imbalance, and sensitive/proxy checks.
- Fairness calls `/m2/fairness` when a target/outcome and sensitive attributes are available. The outcome/prediction column is used to calculate group selection rates and the four-fifths rule; the chart's reference line is 80% of the highest group selection rate.
- The dashboard plots missing-value percentages and target class counts, summarizes domain risks on a 0–100 display scale, and provides severity/domain filters. Evidence and recommendations expand per finding.
- If an assessment has a model artifact and outcome column, the route also requests `/m2/model-performance`. Model loading is disabled by default by the ML service; a 403 becomes a visible warning while the data-quality and fairness results are retained.
- Failed service connections, invalid CSV, unreadable artifacts, and timeouts are surfaced as actionable failed-job messages.

## 6. Run & test

From `web/`, apply the Prisma schema (including the new `AnalysisJob` table) and run the web app:

```powershell
npx prisma db push
npm run dev
npm test -- app/api/assessments/[id]/run/data-risk/route.test.ts
npm test
npm run lint
npm run build
```

Run the ML service separately as described in the root [README](../../README.md). Set `ML_SERVICE_URL` to its base URL. Keep `ALLOW_MODEL_LOAD=false` unless model files are trusted and model loading is intentionally enabled.

## 7. Screenshots

The HR example's gender group-selection chart includes the 80% reference line:

![HR example selection rates by gender](./images/m2-data-risk.png)

Open an assessment and choose the **Data & Model Risk** tab to see the live charts and findings table; the HR sample assessment is available at `/results`.

## 8. Limitations

- Fairness analysis depends on a valid outcome/prediction column and sensitive attributes; the API accepts `targetColumn` when automatic header detection is insufficient.
- Group-rate charts use the selected dataset outcome as the decision column. The ML service's optional model-performance endpoint reports model metrics but does not return prediction rows for a separate model-derived group-rate chart.
- Model deserialization remains opt-in because loading pickle/joblib files can execute code.
- The job record is durable, but `after()` is not a replacement for a separately operated queue with retries and worker leases.
