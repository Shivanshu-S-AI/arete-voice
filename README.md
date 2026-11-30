# Arete

Mobile-first AI learning intelligence platform connecting institutional curriculum delivery, document/OCR knowledge extraction, multilingual voice tutoring (English, Hindi, and Hindi-English code-switching), and objective-level diagnostic analytics.

## Repository Structure

- `apps/mobile` — Student mobile app (React Native, Expo, Expo Router, TanStack Query, Expo Audio, Expo DocumentPicker)
- `apps/web` — Institution & faculty dashboard (Next.js App Router, TypeScript, Tailwind CSS)
- `packages/shared` — Shared domain models, RBAC roles & permissions, API contracts, and design token placeholders
- `services/ai-processor` — Python FastAPI service for PDF/OCR extraction, pgvector chunking/embeddings, Sarvam STT/TTS proxy, and LLM diagnostic reasoning
- `supabase` — PostgreSQL schema migrations (with `pgvector` and RLS), seed configuration, and Edge Functions
- `docs` — Architecture specification, API contracts, and design-system tracking
- `artifacts/screenshots` — Phase-by-phase UI verification screenshots
- `PROJECT_STATUS.md` — Single source of truth for implementation progress, tests, and system coherence

## Quick Start (Phase 1)

1. Copy `.env.example` values into `apps/web/.env.local`, `apps/mobile/.env`, and `services/ai-processor/.env` as needed.
2. Install JS workspace dependencies:
   ```bash
   npm install
   npm run build:shared
   ```
3. Set up and run the Python AI service:
   ```bash
   cd services/ai-processor
   uv sync
   uv run pytest
   uv run uvicorn app.main:app --reload --port 8000
   ```
4. Run the web dashboard:
   ```bash
   npm run dev:web
   ```
5. Run the student mobile app:
   ```bash
   npm run dev:mobile
   ```

See [PROJECT_STATUS.md](./PROJECT_STATUS.md) and [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for full details.
