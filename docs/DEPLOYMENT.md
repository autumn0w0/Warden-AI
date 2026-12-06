# Warden AI Production Deployment Guide

This guide describes how to deploy Warden AI using **Vercel** (`web/`), **Neon** (managed PostgreSQL), **Vercel Blob** (private artifact storage), **Upstash Redis** (distributed API rate limiting), and **Render** (`ml-service/` container).

---

## 1. Architecture Overview

```mermaid
flowchart LR
  User["Browser (User)"] -->|"HTTPS"| Vercel["Vercel Next.js App (web/) + Proxy Rate Limiter"]
  Vercel -->|"Prisma / SSL"| Neon["Neon Managed PostgreSQL"]
  Vercel -->|"Private Blob SDK (BLOB_READ_WRITE_TOKEN)"| Blob["Vercel Blob (Private Store)"]
  Vercel -->|"Upstash REST (UPSTASH_REDIS_REST_*)"| Redis["Upstash Redis"]
  Vercel -->|"Server-to-Server HTTPS + X-API-Key + Bearer M3_SERVICE_TOKEN"| Render["Render Docker Container (ml-service/)"]
  Render -->|"Short-lived HMAC + X-API-Key Stream (models > 2.5 MB)"| Vercel
```

- **Important Access-Model Note:** On this branch (`feature/20-f2-deployment`), Warden AI uses the shared **demo-workspace** model (`web/lib/demoWorkspace.ts`) rather than per-user authentication/OAuth. Do not expose a public production instance with sensitive or regulated data until user authentication and per-user/org ownership enforcement are enabled.

---

## 2. Environment Variables

Never commit real secrets. Configure each variable only in the runtime(s) listed below:

| Variable | Required | Where Set | Purpose |
|---|---|---|---|
| `DATABASE_URL` | **Yes** | Vercel (`web/`), CI/Migration runner | Neon PostgreSQL connection string (`?sslmode=require`). |
| `ML_SERVICE_URL` | **Yes** | Vercel (`web/`) | Base HTTPS URL of the deployed Render `ml-service` (e.g. `https://wardenai-ml.onrender.com`). |
| `ML_SERVICE_API_KEY` | **Yes** | Vercel (`web/`) & Render (`ml-service/`) | Shared high-entropy key sent server-side as `X-API-Key`. ML service fails closed (`503`) in production if missing. |
| `ARTIFACT_TRANSFER_SECRET` | **Yes** | Vercel (`web/`) | Independent HMAC-SHA256 secret for short-lived large-model transfer URLs. Must be distinct from `ML_SERVICE_API_KEY` in production. |
| `M3_SERVICE_TOKEN` | **Yes** | Vercel (`web/`) & Render (`ml-service/`) | Bearer token required independently by `/m3/security-scan`. |
| `APP_BASE_URL` | Recommended | Vercel (`web/`) | Canonical HTTPS origin (e.g. `https://wardenai.vercel.app`) for signed transfer URLs (falls back to `VERCEL_URL` on Vercel). |
| `ALLOWED_TRANSFER_ORIGINS` | **Yes** | Render (`ml-service/`) | Comma-separated HTTPS web app origin(s) allowed for `model_transfer_url` retrieval (SSRF allowlist). |
| `CORS_ORIGINS` | **Yes** | Render (`ml-service/`) | Comma-separated allowed browser origins (no `*` wildcards in production). |
| `STORAGE_PROVIDER` | **Yes** | Vercel (`web/`) | Must be `vercel_blob` in production (never falls back to local disk). |
| `BLOB_READ_WRITE_TOKEN` | **Yes** | Vercel (`web/`) | Server-only Vercel Blob token for **private** artifact storage. Never expose to browser code. |
| `UPSTASH_REDIS_REST_URL` | **Yes** | Vercel (`web/`) | Upstash Redis REST URL for distributed rate limiting. Missing/unreachable Redis fails closed (`503`) in production. |
| `UPSTASH_REDIS_REST_TOKEN` | **Yes** | Vercel (`web/`) | Upstash Redis REST token. |
| `APP_ENV` | **Yes** | Render (`ml-service/`) | Set to `production` (Render also sets `RENDER=true`). |
| `ALLOW_MODEL_LOAD` | Optional | Render (`ml-service/`) | Default `false`. Set `true` only if deserializing trusted `.joblib`/`.pkl` artifacts (unpickling executes arbitrary code). |
| `LLM_MODE` | Optional | Vercel & Render | `mock` (default) or `live`. |
| `STORAGE_DIR` | Local only | Local dev | Local disk path (`./storage`) when `STORAGE_PROVIDER="local"`. |
| `M3_MAX_HTTP_RESPONSE_BYTES` | Optional | Render (`ml-service/`) | Max bytes read from HTTP LLM targets (`1048576` default). |
| `M3_MAX_SCAN_DURATION_SECONDS` | Optional | Render (`ml-service/`) | Max security scan duration (`120` default). |

---

## 3. Step-by-Step Provider Setup

