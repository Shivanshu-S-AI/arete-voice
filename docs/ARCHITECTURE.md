# Arete — System Architecture (Phases 1–6 Complete)

## 1. Architectural Overview

Arete consists of two client applications, one shared PostgreSQL/Auth/Storage plane, and one server-side AI & document orchestration plane:

```
┌──────────────────────────────┐     ┌──────────────────────────────┐
│  Student Mobile App (Expo)   │     │ Institution Dashboard (Next) │
│  apps/mobile                 │     │ apps/web                     │
│  - Expo Router, RN, TS       │     │ - Next.js App Router, TS     │
│  - TanStack Query            │     │ - Tailwind CSS + shadcn/ui   │
│  - Expo Audio + DocPicker    │     │ - Supabase SSR               │
└──────────────┬───────────────┘     └──────────────┬───────────────┘
               │                                    │
               │ Supabase Anon + User JWT           │ Supabase Anon + SSR Cookie JWT
               ├────────────────────┬───────────────┤
               ▼                    ▼               ▼
┌────────────────────────────┐   ┌──────────────────────────────────┐
│  Supabase Platform         │   │  FastAPI AI & Document Service   │
│  supabase/                 │   │  services/ai-processor           │
│  - Auth (JWT + Profiles)   │◄──┤  - PyMuPDF + OCR (Tesseract)     │
│  - Postgres + pgvector     │   │  - Chunking + Embeddings         │
│  - Row Level Security (RLS)│   │  - Sarvam STT / TTS Proxy        │
│  - Private Storage Buckets │   │  - Diagnostic LLM + Mastery Sync │
│  - Edge Functions (thin)   │   │  - Holds all AI & Sarvam keys    │
└────────────────────────────┘   └──────────────────────────────────┘
```

## 2. Strict Service Boundaries (No Duplicated Business Logic)

| Responsibility | Owner | Rationale |
| --- | --- | --- |
| Authentication, JWT issuance, `profiles` sync | Supabase Auth | Single identity source of truth across web & mobile |
| Institutional hierarchy, enrollments, curriculum CRUD, RLS | Supabase PostgreSQL | Enforced centrally at the database layer via RLS and security-definer helpers |
| Private file storage & signed URLs | Supabase Storage | Bucket policies isolate institutional vs student-supplementary vs audio objects |
| Thin Postgres/Auth triggers & invite hooks | Supabase Edge Functions | Low-latency database/auth-adjacent glue only |
| PDF extraction, OCR, chunking, embeddings, curriculum structuring | FastAPI (`services/ai-processor`) | Python ecosystem (`pymupdf`, OCR) + server-side embedding/LLM keys |
| Sarvam STT/TTS, RAG retrieval, diagnostic reasoning, mastery updates | FastAPI (`services/ai-processor`) | Keeps `SARVAM_API_KEY` and `LLM_API_KEY` strictly server-side; single diagnostic engine |
| Shared domain models, RBAC matrix, API DTOs | `packages/shared` (`@arete/shared`) | Prevents contract drift between Next.js, Expo, and FastAPI |

## 3. Institutional Hierarchy & RBAC Model

Roles are institution-scoped via `public.institution_memberships(institution_id, user_id, role, status)`:

1. **`institution_admin`**: Manages institution metadata, memberships, courses, curriculum, institutional documents, and aggregated cohort analytics.
2. **`faculty`**: Manages courses they created or are assigned to (`course_instructors`), uploads institutional documents, edits/reviews/publishes curriculum hierarchy (`programmes` → `courses` → `subjects` → `chapters` → `topics` → `learning_objectives` + `topic_prerequisites`), and views **aggregated cohort analytics** via `public.get_course_cohort_objective_summary(p_course_id)`.
3. **`student`**: Views only **published** courses they are actively enrolled in (`course_enrollments`), published curriculum/materials, private `student_supplementary` documents they uploaded, their own `voice_sessions` / `session_turns` / `diagnostic_reports` / `assessment_evidence`, and their own persistent `objective_mastery_states`.

### Privacy Boundary (Phase 5 Enforced at Schema Level)

- Individual student `voice_sessions`, `session_turns`, `diagnostic_reports`, `assessment_evidence`, and `objective_mastery_states` allow `SELECT` **only where `student_id = auth.uid()`**.
- Faculty access cohort insights through the security-definer RPC `public.get_course_cohort_objective_summary(p_course_id)` which verifies `public.can_manage_course(p_course_id)` and returns aggregated counts without student identifiers.

