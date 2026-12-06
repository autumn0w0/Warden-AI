# Warden AI 5-Minute Live Demonstration Guide

This guide walks through an end-to-end pre-deployment audit of the **HR Recruitment AI** case study across Modules **M1–M5**.

---

## 1. Use Case Overview

- **System:** `HR Recruitment AI` (`tabular_classifier`, `hiring` domain, `high` risk tier)
- **Sensitive Attributes:** `gender`, `age`
- **Bundled Fixtures (`sample_data/`):**
  - `hr_recruitment.csv` — candidate screening dataset with deliberate data quality and demographic disparity signals
  - `hr_model.joblib` — trained scikit-learn classifier
  - `hr_model_card.md` — model documentation with intentional governance gaps
  - `hr_llm_config.json` (generated during seed) — controlled `mock_vulnerable` target configuration for opt-in security testing

---

## 2. Prerequisites & Environment

1. **PostgreSQL** running and reachable via `web/.env` (`DATABASE_URL`).
2. **ML Service (`ml-service/`)** running on `http://localhost:8000` (`ML_SERVICE_URL` in `web/.env`):
   ```powershell
   cd ml-service
   uvicorn app.main:app --host 127.0.0.1 --port 8000
   ```
3. **Web App (`web/`)** dependencies installed and Prisma client generated:
   ```powershell
   cd web
   npm install
   npx prisma generate
   npx prisma db seed   # idempotently seeds HR Recruitment AI + governance catalogs
   npm run dev
   ```

> **Note:** On environments where `ml-service` or PostgreSQL is unavailable (for example, hosts blocking `pandas`/`scipy` native `.pyd` extensions), M1 intake and governance UI remain testable, while M2 data/fairness, M3 explainability/security, and live end-to-end scoring require the running `ml-service`.

---

## 3. Five-Minute Demo Walkthrough

### Minute 1 — System & Artifact Setup (M1)
1. Open `http://localhost:3000/systems`.
2. Either select the seeded **HR Recruitment AI** system or click **Register New System** (`/systems/new`) and walk through the 4-step wizard using the files in `sample_data/`:
   - **Step 1:** Name, description, purpose, intended use, owner (`talent-ops`).
   - **Step 2:** `tabular_classifier`, `hiring`, sensitive attributes `gender` and `age`, risk tier `high`.
   - **Step 3:** Upload `hr_recruitment.csv`, `hr_model.joblib`, and `hr_model_card.md`.
   - **Step 4:** Enable M2, M3, and M4, then click **Create Assessment & Register**.

### Minute 2 — Full Assessment Execution & Consent (M2–M4)
1. On `/systems/[id]`, inspect the **Full Assessment Runner** at the top of the **Overview** tab.
2. Point out that **M3 Mock Security** is opt-in: check **Authorize controlled mock security scan (`mock_vulnerable` target only)** to grant explicit consent before running.
3. Click **Run full assessment** and observe:
   - Live progress bar (`0% → 100%`) and per-module status pills.
   - **M2 Data & Fairness** asynchronous job polling (`queued` → `running` → `completed`).
   - **M3 Explainability** and **M3 Mock Security** executing in parallel once M2 completes.
   - **M4 Governance Mapping** followed by **M5 Score Calculation** and assessment completion.
   - If any step fails or times out, the runner halts immediately, displays an actionable alert with a **Retry** button, and does **not** mark the assessment `completed`.

### Minute 3 — Risk Score, Domain Coverage & Charts (M5)
1. Review the **Risk Score Card** (`0–100`, higher = riskier) computed dynamically from persisted findings and severity weights (`low=1`, `medium=3`, `high=6`, `critical=10`).
2. Check **Domain Coverage** (`100% coverage` when M2, M3 Explainability + Security, and M4 all ran; unassessed domains are explicitly shown as `Not assessed` rather than zero risk).
3. Inspect the 4 domain metric cards (`Fairness`, `Security`, `Governance`, `Data Quality`) and the **Scoring Charts** (domain breakdown and score history).

### Minute 4 — Governance Gaps & Priority Actions (M4 & M5)
1. Review **Priority Actions** on the Overview tab to see top findings ranked by impact and domain weight, and update a finding status (`open` → `in_progress` → `resolved`) to observe live score recalculation.
2. Switch to the **Governance** tab to review mapped controls across **EU AI Act**, **NIST AI RMF**, **ISO/IEC 42001**, **OWASP LLM Top 10**, and **MITRE ATLAS**, including intentional documentation gaps from `hr_model_card.md`.

### Minute 5 — Audit-Ready PDF Report Download (M5)
1. Click **View report** (`/assessments/[id]/report`) to preview the multi-section report in-browser, or click **Download report (PDF)** directly from the system header.
2. Verify the downloaded `.pdf` opens cleanly and includes system metadata, overall risk score and band, domain coverage, findings by severity/status/domain, prioritised actions, and score history.

---

## 4. Running Automated E2E Tests

With the web app (and `ml-service` + PostgreSQL for full live execution) running on `http://127.0.0.1:3000`:

```powershell
cd web
npm run test:e2e
```

Optional environment variables:
- `E2E_BASE_URL` (default `http://127.0.0.1:3000`)
- `E2E_START_SERVER=1` (lets Playwright start `npm run dev -- --port 3000`)
- `PLAYWRIGHT_CHANNEL=msedge` or `chrome`