### A. Neon Managed PostgreSQL
1. Create a Neon project and database (`wardenai`).
2. Copy the pooled PostgreSQL connection string (`?sslmode=require`) as `DATABASE_URL`.
3. **Safe Migration Order (run before deploying new app code):**
   ```powershell
   cd web
   $env:DATABASE_URL="postgresql://..."
   npx prisma migrate deploy
   ```
4. Optionally seed governance control catalogs and the HR Recruitment AI demo (only in demo/staging databases, never on an existing customer production DB without review):
   ```powershell
   npx prisma db seed
   ```

### B. Vercel Blob (Private Storage)
1. In your Vercel project, create a **Private** Vercel Blob store.
2. Copy `BLOB_READ_WRITE_TOKEN` into Vercel Project Environment Variables (Server-side only).
3. Set `STORAGE_PROVIDER="vercel_blob"`.
4. All uploads (`VercelBlobStorageProvider`) use `access: 'private'` and store stable `artifacts/<uuid>-<filename>` pathnames in PostgreSQL. Private downloads stream through authenticated Next.js routes with `Cache-Control: private, no-store`.

### C. Upstash Redis (Rate Limiting)
1. Create an Upstash Redis database in the same region as your Vercel deployment.
2. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in Vercel.
3. `web/proxy.ts` enforces sliding-window limits across `/api/*`:
   - `expensive` (`10 req / 60 s`): `POST /api/assessments/:id/run/*`, `/score`, `/reports/:id`
   - `upload` (`20 req / 60 s`): `POST /api/assessments/:id/artifacts`, `POST /api/systems`
   - `auth` (`10 req / 60 s`): `/api/auth/*`
   - `general` (`60 req / 60 s`): all other `/api/*` routes (including async polling)
   - **Exempt:** `/api/health` and `/api/internal/*` (authenticated by `X-API-Key` + HMAC).
   - **Fail-closed:** In production, missing or unreachable Redis returns HTTP `503` without falling back to in-memory limits.

### D. Render (`ml-service/` Container)
1. Use the repository's `render.yaml` Blueprint (or create a Web Service with **Runtime: Docker**, **Root Directory: `ml-service`**, **Health Check Path: `/health`**).
2. Configure `APP_ENV=production`, `ML_SERVICE_API_KEY`, `M3_SERVICE_TOKEN`, `CORS_ORIGINS`, `ALLOWED_TRANSFER_ORIGINS`, and `ALLOW_MODEL_LOAD` (`false` by default; `true` only for trusted models).
3. Verify `/health` returns `{"status":"ok","service":"ml-service"}` without requiring `X-API-Key` and without exposing secrets.

### E. Vercel (`web/`)
1. Import the repository in Vercel with **Root Directory** set to `web`.
2. Build Command: `npx prisma generate && npm run build`.
3. Add all required `web/` environment variables from Section 2.
4. Deploy.

---

## 4. Rollback Instructions
- **Web (Vercel):** In Vercel Deployments, promote the previous known-good deployment to Production (instant rollback).
- **ML Service (Render):** In Render Deploys, trigger **Rollback to this deploy** on the previous healthy container image.
- **Database (Neon / Prisma):** Keep migrations forward-compatible (additive columns/tables before code depends on them). If a rollback is required, restore a Neon point-in-time branch/snapshot or apply a targeted corrective migration; never run `prisma migrate reset` in production.

---

## 5. Free-Tier Limitations & Deployment Risks
- **Render Free Tier:** Spins down after 15 minutes of inactivity (~30–50 s cold start) and provides 512 MB RAM, which can be tight for `scikit-learn` + `shap` + `pandas`. Use Render `starter` (or higher) for reliable SHAP execution.
- **Vercel Serverless Timeouts:** Hobby tier enforces shorter function timeouts (10 s default, up to 60 s configurable); large model streaming transfers near 50 MB or synchronous SHAP calls may approach timeout limits under slow network conditions.
- **Neon Free Tier:** Compute scales to zero when idle, adding brief wake-up latency on the first query.
- **Model Deserialization Risk:** `ALLOW_MODEL_LOAD=true` executes `joblib.load` (pickle); only enable it when all uploaded model artifacts come from trusted sources.

---

## 6. Production Smoke-Test Checklist
1. `GET https://<render-ml-url>/health` returns `200` `{"status":"ok","service":"ml-service"}`.
2. Unauthenticated `GET https://<render-ml-url>/m2/ping` (or `/`) without `X-API-Key` returns `401`.
3. `GET https://<vercel-url>/health` renders **Database: Online** and **ML Service: Online** via `/api/health` without exposing `ML_SERVICE_URL` or keys in browser network responses.
4. Register a test system on `/systems/new` with `sample_data/hr_recruitment.csv`, `hr_model.joblib`, and `hr_model_card.md`.
5. Run M2 + M3 (with explicit opt-in security consent if testing `mock_vulnerable`) + M4 + Score, verify dashboard score/coverage updates, and download a valid `%PDF-` report.
6. Verify rate limiting triggers HTTP `429` with `Retry-After` after exceeding `10` `POST` requests in `60 s` to an execution endpoint.
