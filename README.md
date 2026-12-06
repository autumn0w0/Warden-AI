# Warden AI

**Warden AI checks an AI system before it ships.** Point it at a dataset, a trained model, an LLM endpoint and your governance documents, and it gives back one risk score from 0 to 100 (higher means riskier) plus a report you can hand to an auditor as a PDF or JSON.

Think of it as a security scanner, but for machine-learning systems.

---

## Why it exists

Teams shipping ML classifiers and LLM apps usually check each risk with a different tool: one script for data quality, another for bias, a manual pass for prompt injection, and a spreadsheet for regulations such as the EU AI Act or NIST AI RMF. Warden AI puts all of these checks in one workflow. Every check reports findings in the same format, and the findings roll up into one weighted score.

---

## What it does

Warden AI is split into five modules that run in order:

| Module | What it covers |
|---|---|
| **M1: Intake** | A 4-step wizard (`/systems/new`) to register a system, a suggested EU AI Act risk tier, and uploads for datasets (`.csv`), models (`.joblib`, `.pkl`, `.onnx`) and documents (`.md`, `.txt`, `.pdf`). |
| **M2: Data & model risk** | Data-quality checks (`DQ-001` to `DQ-007`), class imbalance, exposure of sensitive attributes, fairness metrics (Four-Fifths Rule, demographic parity, equalized odds) and optional model-performance checks. |
| **M3: Security & explainability** | Opt-in, rate-bounded security probes based on the OWASP LLM Top 10 and MITRE ATLAS, with canary tokens and redaction. Also global and per-row SHAP explanations (`EXP-001` to `EXP-005`). |
| **M4: Governance** | Control catalogues for the EU AI Act, NIST AI RMF, ISO/IEC 42001, OWASP LLM Top 10 and MITRE ATLAS, with remediation tracking, evidence notes and documentation-gap analysis. |
| **M5: Scoring & reporting** | The weighted 0–100 score, prioritised fixes, comparison with past assessments, and multi-page PDF or JSON export. |

### How the score works

- Each finding earns points by severity: **low 1, medium 3, high 6, critical 10**. Accepted risks count half and resolved findings count zero.
- Points are capped within each domain, then weighted: **security 25, fairness 20, data quality 20, governance 20, explainability 15**.
- A domain that wasn't run is marked `not_assessed` and left out, so a skipped check never looks like a clean result.
- Score bands: **0–24 Low, 25–49 Medium, 50–74 High, 75–100 Critical**.

---

## Architecture

Warden AI has two parts:

- **`web/`**: the app itself. Next.js 16 (App Router), strict TypeScript, Tailwind CSS, Prisma with PostgreSQL, Zod validation, Recharts, PDFKit for reports, and Upstash Redis for rate limiting (`web/proxy.ts`). It stores data and runs the workflow.
- **`ml-service/`**: a stateless Python 3.11 FastAPI service that does the heavy analysis (pandas, scikit-learn, SHAP and the security probes). It accepts only requests carrying the `X-API-Key` header, and is further guarded by `CORS_ORIGINS`, `M3_SERVICE_TOKEN` and `ALLOW_MODEL_LOAD`.

For more detail, see [Architecture](docs/ARCHITECTURE.md) and the [Deployment Guide](docs/DEPLOYMENT.md).

---

## Screenshots

| Dashboard | Audit results |
|---|---|
| ![Dashboard](docs/images/m1/dashboard.png) | ![Audit results](docs/images/m1/audit_results.png) |

| Data & fairness (M2) | Security & explainability (M3) |
|---|---|
| ![Data and fairness](docs/modules/images/m2-data-risk.png) | ![Security and explainability](docs/modules/images/m3-security-explainability.png) |

---

## Quick start

**You'll need:** Node.js 20+, Python 3.11 and Docker (for a local PostgreSQL).

**1. Start the database**
```bash
docker compose up -d db
```

**2. Set up environment variables**
```bash
cp .env.example .env
cp .env.example web/.env
```
The default `DATABASE_URL` already matches the Docker database. Leave `ALLOW_MODEL_LOAD="false"` unless you trust the model files you're testing.

**3. Run the web app**
```bash
cd web
npm install
npx prisma db push    # creates the tables in a fresh local database
npx prisma db seed    # optional: governance catalogues + an "HR Recruitment AI" demo
npm run dev
```
> `npx prisma migrate deploy` doesn't work yet on an empty database, because the migration history doesn't include the core tables (see Known limitations). If you're working with an existing database that has data in it, don't reset it or mark migrations as applied before checking its schema. [Demo Mode](docs/demo-mode.md) explains how.

**4. Run the ML service** (in a second terminal)
```bash
cd ml-service
python -m venv .venv
source .venv/bin/activate        # Windows: .\.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

**5. Open it**
- Web app: http://localhost:3000
- ML service: http://localhost:8000
- Service health: http://localhost:3000/health

---

## Testing

**Web**
```bash
cd web
npm test              # Vitest unit and integration tests
npx tsc --noEmit      # type check
npm run lint          # ESLint
npm run build         # production build
npm run test:e2e      # Playwright end-to-end tests (needs the app running)
```

**ML service**
```bash
cd ml-service
python -m ruff check app tests
python -m pytest
```

---

## Documentation

**Modules:** [M1 Intake](docs/modules/M1_intake.md) · [M2 Data & Model Risk](docs/modules/M2_data_model_risk.md) · [M3 Security & Explainability](docs/modules/M3_security_explainability.md) · [M4 Governance](docs/modules/M4_governance.md) · [M5 Scoring & Reporting](docs/modules/M5_scoring_dashboard_reporting.md)

**Guides:** [User Guide](docs/USER_GUIDE.md) · [5-Minute Demo](docs/DEMO.md) · [Deployment](docs/DEPLOYMENT.md) · [Architecture](docs/ARCHITECTURE.md) · [Project Report](docs/PROJECT_REPORT.md) · [Development Workflow](docs/WORKFLOW.md) · [Demo Mode](docs/demo-mode.md) · [Contributing](CONTRIBUTING.md)

---

## Known limitations

- **No real login yet.** The login and register screens are for show only. Every visitor shares one demo workspace (`web/lib/demoWorkspace.ts`), and the API has no authentication. Run it only on a trusted network, and don't upload sensitive data.
- **Incomplete migrations.** `web/prisma/migrations` doesn't create the core tables (`AiSystem`, `Assessment`, `Finding` and others), so `prisma migrate deploy` fails on an empty database. Use `prisma db push` for local setup until a baseline migration is added.
- **Needs both services.** M2 and M3 need the Python ML service. Without PostgreSQL, the API falls back to an in-memory store that's wiped on every restart.
- **Cloud deployment is untested.** The Docker, Render, Vercel Blob, Upstash and Neon configuration has unit tests but hasn't been tried in a live deployment.
- **Loading models runs code.** With `ALLOW_MODEL_LOAD=true`, the ML service calls `joblib.load`, which can execute arbitrary code inside the file. Only turn it on for model files you trust.

---

## License

MIT. See [LICENSE](LICENSE).
