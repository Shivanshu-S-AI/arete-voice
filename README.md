# Arete — Voice Learning & Diagnostic Platform

Arete is a voice-first learning platform for schools, teachers, and students. Teachers upload course files and publish learning goals. Students explain concepts by voice or text. The system evaluates student understanding and generates anonymized class insights for teachers.

All user interfaces run from one unified web server (`http://localhost:3000`):
- `/` — Landing page and live system health panel
- `/login` — Unified sign-in page for students and institution staff
- `/dashboard` & `/dashboard/analytics` — Faculty and admin workspace
- `/student` & `/student/voice` — Student portal and animated voice tutor

---

## 1. Technology Stack

### Frontend (Institution Portal & Unified Web Host)
- **Framework:** Next.js `16.4.6` (App Router, Turbopack), React `19.3.0`, TypeScript `~5`/`~6`
- **Styling & UI:** Tailwind CSS `4.3.3` (`@tailwindcss/turbopack`), `lucide-react`, `clsx`, `tailwind-merge`
- **Data & Auth:** `@tanstack/react-query` `5.108.4`, `@supabase/ssr` `0.12.7`, `@supabase/supabase-js` `2.119.2`

### Student App (Web SPA & Native Mobile)
- **Framework:** Expo SDK `~58.1.0`, Expo Router `~58.0.33`, React Native `0.88.1`, React Native Web `~0.21.4`
- **Animations & State:** `react-native-reanimated` `4.7.1`, `react-native-worklets` `0.13.0`, `zustand` `^5.1.0`
- **Media & Storage:** `expo-audio`, `expo-document-picker`, `expo-file-system`, `expo-secure-store`, `@react-native-async-storage/async-storage`
- **Unified Export:** `scripts/build_student_web.mjs` compiles `apps/mobile` into `apps/web/public/student/` with base path `/student`

### Backend AI & Document Service (`services/ai-processor`)
- **API Server:** Python `3.12`, FastAPI `>=0.115.0`, Uvicorn `>=0.34.0`, Pydantic v2, `pydantic-settings`
- **Document Extraction & OCR:** PyMuPDF (`pymupdf >=1.25.0`), `python-docx`, `python-pptx`, `pytesseract`, `pillow`, and OS `tesseract-ocr`
- **Auth & Networking:** `pyjwt[crypto]`, `httpx`, `python-multipart`
- **Speech & LLM Providers:** Sarvam AI (`saaras:v4` STT, `bulbul:v4-flash` TTS) and configurable OpenAI-compatible LLM endpoints, with deterministic local fallback modes when API keys are not set

### Database, Auth & Storage
- **Platform:** Supabase (PostgreSQL `17`, `pgvector`, Row Level Security, Auth, private Storage buckets)
- **Privacy Rule:** Class cohort analytics enforce a minimum threshold of `5` active students (`analytics_min_cohort_size >= 5`) to prevent student re-identification

---

## 2. Repository Structure

| Path | Purpose |
| :--- | :--- |
| `apps/web/` | Next.js web host, institution dashboard, analytics UI, API proxy, and `Dockerfile` |
| `apps/mobile/` | Expo React Native student app, voice orb interface, and `/student` web SPA source |
| `packages/shared/` | Shared TypeScript domain types, role permissions, API contracts, and design tokens |
| `services/ai-processor/` | FastAPI service, ingestion worker, OCR, retrieval, voice session engine, and `Dockerfile` |
| `supabase/migrations/` | Eight ordered SQL migrations for tables, `pgvector`, RLS policies, and privacy RPCs |
| `scripts/build_student_web.mjs` | Build script that builds `@arete/shared` and exports `apps/mobile` to `apps/web/public/student/` |
| `docker-compose.yml` | Two-container local stack (`ai-processor` on `8000`, `web` on `3000`) |
| `.env.example` | Complete environment variable template with placeholder values |
| `DEPLOY.md` | Cloud deployment instructions (Supabase Cloud, Docker host, Vercel) |

---

## 3. Architecture & Data Flow

1. A user opens `http://localhost:3000`.
2. Next.js serves `/`, `/login`, `/dashboard`, and static SPA files under `/student`.
3. Next.js server routes (`/api/health`, `/api/dev-session`, `/api/proxy/[...path]`) forward requests to `AI_API_INTERNAL_URL` (inside Docker) or `NEXT_PUBLIC_AI_API_URL` (local dev).
4. Client browser calls from `/student` or `/login` go directly to `NEXT_PUBLIC_AI_API_URL` (`http://127.0.0.1:8000` by default) and Supabase Auth.
5. FastAPI validates Supabase JWTs (or signed local dev tokens when `DEV_AUTH_FALLBACK=true`), processes voice/text turns, stores diagnostics, and writes mastery states to PostgreSQL.