## 4. Relational Schema & pgvector Knowledge Store

Defined in [supabase/migrations/202611300001_phase1_core_schema.sql](../supabase/migrations/202611300001_phase1_core_schema.sql):

- **Identity**: `institutions`, `profiles`, `institution_memberships`
- **Academic & Curriculum**: `programmes`, `courses`, `course_instructors`, `course_enrollments`, `subjects`, `chapters`, `topics`, `topic_prerequisites`, `learning_objectives`
- **Documents & Knowledge**: `documents`, `document_pages` (with `unit_label`, `heading`), `document_chunks` (`vector(1536)` + HNSW cosine index), `ingestion_jobs`, `curriculum_drafts`, `curriculum_review_events`

## 6. Phase 2 Document Ingestion & Curriculum Review Flow

```
Upload (Next.js XHR + /api/proxy) ─▶ FastAPI /documents/upload (MIME/size/SHA-256 check)
  ─▶ Private Storage (academic-documents bucket / local dev store)
  ─▶ Persistent ingestion_jobs queue (status: queued)
  ─▶ IngestionWorker (lifespan async loop + startup recovery of interrupted jobs)
       ├─▶ Extract (PyMuPDF / python-docx / python-pptx / UTF-8) + Page/Slide provenance
       ├─▶ OCR Fallback (PyMuPDF pixmap + Tesseract when page text < 40 chars & binary present)
       ├─▶ Chunking + Optional Embeddings (pgvector when configured; text always preserved)
       └─▶ Modular Structurer (Live LLM JSON-validated or dev_fallback heuristic)
            └─▶ Upsert curriculum_drafts (status: needs_review; never auto-published)
  ─▶ Faculty Review UI (/dashboard/courses/[courseId]/documents/[documentId])
       └─▶ Edit / Approve / Reject / Idempotent Publish ─▶ subjects, chapters, topics, objectives, prerequisites
```

- **Local Development Persistence (`LocalDevRepository`):** When `SUPABASE_URL` is unconfigured and `DEV_LOCAL_FALLBACK=true` in `development`, `services/ai-processor` uses SQLite (`.dev-data/arete_dev.db`) + local private storage (`.dev-data/storage/`) and `apps/web` issues signed `HS256` session cookies via `/api/dev-session` (`Local Dev Mode` badge). Live Supabase PostgREST/Storage (`SupabaseRepository`) activates automatically when Supabase env variables are populated.
- **Voice & Diagnostics**: `voice_sessions`, `session_turns`, `diagnostic_reports`, `assessment_evidence`
- **Learner Intelligence**: `objective_mastery_states` (`not_yet_assessed` | `uncertain` | `emerging` | `demonstrated`)

### Retrieval vs Diagnostic Reasoning

- Semantic retrieval (`public.match_document_chunks`) grounds explanations and source page citations in published institutional material plus the student's own supplementary uploads (`owner_user_id = auth.uid()`).
- Diagnostic reasoning uses structured `learning_objectives`, `common_misconceptions`, and turn-by-turn `assessment_evidence` (`demonstrated`, `incomplete_reasoning`, `uncertain`, `possible_misconception`, `insufficient_evidence`). Insufficient evidence explicitly sets `insufficient_evidence_flag = true` instead of fabricating certainty.

## 7. Phase 3 Student Mobile Workflows & Security Boundaries

- **Session Persistence:** `apps/mobile` stores Supabase Auth sessions in `expo-secure-store` with automatic 1,800-byte chunking on iOS/Android (`localStorage` on web), paired with TanStack Query for server state and Zustand (`useStudyPrefsStore`) strictly for local UI preferences and retry queues.
- **Institution-Authorized Enrolment:** Students cannot self-enrol into arbitrary courses. Faculty/admins issue revocable course enrolment codes (`course_enrollment_codes`) or enrol registered emails on the course roster (`/dashboard/courses/[courseId]`). Redemption validates code expiry, usage caps, and `courses.status = 'published'` before creating active `institution_memberships` (`student`) and `course_enrollments` rows.
- **Curriculum & Document Separation:**
  - `Courses → Subjects → Chapters → Topics → Learning Objectives` expose only `published` curriculum entities alongside short-lived (120s) signed storage URLs and extracted `document_pages` citations.
  - Student supplementary uploads (`expo-document-picker` + `expo-image-picker`, max 25 MiB) route to the private `student-documents` bucket under `scope = 'student_supplementary'`, undergo OCR/chunking cleanly, and never generate or alter institutional `curriculum_drafts`.

