# Module M1: Intake & Registration – Documentation

> **Status:** Completed  
> **Module Lead:** Garima Sethi & Ankita Sharma  
> **Milestone:** M1 – Intake  

---

## 1. Purpose

Module M1 (Intake) serves as the primary entry point and registration gate for Warden AI. Before any AI system can be assessed for bias, security vulnerabilities, or governance non-compliance, it must be properly documented, categorized, and supplied with model artifacts, training datasets, and system documentation.

### Core Objectives
1. **System Cataloging & Inventory:** Register AI/ML systems with operational metadata, business purpose, domain context, sensitive attribute tags, and ownership.
2. **Dynamic Regulatory Risk Tier Classification:** Automatically calculate and suggest regulatory risk levels in accordance with the EU AI Act (Annex III High-Risk domains like employment, credit scoring, biometrics, critical infrastructure) and NIST AI RMF guidelines.
3. **Artifact Ingestion & Storage:** Handle file uploads (tabular datasets, pickled/ONNX/Joblib model binaries, model cards, and architecture specifications) with strict format validation, size caps, and cloud-swappable storage abstractions.
4. **Assessment Scoping:** Initialize audit assessments by configuring inspection domains across Module M2 (Data & Model Risk), Module M3 (Security & Explainability), and Module M4 (Governance Mapping).

---

## 2. Architecture & Data Flow

M1 coordinates the intake registration process through a 4-step wizard interface, Next.js App Router API route handlers, and persistence storage.

```mermaid
flowchart TD
    User([Compliance Officer / AI Developer]) -->|Step 1: System Info| Wizard[Intake Wizard: /systems/new]
    Wizard -->|Step 2: Domain & Model Type| RiskHelper[EU AI Act Risk Suggestion Engine]
    RiskHelper -->|Suggested Tier + Rationale| Wizard
    Wizard -->|Step 3: Drag & Drop Uploads| Storage[StorageProvider: Local Disk or Private Vercel Blob]
    Wizard -->|Step 4: Audit Scoping| API[POST /api/systems]

    API -->|Persist Metadata| DB[(PostgreSQL / In-Memory Store)]
    API -->|Init Assessment| Assessment[POST /api/systems/:id/assessments]
    Assessment --> Dashboard[Dashboard & Systems Inventory: /systems]
```

### Intake Wizard Stages
1. **Register System:** Name, description, intended use, operational purpose, and primary owner.
2. **Model Type & Risk Context:** Model classification (tabular classifier, regressor, LLM application, computer vision), domain context (hiring, lending, healthcare, marketing), sensitive demographic attributes, and suggested EU AI Act risk tier.
3. **Upload Artifacts:** Drag-and-drop multipart file upload for dataset (`.csv`), model binary (`.pkl`, `.joblib`, `.onnx`), documentation (`.pdf`, `.md`, `.txt`), or LLM configuration (`.json`, `.yaml`, `.yml`, `.txt`). Tabular classifiers and regressors require a CSV dataset. The browser sends the file bytes with matching metadata; metadata-only artifact creation is rejected. LLM applications can also provide endpoint configuration.
4. **Review & Scope:** Scope checklist enabling Data Risk (M2), Security & Explainability (M3), and Governance (M4), followed by assessment initialization.

---

## 3. Data Model

The data model connects registered AI systems with repeatable audit runs (Assessments) and associated model/data files (Artifacts).

```mermaid
erDiagram
    AiSystem ||--o{ Assessment : "undergoes"
    Assessment ||--o{ Artifact : "contains"
    
    AiSystem {
        string id PK
        string name
        string description
        string purpose
        string intendedUse
        string modelType
        string riskTier
        string suggestedRiskTier
        string riskRationale
        string domainContext
        string[] sensitiveAttributes
        string owner
        datetime createdAt
        datetime updatedAt
    }

    Assessment {
        string id PK
        string systemId FK
        string status
        boolean runDataRisk
        boolean runSecurity
        boolean runGovernance
        datetime createdAt
        datetime updatedAt
    }

    Artifact {
        string id PK
        string assessmentId FK
        string kind
        string filename
        string mime
        int size
        string storageKey
        datetime uploadedAt
    }
```

---

## 4. API Endpoints

All API endpoints are validated with Zod schemas and conform to the shared finding/system contracts.

| Method | Endpoint | Description | Status Code |
|---|---|---|---|
| `GET` | `/api/systems` | List systems, assessments, scores, and findings in the shared demo workspace (supports `search` & `riskTier`) | `200 OK` |
| `POST` | `/api/systems` | Register a system and create its scoped initial assessment; artifact uploads require multipart file bytes | `201 Created` |
| `GET` | `/api/systems/:id` | Fetch system details, assessments, artifacts, scores, and findings from the shared demo workspace | `200 OK` / `404 Not Found` |
| `POST` | `/api/systems/:id/assessments` | Create an assessment for a system in the shared demo workspace | `201 Created` |
| `POST` | `/api/assessments/:id/artifacts` | Upload and link actual dataset, model, or documentation bytes | `201 Created` |
| `POST` | `/api/systems/suggest-risk` | Calculate suggested EU AI Act risk tier from domain & context | `200 OK` |

### Example cURL Commands

