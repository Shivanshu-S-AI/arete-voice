# Arete — Development Setup & Verification Guide

## 1. Prerequisites

| Tool | Expected Version / Notes |
| --- | --- |
| **Node.js & npm** | Node `>=20.0.0` (verified on `v26.8.2` / `npm 11.19.1`) |
| **Python & uv** | Python `3.12` (`.python-version` in `services/ai-processor`) + `uv` |
| **Android SDK (optional mobile testing)** | Android SDK + AVD (e.g., `Medium_Phone_API_35`) |
| **Supabase / PostgreSQL (for live DB)** | Remote Supabase project or local Docker + Supabase CLI |
| **Tesseract OCR (Phase 2 OCR)** | System `tesseract` binary (`brew install tesseract`) |

## 2. Environment Configuration

1. Review the root [.env.example](../.env.example) and app-scoped templates:
   - [apps/web/.env.example](../apps/web/.env.example) → copy to `apps/web/.env.local`
   - [apps/mobile/.env.example](../apps/mobile/.env.example) → copy to `apps/mobile/.env`
   - [services/ai-processor/.env.example](../services/ai-processor/.env.example) → copy to `services/ai-processor/.env`
2. **Security rule:** Never place `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `SARVAM_API_KEY`, `LLM_API_KEY`, or `EMBEDDING_API_KEY` into `NEXT_PUBLIC_*` or `EXPO_PUBLIC_*` variables.

## 3. Install Dependencies

### JavaScript / TypeScript Monorepo
```bash
npm install
npm run build:shared
```
*(In restricted sandbox environments where `~/.npm_cache` is read-only, use `npm install --cache ./.npm-cache`.)*

### Python FastAPI AI Processor
```bash
cd services/ai-processor
uv sync
```

## 4. Run Services Locally

- **FastAPI AI Service (`http://127.0.0.1:8000`):**
  ```bash
  npm run dev:ai
  ```
  Health endpoint: `GET http://127.0.0.1:8000/api/v1/health`

- **Next.js Institution & Faculty Dashboard (`http://127.0.0.1:3000`):**
  ```bash
  npm run dev:web
  ```
  Health probe route: `GET http://127.0.0.1:3000/api/health`

- **Expo Student Mobile App (`http://127.0.0.1:8081`):**
  ```bash
  npm run dev:mobile
  # Or target Android / Web directly inside apps/mobile:
  npm --workspace @arete/mobile run android
  npm --workspace @arete/mobile run web
  ```
  *Note: On Android emulator, `apps/mobile/src/lib/env.ts` automatically maps `127.0.0.1`/`localhost` to `10.0.2.2`.*

## 5. Database Migrations (Supabase)

Once connected to a local or remote Supabase project:
```bash
supabase db push
# Or apply migrations sequentially against PostgreSQL + pgvector:
# 1. supabase/migrations/202611300001_phase1_core_schema.sql .. 202611300007_phase6_storage_and_integrity_fixes.sql
# 2. supabase/seed.sql
# 3. Demo accounts for local testing:
cd services/ai-processor && PYTHONPATH=. uv run python scripts/seed_demo_users.py
```

## 6. Verification & Test Commands

```bash
# Typecheck shared package, web dashboard, and mobile app
npm run typecheck

# Lint and production-build Next.js dashboard
npm run lint:web
npm run build:web

# Lint and test FastAPI service (health, JWT auth, RBAC, Phase 1 boundaries)
cd services/ai-processor
uv run ruff check app tests
uv run pytest -v

# Verify Expo bundling for Web and Android Hermes
cd apps/mobile
npx expo export --platform web --output-dir dist
npx expo export --platform android --output-dir dist-android
```