## 8. Phase 4 Voice Interaction & Diagnostic Pipeline

```
Mobile (expo-audio RecordingPresets.HIGH_QUALITY / text fallback)
  ─▶ POST /api/v1/voice/sessions/{id}/transcribe (audio_validation: MIME/size/duration/PCM silence)
  ─▶ SarvamSttService (saaras:v4: sync <=30s or batch /job/v1 >30s, codemix for hi-en, technical keyterms)
  ─▶ Immediate Raw Student Audio Deletion (audio_deleted_at stamped, no permanent student audio retained)
  ─▶ Student Review & Edit UI (awaiting_confirmation; persisted for reload recovery)
  ─▶ POST /api/v1/voice/turns (idempotent via clientTurnId)
       ├─▶ AcademicContextRetriever (published institutional + student's own supplementary chunks via search_course_chunks_text / LocalDev SQLite)
       ├─▶ DiagnosticReasoningEngine (StructuredDiagnosticLLMOutput / dev_fallback; hallucinated objective IDs stripped; Teaching <-> Diagnostic adaptation; noise clarification)
       ├─▶ Persist assessment_evidence + deterministic compute_next_mastery_state -> objective_mastery_states
       └─▶ SarvamBulbulTtsService (bulbul:v4-flash) -> private turn TTS WAV (or graceful text fallback + retry endpoint POST /turns/{id}/tts)
```

- **State Machine (`useVoiceSessionController`):** Tracks `idle`, `requesting_permission`, `recording`, `uploading`, `transcribing`, `awaiting_confirmation`, `analysing`, `generating_speech`, `playing_response`, `waiting_for_student`, `paused`, `completed`, and `error`, supporting playback interruption to speak, replay, TTS retry, and browser/app reload session recovery.
- **Deterministic Mastery Aggregation (`evaluate_mastery_policy`):** Objective states (`not_yet_assessed`, `uncertain`, `emerging`, `demonstrated`) are calculated deterministically server-side from accumulated `assessment_evidence` rows across sessions.

## 9. Phase 5 Learner Intelligence & Faculty Analytics

- **Longitudinal Learner Profile (`learner_intelligence.py`):**
  - Preserves immutable turn-level `assessment_evidence` and appends every evaluation to `learning_objective_state_history` (`previous_state`, `new_state`, `reason`, `conflicting_signal`, `is_reassessment`, `policy_version = 'phase5-v1'`).
  - Policy rules ensure a single correct answer reaches at most `emerging`, a single partial slip does not erase established `demonstrated` mastery, and contradictory evidence flags `has_conflicting_evidence = true` + `uncertain` / reassessment guidance.
  - Synchronizes `learner_recommendations` (`revision`, `reassessment`, `prerequisite_review`) directly from real mastery gaps, conflict flags, `topic_prerequisites`, and document source pages; excludes unassessed objectives from `demonstratedAmongAssessedPercentage` metrics.
- **Privacy-Preserving Faculty Analytics (`faculty_analytics.py` & `/api/v1/analytics/*`):**
  - Reads structured counts, `objective_mastery_states`, `learning_objective_state_history`, `assessment_evidence` classifications, `misconception_clusters`, and `faculty_intervention_recommendations` — NEVER loads `session_turns` transcripts, raw audio, or student PII/verbatim utterances for faculty views.
  - Enforces configurable k-anonymity privacy floor (`institutions.analytics_min_cohort_size`, default `3`): cohorts with `1..(min_cohort - 1)` active learners suppress detailed distributions, period transitions, clusters, and interventions (`privacySuppressed = true`).
  - Groups cohort difficulties at `(objective_id, sub-pattern)` granularity (`>= 2` observations required before surfacing a misconception cluster) and suggests evidence-grounded pedagogical interventions (`re_explain`, `add_examples`, `revisit_prerequisite`, `classroom_discussion`, `follow_up_diagnostic`).
- **No Raw Audio Retention:** Student audio uploads are processed transiently and discarded immediately after transcription; `audio_deleted_at` records disposal on `session_turns`. Only synthesized tutor TTS WAV clips are cached transiently per turn.

## 5. Security & Secrets Hygiene

- `apps/web` and `apps/mobile` receive only `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `AI_API_URL`.
- `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `SARVAM_API_KEY`, `LLM_API_KEY`, and `EMBEDDING_API_KEY` are exclusively server-side inside `services/ai-processor` (and Edge Functions where applicable).
- Client-side Next.js routes never receive service-role keys.
