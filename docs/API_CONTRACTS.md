# Arete — API Contracts (Phases 1–6)

All responses from `services/ai-processor` and Supabase Edge Functions follow the unified envelope defined in `packages/shared/src/api.ts`:

```json
{
  "ok": true,
  "data": { ... },
  "error": null
}
```

Error envelope:

```json
{
  "ok": false,
  "data": null,
  "error": {
    "code": "UNAUTHORIZED | FORBIDDEN | NOT_FOUND | PHASE_NOT_IMPLEMENTED | SERVICE_UNAVAILABLE",
    "message": "Human-readable explanation",
    "details": {}
  }
}
```

Field casing across JSON APIs uses `camelCase` to align 1:1 with `@arete/shared` TypeScript definitions and FastAPI Pydantic `CamelModel` aliases.

---

## 1. FastAPI AI & Document Service (`/api/v1`)

Base URL (local): `http://127.0.0.1:8000/api/v1`

### `GET /health`
- **Auth:** Public
- **Response (`200`):** `ServiceHealthResponse`
  - Reports `service`, `status`, `phase`, `version`, `timestamp`, and non-secret `capabilities` (`supabaseConfigured`, `sarvamConfigured`, `llmConfigured`, `embeddingConfigured`, `ocrEngine`, `devAuthFallback`, `pymupdfAvailable`, `tesseractAvailable`).

### `GET /auth/me`
- **Auth:** `Authorization: Bearer <supabase_access_token>`
- **Response (`200`):** `AuthenticatedActorResponse` (`userId`, `email`, `institutionId`, `role`)
- **Errors:** `401 UNAUTHORIZED` when missing/invalid JWT; `503 SERVICE_UNAVAILABLE` when auth verification settings are unconfigured.

### `POST /documents/upload` & `POST /documents/ingest` *(Implemented in Phase 2)*
- **Auth:** Bearer JWT (`faculty` or `institution_admin` for `scope: "institutional"`; enrolled `student` for `scope: "student_supplementary"`)
- **Upload Validation:** Extension, MIME, size (`50 MB` institutional / `25 MB` student), SHA-256 deduplication (`duplicateOfDocumentId`), private storage upload, and async `ingestion_jobs` enqueue.

### `POST /voice/sessions`, `POST /voice/sessions/{id}/transcribe`, `POST /voice/turns`, `POST /voice/sessions/{id}/complete` *(Implemented in Phase 4)*
- **Auth:** Bearer JWT (enrolled `student` owning the session; cross-student access returns `403 FORBIDDEN`)
- **Pipeline:** Server-side WAV/M4A/WebM/MP3 validation + silence check -> Sarvam Saaras v4 (`<=30s` sync / `>30s` batch) -> raw student audio deletion -> student transcript confirmation -> curriculum-grounded RAG + Diagnostic/Teaching response -> deterministic longitudinal mastery evaluation -> Bulbul v4 Flash TTS WAV or text fallback.

### `GET /student/dashboard`, `/student/courses/{id}`, `/student/topics/{id}`, `/student/progress`, `/student/objectives/{id}/history` *(Implemented in Phases 3 & 5)*
- **Auth:** Bearer JWT (enrolled `student`; `403` for non-enrolled or faculty callers on private longitudinal endpoints).

### `GET /analytics/institutions/overview`, `/analytics/courses/{id}`, `POST /analytics/courses/{id}/recompute`, `PATCH /analytics/interventions/{id}` *(Implemented in Phase 5)*
- **Auth:** Bearer JWT (`faculty` / `institution_admin` managing the institution/course); enforces k-anonymity cohort floor and excludes student PII/transcripts.

---

## 2. Supabase Database & RPC Interfaces

### Direct RLS-Protected Tables (via `@supabase/supabase-js`)
- `institutions`, `profiles`, `institution_memberships`
- `courses`, `course_enrollments`, `subjects`, `topics`, `topic_prerequisites`, `learning_objectives`
- `documents`, `ingestion_jobs`
- `voice_sessions`, `session_turns`, `diagnostic_reports`, `assessment_evidence`, `objective_mastery_states`

### Security-Definer RPCs
- `public.get_course_cohort_objective_summary(p_course_id uuid)` — Faculty/Admin aggregated cohort mastery counts (zero student PII).
- `public.match_document_chunks(p_query_embedding vector(1536), p_course_id uuid, p_topic_id uuid, p_match_count int)` — Scoped semantic retrieval enforcing course access and private supplementary document ownership.

---

## 3. Next.js Web Health Route (`/api/health`)

- `GET /api/health` returns web configuration readiness (Supabase URL/Anon key presence, AI API target URL, and live reachability probe to FastAPI `/api/v1/health` without exposing secrets).

---

## 4. Supabase Edge Functions

- `GET/POST /functions/v1/health` — Returns Edge Function runtime status and optional caller JWT authentication verification status.
