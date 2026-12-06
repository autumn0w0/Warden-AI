# Warden AI User Guide

This step-by-step guide explains how to register an AI system, upload artifacts, run pre-deployment audits across Modules **M1–M5**, and export an audit-ready PDF report.

> **Important Workspace Notice:** Warden AI currently uses a single shared demo workspace (`web/lib/demoWorkspace.ts`). The `/login` and `/register` screens are presentation-only and do not isolate accounts. Do not upload private, regulated, or production-sensitive data to a shared instance.

---

## 1. Starting & Accessing the Application

### Local Development
1. Start PostgreSQL (`docker compose up -d db`), the FastAPI ML service (`uvicorn app.main:app --reload` in `ml-service/`), and the Next.js web app (`npm run dev` in `web/`).
2. Open `http://localhost:3000`.
3. Visit `http://localhost:3000/health` to confirm both **ML Service (FastAPI)** and **Database (PostgreSQL)** report `Online` (checked server-side via `/api/health`).

### Production Deployment
For Vercel + Neon + Vercel Blob + Upstash Redis + Render setup, see [DEPLOYMENT.md](DEPLOYMENT.md).

---

## 2. Creating or Selecting a System (M1)

1. Open **Systems** (`/systems`) from the sidebar (**History** or **Dashboard**).
   - If you ran `npx prisma db seed`, **HR Recruitment AI** appears ready to inspect.
2. To register a new system, click **+ New audit** (`/systems/new`) and complete the 4-step wizard:
   - **Step 1 – System Details:** Enter system name, description, purpose, intended use, and owner. (You can click **Prefill HR AI Demo** to populate sample metadata.)
   - **Step 2 – Model & Risk:** Choose model architecture (`tabular_classifier`, `tabular_regressor`, `llm_app`, `rag`, `agent`, or `other`), enter domain context (e.g., `hiring`), select protected attributes (`gender`, `age`, etc.), and review or override the suggested EU AI Act risk tier.
   - **Step 3 – Artifacts / Config:**
     - *Tabular models:* Upload a `.csv` dataset (required), optional trained model (`.joblib`, `.pkl`, `.onnx`), and documentation (`.pdf`, `.md`, `.txt`). Sample files are available in `sample_data/`.
     - *LLM / RAG / Agent apps:* Provide the target endpoint URL, optional authorization header, system prompt, and documentation.
   - **Step 4 – Review & Scope:** Select which modules to enable (**M2 Data & Model Risk**, **M3 Security & Explainability**, **M4 Governance Mapping**) and click **Create Assessment & Register**.

---

## 3. Running the Full Assessment (M2–M5)

On `/systems/[id]`, the **Overview** tab displays the **Full Assessment Runner**:

1. **Optional Security Consent:** To include the controlled mock LLM security probe (`mock_vulnerable` target), check **Authorize controlled mock security scan (`mock_vulnerable` target only)**. Without this checkbox, M3 security scanning is skipped and `security` stays marked **Not assessed**.
2. Click **Run full assessment**.
3. Track live progress in the progress bar and step pills:
   - **M2 Data & Fairness:** Starts an asynchronous job (`202 Accepted`) and polls until `completed`.
   - **M3 Explainability & M3 Mock Security:** Runs explainability and (if consented) the mock security scan in parallel.
   - **M4 Governance Mapping:** Maps findings to framework controls and checks uploaded documentation.
   - **M5 Risk Score & Complete:** Computes and persists a `ScoreSnapshot`, then marks the assessment `completed`.
4. If any step fails or times out, execution halts immediately, an error alert appears with a **Retry** button, and the assessment is **not** marked `completed`.

---

## 4. Reading Scores, Coverage, Findings & Priority Actions (M5)

- **Risk Score Card:** Shows the `0–100` overall score (higher = riskier), risk band (`Low`, `Moderate`, `High`, `Critical`, or `Not assessed`), and **coverage percentage** (proportion of domain weight actually assessed). Unassessed domains are never treated as zero risk.
- **Domain Metric Cards & Charts:** Inspect individual domain contributions (`Fairness`, `Security`, `Governance`, `Data Quality`), severity counts, and score history trendlines.
- **Priority Actions:** Displays unresolved findings ranked by `severity points × status multiplier × domain weight`. Changing a finding's status (`open` → `in_progress` → `resolved` / `accepted_risk`) transactionally recalculates the score and appends a new `ScoreSnapshot`.
- **Findings Table:** Filter findings by domain (`All`, `Fairness`, `Security`, `Governance`, `Data`) and expand any row to inspect evidence and recommendations.

---

## 5. Module-Specific Tabs (M2, M3, M4)

- **Data & Model Risk tab:** View dataset quality checks (`DQ-001`–`DQ-007`), class imbalance, sensitive-attribute correlations, group fairness metrics, and model performance (when `ALLOW_MODEL_LOAD=true`).
- **Security & Explainability tab:**
  - Trigger a security scan with explicit authorization (`mock_vulnerable` or the registered endpoint) and inspect OWASP LLM / MITRE ATLAS test results with redacted evidence.
  - Inspect global SHAP feature importances and run local row-level explanations (rows `0–199`).
- **Governance tab:** Filter mapped controls by framework (**EU AI Act**, **NIST AI RMF**, **ISO/IEC 42001**, **OWASP LLM**, **MITRE ATLAS**), update control status/owner/due date, add evidence notes, and re-run governance mapping.

---

## 6. History, Comparison & PDF/JSON Reports

- Click **History & compare** (`/systems/[id]/history`) to review past assessment runs, score deltas, and side-by-side comparisons showing **Resolved**, **New**, and **Persisting** findings.
- Once an assessment is `completed`, click **View report** (`/assessments/[id]/report`) for the print-friendly view and JSON export, or click **Download report (PDF)** to download the multi-page audit report.

---

## 7. Common Errors & Troubleshooting

| Symptom | Likely Cause | Resolution |
|---|---|---|
| `/health` shows ML Service `Offline / Error` | FastAPI `ml-service` is not running or `ML_SERVICE_API_KEY` mismatch | Start `uvicorn app.main:app` on port `8000` and verify `ML_SERVICE_URL` and `ML_SERVICE_API_KEY` match. |
| Model loading or explainability fails with `ALLOW_MODEL_LOAD` | Model deserialization is disabled by default for safety | Set `ALLOW_MODEL_LOAD="true"` on `ml-service` **only** for trusted `.joblib`/`.pkl` files. |
| `503` on API routes in production | Upstash Redis or `BLOB_READ_WRITE_TOKEN` missing/unreachable | Configure `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `STORAGE_PROVIDER=vercel_blob`, and `BLOB_READ_WRITE_TOKEN`. |
| `429 Too many requests` | Rate limit exceeded (`10/60s` on execution `POST`s, `20/60s` on uploads) | Wait for the `Retry-After` interval before retrying. |