---

## 4. Quick Local Replication — Method 1: Docker Compose (Fastest)

Use this method to start the full stack with zero `.env` files and zero API keys.

### Prerequisites
- Docker Desktop (or Docker Engine with Docker Compose v2)
- Git

### Steps
1. Clone the repository:
   ```bash
   git clone https://github.com/Shivanshu-S-AI/arete-voice.git
   cd arete-voice
   ```
2. Build and start both containers:
   ```bash
   docker compose up --build
   ```
3. Wait until `arete-ai-processor-1` shows `Healthy` and `arete-web-1` starts.
4. Open these URLs in your browser:
   - Main screen: **http://localhost:3000**
   - Student Voice UI: **http://localhost:3000/student/voice**
   - Backend health JSON: **http://127.0.0.1:8000/api/v1/health**

### Expected Behavior Without `.env` Keys
- On `http://localhost:3000`, `Web App` and `Study Engine` show `Ready`. `Accounts & Files` shows `Setup Needed`.
- On `/login`, both **Student Login** and **Institution Login** work through the built-in local dev fallback (`DEV_AUTH_FALLBACK=true`) and automatically load the seeded Grade 9 Physics course (`PHYS101`).
- Features that require live Supabase, Sarvam, or LLM keys display setup notices or use built-in deterministic fallback responses.

---

## 5. Local Replication — Method 2: Full Local Development Stack

Use this method to run live local Supabase Auth, PostgreSQL, Storage, and the seeded Grade 9 Physics curriculum (`PHYS101`).

### Prerequisites
- Node.js `22.x` and npm
- Python `3.12` and `uv` (`curl -LsSf https://astral.sh/uv/install.sh | sh`)
- Docker Desktop (required by Supabase CLI)
- Tesseract OCR binary (`brew install tesseract` on macOS, or `sudo apt install tesseract-ocr` on Debian/Ubuntu)

### Steps
1. Install Node.js workspace packages:
   ```bash
   npm install
   ```
2. Start the local Supabase stack (applies all 8 SQL migrations automatically):
   ```bash
   npx supabase start
   ```
3. Read local Supabase credentials:
   ```bash
   npx supabase status -o env
   ```
