# Contributing to Warden AI

Thank you for contributing to Warden AI. Please follow the conventions below (aligned with `AGENTS.md`).

---

## 1. Local Setup

### Prerequisites
- Node.js 20+
- Python 3.11
- Docker (for local PostgreSQL via `docker compose up -d db`)

### Environment Files
Copy `.env.example` to `.env` (root) and `web/.env`, then fill in local development values only:
```bash
cp .env.example .env
cp .env.example web/.env
```
**Never commit `.env`, `.env.local`, API keys, database URLs, Redis tokens, Blob tokens, or private user datasets.**

### Install Dependencies
```bash
cd web && npm install && npx prisma generate
cd ../ml-service && python -m venv .venv && pip install -r requirements.txt
```

---

## 2. Branch & Pull Request Workflow
- Branch from `upstream/main`: `feature/<issue-number>-short-name` (one issue = one branch = one PR).
- Use Conventional Commits (e.g., `feat(m3): ...`, `fix(f2): ...`, `docs(f3): ...`).
- Reference the issue in your PR description (`Closes #<issue>`).
- Keep PRs focused on the assigned issue without unrelated refactors.

---

## 3. Coding & Architecture Standards
- **Web (`web/`):** Strict TypeScript (no `any`), Zod validation on API inputs, Next.js App Router API routes own PostgreSQL persistence.
- **ML Service (`ml-service/`):** Stateless FastAPI endpoints (never access PostgreSQL directly), Python type hints + docstrings, `ruff` clean.
- **Shared Contract:** Preserve the `Finding` shape across Pydantic, Zod, and Prisma (`AGENTS.md`).
- **Security:** Keep `ALLOW_MODEL_LOAD="false"` by default, keep secrets server-side (never `NEXT_PUBLIC_*`), and never commit real/sensitive datasets or model binaries.

---

## 4. Validation Commands

Run these before opening a PR:

### Web (`web/`)
```bash
npm test              # Vitest unit & integration tests
npx tsc --noEmit      # TypeScript typecheck
npm run lint          # ESLint
npm run build         # Next.js production build
npm run test:e2e      # Playwright E2E (when app + services are running)
```

### ML Service (`ml-service/`)
```bash
python -m ruff check app tests
python -m pytest
```

---

## 5. Documentation Expectations
When adding or modifying a module or endpoint:
- Update the relevant guide under `docs/modules/`.
- Update `.env.example` and `docs/DEPLOYMENT.md` for any new environment variables.
- Document limitations honestly; do not claim unexecuted checks or unverified metrics.