#### 1. Suggest Risk Tier
```bash
curl -X POST http://localhost:3000/api/systems/suggest-risk \
  -H "Content-Type: application/json" \
  -d '{
    "domainContext": "hiring",
    "modelType": "tabular_classifier",
    "sensitiveAttributes": ["gender", "age"]
  }'
```
**Response:**
```json
{
  "suggestedTier": "high",
  "rationale": "Under EU AI Act Annex III (Point 4), AI systems intended for recruitment, screening, ranking candidates, or making employment decisions are classified as High-Risk.",
  "relevantRules": ["EU AI Act Annex III (Point 4)"]
}
```

#### 2. Register an AI System
```bash
curl -X POST http://localhost:3000/api/systems \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Support assistant",
    "description": "A customer support AI system.",
    "purpose": "Help customers find answers to common questions.",
    "intendedUse": "Provide support responses for review by support staff.",
    "modelType": "other",
    "domainContext": "customer_service",
    "sensitiveAttributes": [],
    "owner": "Support Engineering"
  }'
```
The API is unauthenticated and stores records in a shared demo workspace. Do not
expose it publicly or submit sensitive information. The server associates newly
created systems with its demo user; a client-supplied user ID is not accepted.
Use `multipart/form-data` with a JSON `payload` and one
`artifactFiles` part per artifact when uploading files.

---

## 5. How Logic & Checks Work

### 1. EU AI Act Annex III Risk Suggestion Engine
The backend helper (`web/lib/riskHelper.ts`) evaluates:
- **High-Risk Domains:**
  - `hiring` / `recruitment` &rarr; EU AI Act Annex III (Point 4): Employment, workers management and access to self-employment.
  - `credit_scoring` / `lending` &rarr; Annex III (Point 5b): Essential private and public services (creditworthiness).
  - `biometrics` / `facial_recognition` &rarr; Annex III (Point 1): Biometric identification and categorization.
  - `healthcare` / `medical_diagnosis` &rarr; High-risk safety component under Annex I/III.
- **Minimal / Low Risk Domains:**
  - `customer_service` / `chatbots` &rarr; Specific Transparency Risk (Title IV, Article 52): Requires disclosure that user is interacting with an AI system.
  - `marketing` / `recommendation` &rarr; Minimal Risk.
- Users may override the suggested tier with a mandatory justification.

### 2. Validation & Upload Caps
- **Datasets:** `.csv`, text/csv-compatible MIME types, maximum 25 MiB. Required for tabular classifiers and regressors.
- **Models:** `.pkl`, `.joblib`, or `.onnx`, maximum 100MB.
- **Documentation:** `.pdf`, `.md`, or `.txt`, maximum 10MB.
- **LLM configuration files:** `.json`, `.yaml`, `.yml`, or `.txt`, maximum 5MB.
- Filename, extension, MIME type, size, multipart file bytes, and payload metadata are validated server-side in `web/lib/m1-validation.ts`.
- System registration and artifact routes are unauthenticated and address the shared demo workspace; do not use this mode for private data.

---

## 6. How to Run & Test

### Unit & Component Tests
```bash
cd web
npm test
```
Vitest coverage includes:
- EU AI Act risk helper categorization logic.
- Zod schema validations for Step 1 through Step 4.
- Stepper, RiskTierBadge, and FileDropzone UI component rendering.
- Wizard form state management and draft persistence, including file re-selection after refresh.
- Shared-workspace system creation, actual multipart uploads, and metadata-only upload rejection.

### Production Build Verification
```bash
cd web
npm run build
```
Ensures TypeScript compilation and the Next.js production build complete successfully.

### ML Service Health & Same-Origin `/api/health`
```bash
cd ml-service
.\venv\Scripts\python -m pytest
```
Verifies FastAPI health endpoints and pydantic schema compatibility. The web UI health page (`/health`) queries the same-origin `GET /api/health` route, which checks PostgreSQL (`SELECT 1`) and `ml-service` `/health` server-side so internal ML URLs and API keys are never exposed to the browser.

---

## 7. Screenshots

### 1. Main Dashboard
![Main Dashboard](../images/m1/dashboard.png)

### 2. Hiring Screener v3 Audit Results
![Audit Results](../images/m1/audit_results.png)

### 3. Warden AI Demo Entry Screen
![Demo Entry Screen](../images/m1/sign_in.png)

### 4. Warden AI Landing Page
![Landing Page](../images/m1/landing.png)

---

## 8. Limitations & Future Work

1. **Storage Provider (`LocalStorageProvider` & `VercelBlobStorageProvider`):** Local development uses `LocalStorageProvider` (`STORAGE_DIR="./storage"`). Production deployments on Vercel use `VercelBlobStorageProvider` (`STORAGE_PROVIDER=vercel_blob`, `BLOB_READ_WRITE_TOKEN`) with **private** Blob access (`access: 'private'`), failing closed if the token is missing rather than falling back to local disk. Authenticated artifact downloads stream through `GET /api/artifacts/[id]?download=1` with `Cache-Control: private, no-store`.
2. **Upload & API Rate Limiting:** `web/proxy.ts` enforces Upstash Redis sliding-window rate limits (`upload` policy: `20 req / 60 s` on `POST /api/systems` and `POST /api/assessments/[id]/artifacts`) in production, failing closed (`503`) if Redis is unconfigured or unreachable.
3. **Asynchronous Large File Uploads:** Uploads currently use multi-part HTTP forms. Chunked parallel resumable uploads are slated for future releases when multi-gigabyte models are submitted.
4. **Demo mode:** Login and registration are presentation-only. API routes are unauthenticated and all visitors share one workspace (`web/lib/demoWorkspace.ts`); do not expose this deployment publicly or use it with sensitive data. See [demo-mode.md](../demo-mode.md).