4. Create `apps/web/.env.local` from `apps/web/.env.example` and insert `API_URL` and `ANON_KEY` from step 3:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
   NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY_FROM_SUPABASE_STATUS>
   NEXT_PUBLIC_AI_API_URL=http://127.0.0.1:8000
   NEXT_PUBLIC_STUDENT_APP_URL=/student
   NEXT_PUBLIC_APP_ENV=development
   ```
5. Create `services/ai-processor/.env` from `services/ai-processor/.env.example` and insert `API_URL`, `ANON_KEY`, `SERVICE_ROLE_KEY`, `JWT_SECRET`, and `DB_URL` from step 3:
   ```env
   SUPABASE_URL=http://127.0.0.1:54321
   SUPABASE_ANON_KEY=<ANON_KEY>
   SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY>
   SUPABASE_JWT_SECRET=<JWT_SECRET>
   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
   DEV_AUTH_FALLBACK=false
   DEV_LOCAL_FALLBACK=false
   ```
   *(Optional: add `SARVAM_API_KEY`, `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL` for live speech and LLM grading.)*
6. Install Python packages and seed demo accounts + Grade 9 Physics (`PHYS101`):
   ```bash
   cd services/ai-processor
   uv sync
   PYTHONPATH=. uv run python scripts/seed_demo_users.py
   cd ../..
   ```
7. Start the FastAPI backend in Terminal 1:
   ```bash
   npm run dev:ai
   ```
8. Build the unified web + student portal and start Next.js in Terminal 2:
   ```bash
   npm --workspace @arete/shared run build
   npm --workspace @arete/web run build
   npm --workspace @arete/web run start -- -p 3000
   ```
   *(For hot-reload Next.js development with `/student` included, run `npm --workspace @arete/web run dev:unified` instead.)*

### Seeded Demo Accounts (`Method 2`)
| Role | Email | Password | Institution Code | Notes |
| :--- | :--- | :--- | :--- | :--- |
| Student | `student@arete.local` | `AreteDemo123!` | `ARETE-DEMO` | Enrolled in `PHYS101` (Grade 9 Physics) |
| Student (Unenrolled) | `student2@arete.local` | `AreteDemo123!` | `ARETE-DEMO` | Can join `PHYS101` using code `DEMO-2026` |
| Faculty | `faculty@arete.local` | `AreteDemo123!` | `ARETE-DEMO` | Manages `PHYS101` and views analytics |
| Admin | `admin@arete.local` | `AreteDemo123!` | `ARETE-DEMO` | Institution administrator |

---

## 6. Verification & Automated Checks

Run these commands after any change:
```bash
npm run typecheck
npm run lint:web
cd services/ai-processor && uv run ruff check app tests && uv run pytest
```

---

## 7. Environment Variables Reference

All placeholder variables live in [`.env.example`](./.env.example).

| Variable | Where Used | Purpose |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Web + Student SPA | Public Supabase API URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Web + Student SPA | Public Supabase anonymous key |
| `NEXT_PUBLIC_AI_API_URL` | Web + Student SPA | Browser-reachable FastAPI URL (`http://127.0.0.1:8000` locally) |
| `AI_API_INTERNAL_URL` | Next.js SSR / API routes | Container-to-container FastAPI URL (`http://ai-processor:8000` in Compose) |
| `NEXT_PUBLIC_STUDENT_APP_URL` | Web Dashboard | Student SPA route (`/student` in unified mode) |
| `NEXT_PUBLIC_APP_ENV` | Web + Student SPA | Environment label (`development` or `production`) |
| `PORT` | FastAPI Dockerfile | Listening port (`8000` default) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` | FastAPI only | Server-side auth verification and database/storage access |
| `SARVAM_API_KEY`, `SARVAM_STT_MODEL`, `SARVAM_TTS_MODEL` | FastAPI only | Live multilingual speech-to-text and text-to-speech |
| `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | FastAPI only | Curriculum extraction and diagnostic grading LLM (`dev_fallback` if unset) |
| `DEV_AUTH_FALLBACK`, `DEV_LOCAL_FALLBACK` | FastAPI only | Allows startup without Supabase during local/Docker smoke runs (`false` in production) |

---

## 8. Known Problems & Troubleshooting

1. **Port `3000`, `8000`, or `54321` is already in use:**
   - **Cause:** A previous local server or Docker container is still bound to the port.
   - **Fix:** Run `docker compose down` and free occupied ports (`lsof -ti:3000 -ti:8000 | xargs kill -9` on macOS/Linux).
2. **`docker compose up` or `npx supabase start` fails to connect to Docker:**
   - **Cause:** The Docker daemon is not running.
   - **Fix:** Start Docker Desktop (or Colima) and wait until `docker info` succeeds, then run the command again.
3. **`/student` is missing or stale during local `dev` mode:**
   - **Cause:** `apps/web/public/student/` is gitignored. `npm run dev:web` automatically exports it if missing.
   - **Fix:** If you edit files in `apps/mobile/`, run `npm --workspace @arete/web run build:student` to refresh `apps/web/public/student/`.
4. **Browser blocks microphone access on `/student/voice`:**
   - **Cause:** Browsers disable `getUserMedia` on non-HTTPS URLs other than `http://localhost` or `http://127.0.0.1`.
   - **Fix:** Open `http://localhost:3000/student/voice` (not a LAN IP like `http://192.168.x.x:3000`), or use the text input fallback control at the bottom of the screen.
5. **Scanned PDF / image OCR returns `tesseract` missing error (non-Docker local dev):**
   - **Cause:** `tesseract-ocr` is not installed on the host OS.
   - **Fix:** Install `tesseract` (`brew install tesseract` on macOS, `sudo apt install tesseract-ocr` on Linux), or run via `docker compose up` which includes Tesseract.
6. **Existing browser sessions show `401 Unauthorized` or `404` after database reset:**
   - **Cause:** Running `npx supabase db reset` wipes user IDs and invalidates cached browser JWTs.
   - **Fix:** Do not reset a running local Supabase database during active testing; if you must reset, re-run `seed_demo_users.py`, sign out, and sign in again.
7. **Voice tutoring or AI grading shows fallback responses without audio:**
   - **Cause:** `SARVAM_API_KEY` or `LLM_API_KEY` is not set.
   - **Fix:** This is intentional safe fallback behavior (`dev_fallback`). Add valid keys in `services/ai-processor/.env` (or pass them to Compose) and restart `ai-processor` for live Sarvam voice and LLM responses.
