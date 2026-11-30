# Arete Production Deployment Guide (Free Tier, Unified Single URL)

Arete serves the **entire application from one Vercel URL**:
- `/` — Landing page
- `/login` — Unified Sign In / Sign Up (`Student` & `Institution Login`)
- `/dashboard` & `/dashboard/analytics` — Faculty / Admin Courses, Uploads, Analytics
- `/student` — Student Portal & Voice Tutor (exported as static SPA into `apps/web/public/student/` during `apps/web` build)

---

## Step 1: Supabase Cloud (Database + Auth + Storage)

1. Create a free project at <https://supabase.com/dashboard>.
2. From **Project Settings → API** copy:
   - `SUPABASE_URL` (`https://<ref>.supabase.co`)
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - **JWT Signing Keys / Legacy JWT Secret** (`SUPABASE_JWT_SECRET`)
3. Push all database migrations from the repository root:
   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```
4. *(Recommended for Hackathon / Judges)* Disable **"Confirm email"** in Supabase Dashboard → **Authentication → Sign In / Providers → Email**, and run the demo seeder once against your cloud project:
   ```bash
   cd services/ai-processor
   SUPABASE_URL="https://<ref>.supabase.co" \
   SUPABASE_ANON_KEY="<anon-key>" \
   SUPABASE_SERVICE_ROLE_KEY="<service-role-key>" \
   uv run python scripts/seed_demo_users.py
   ```
   This seeds demo accounts (`student@arete.local`, `faculty@arete.local`, `admin@arete.local` / password `AreteDemo123!`), institution code `ARETE-DEMO`, and **Grade 9 Physics (`PHYS101`)**.

---

## Step 2: Backend AI Service (`services/ai-processor`) via Docker

Because `services/ai-processor` uses native Python/C binaries (`pymupdf`, `tesseract-ocr`, `pyjwt[crypto]`), deploy it with the provided [`services/ai-processor/Dockerfile`](services/ai-processor/Dockerfile).

### Recommended Free Host: Koyeb Free or Hugging Face Spaces (Docker, 2 vCPU / 16 GB RAM Free)
- **Context / Root directory:** `services/ai-processor`
- **Dockerfile path:** `services/ai-processor/Dockerfile` (or `Dockerfile` if root directory is `services/ai-processor`)
- **Exposed Port:** Uses `$PORT` automatically (`8000` default; on Hugging Face Spaces set Space variable `PORT=7860` or `app_port: 8000` in Space metadata).
- **Environment Variables (Server Secrets):**
  ```env
  PORT=8000 # Use 7860 on Hugging Face Spaces
  AI_PROCESSOR_ENV=production
  AI_PROCESSOR_CORS_ALLOW_ANY_ORIGIN=true
  SUPABASE_URL=https://<ref>.supabase.co
  SUPABASE_ANON_KEY=<anon-key>
  SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
  SUPABASE_JWT_SECRET=<jwt-secret>
  DEV_AUTH_FALLBACK=false
  DEV_LOCAL_FALLBACK=false
  SARVAM_API_KEY=<copy-from-local-services/ai-processor/.env>
  LLM_PROVIDER=<copy-from-local-services/ai-processor/.env>
  LLM_BASE_URL=<copy-from-local-services/ai-processor/.env-if-set>
  LLM_API_KEY=<copy-from-local-services/ai-processor/.env>
  LLM_MODEL=<copy-from-local-services/ai-processor/.env>
  ```
- Note: Leave `LLM_PROVIDER=dev_fallback` and/or `SARVAM_API_KEY` blank if you want zero-cost deterministic Physics demo tutoring + Web Speech fallback, or provide keys for live Sarvam STT/TTS + LLM grading.
- Verify health after deploy: `GET https://<your-backend-url>/api/v1/health`

---

## Step 3: Unified Frontend (`apps/web` + `/student`) on Vercel (Free Hobby)

1. Push this repo to GitHub and import the **repository root** into <https://vercel.com/new>.
   - Root [`vercel.json`](vercel.json) automatically installs workspace dependencies, builds `@arete/shared`, exports the Student SPA into `apps/web/public/student/`, and builds Next.js.
2. Set these **Environment Variables** in Vercel Project Settings:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
   NEXT_PUBLIC_AI_API_URL=https://<your-backend-url>
   NEXT_PUBLIC_STUDENT_APP_URL=/student
   NEXT_PUBLIC_APP_ENV=production
   ```
3. Deploy. Judges can now access **one URL** (`https://<your-app>.vercel.app`) for Landing, Student Sign In (`ARETE-DEMO` / `student@arete.local`), Voice Physics Tutor (`/student/voice`), and Institution Faculty/Admin Dashboard (`/dashboard`).
