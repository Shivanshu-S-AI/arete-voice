# Arete — Database Schema, Roles & Access Rules

Source migrations:
- [supabase/migrations/202611300001_phase1_core_schema.sql](../supabase/migrations/202611300001_phase1_core_schema.sql)
- [supabase/migrations/202611300002_phase1_storage_buckets.sql](../supabase/migrations/202611300002_phase1_storage_buckets.sql)
- [supabase/migrations/202611300003_phase2_ingestion_and_review.sql](../supabase/migrations/202611300003_phase2_ingestion_and_review.sql)
- [supabase/migrations/202611300004_phase3_student_enrolment_and_learning.sql](../supabase/migrations/202611300004_phase3_student_enrolment_and_learning.sql)
- [supabase/migrations/202611300005_phase4_voice_and_diagnostics.sql](../supabase/migrations/202611300005_phase4_voice_and_diagnostics.sql)
- [supabase/migrations/202611300006_phase5_learner_intelligence_and_analytics.sql](../supabase/migrations/202611300006_phase5_learner_intelligence_and_analytics.sql)
- [supabase/migrations/202611300007_phase6_storage_and_integrity_fixes.sql](../supabase/migrations/202611300007_phase6_storage_and_integrity_fixes.sql)

## 1. Entity Relationship Hierarchy

```
auth.users ──(1:1 trigger)──▶ profiles
                                 │
institutions ◀──(M:N via institution_memberships: role, status)──┘
     │
     ├──▶ programmes (optional grouping) ──▶ courses (status: draft|published|archived)
     │                                          ├──▶ course_instructors (faculty assignment)
     │                                          ├──▶ course_enrollments (student roster)
     │                                          └──▶ subjects
     │                                                 ├──▶ chapters (optional grouping)
     │                                                 └──▶ topics ◀── topic_prerequisites
     │                                                        └──▶ learning_objectives
     │
     ├──▶ documents (scope: institutional | student_supplementary)
     │       ├──▶ document_pages (PyMuPDF / OCR text + confidence)
     │       ├──▶ document_chunks (pgvector vector(1536) + HNSW index)
     │       └──▶ ingestion_jobs
     │
     └──▶ voice_sessions ──▶ session_turns
               └──▶ diagnostic_reports ──▶ assessment_evidence ──▶ objective_mastery_states
```

## 2. Core Tables Summary

| Domain | Tables | Key Constraints & Indexes |
| --- | --- | --- |
| **Identity & Institutions** | `institutions`, `profiles`, `institution_memberships` | `slug` unique, `code` unique, `unique(institution_id, user_id)`, trigger `on_auth_user_created` auto-provisions `profiles` |
| **Programmes & Courses** | `programmes`, `courses`, `course_instructors`, `course_enrollments`, `course_enrollment_codes` | `unique(institution_id, code)` on programmes, `unique(institution_id, code, academic_term)` on courses, `unique(course_id, student_id)` on enrollments, uppercase `code` unique on `course_enrollment_codes` (faculty/admin-only RLS + `redeem_course_enrollment_code` security-definer RPC) |
| **Curriculum Hierarchy** | `subjects`, `chapters`, `topics`, `topic_prerequisites`, `learning_objectives` | Ordered via `sort_order`, gated by `review_status` (`draft`, `needs_review`, `approved`, `published`), self-loop check `topic_id <> prerequisite_topic_id` |
| **Documents & Retrieval** | `documents`, `document_pages`, `document_chunks`, `ingestion_jobs`, `curriculum_drafts`, `curriculum_review_events` | `scope` separates `'institutional'` from `'student_supplementary'`; partial unique index `idx_documents_course_sha256_unique`; `UNIQUE(document_id)` on `curriculum_drafts` for idempotent re-structuring; HNSW cosine index `idx_chunks_embedding_hnsw` on `vector(1536)` |
| **Student Activity & Diagnostics** | `student_topic_activity`, `voice_sessions`, `session_turns`, `diagnostic_reports`, `assessment_evidence`, `objective_mastery_states` | `unique(student_id, topic_id)` on activity (`Continue Learning`), `voice_sessions` tracks `learning_mode`, `selected_objective_ids`, `max_turns`, `stop_reason`; `unique(session_id, turn_index)` and partial `unique(session_id, client_turn_id)` on turns with `processing_status` + `audio_deleted_at`; `assessment_evidence.report_id` nullable for turn-by-turn persistence; `unique(session_id)` on reports; `unique(student_id, objective_id)` on mastery states |
| **Course Chunk Text Retrieval** | RPC `public.search_course_chunks_text(p_course_id, p_query, p_topic_id, p_limit)` | `SECURITY DEFINER` function enforcing `can_access_course(p_course_id)` and scoping results to published `institutional` chunks or `student_supplementary` chunks owned by `auth.uid()` |

## 3. Roles & Permissions Model

Roles are defined in PostgreSQL enum `public.user_role` and mirrored in `packages/shared/src/auth.ts`:

- **`institution_admin`**: Full administrative control within their `institution_id` (manage memberships, programmes, courses, curriculum, institutional documents, and aggregated cohort analytics).
- **`faculty`**: Create/manage courses they own or are assigned to (`course_instructors`), upload institutional documents, edit/approve/publish curriculum (`subjects`, `chapters`, `topics`, `learning_objectives`), and view aggregated cohort insights.
- **`student`**: View only `published` courses where actively enrolled (`course_enrollments.status = 'active'`), read `published` curriculum & institutional materials, manage their own `student_supplementary` documents, and run/read their own voice sessions, diagnostic reports, and mastery states.

## 4. Row Level Security (RLS) & Helper Functions

To prevent infinite recursion in RLS policies across `courses`, `course_enrollments`, and `institution_memberships`, authorization uses `STABLE SECURITY DEFINER` helper functions (`SET search_path = public, auth`):

- `public.is_institution_member(p_institution_id, p_roles)`
- `public.can_manage_course(p_course_id)`
- `public.is_enrolled_in_course(p_course_id)`
- `public.can_access_course(p_course_id)`

### Key Access Rules

1. **Course & Curriculum Isolation**: Students only see rows where `can_access_course(course_id)` is true AND `courses.status = 'published'` AND `review_status = 'published'`. Draft/unreviewed curriculum stays invisible to students until published by faculty.
2. **Supplementary Upload Isolation**: `student_supplementary` documents and chunks are visible ONLY to `uploaded_by = auth.uid()` / `owner_user_id = auth.uid()` inside `match_document_chunks` and `documents` policies.
3. **Student Diagnostic Privacy**: `voice_sessions`, `session_turns`, `diagnostic_reports`, `assessment_evidence`, `objective_mastery_states`, `learning_objective_state_history`, and `learner_recommendations` permit `SELECT` strictly for `student_id = auth.uid()`.
4. **Scoped RAG Retrieval (`search_course_chunks_text`)**: Security-definer text search RPC verifies `can_access_course(p_course_id)` and restricts results strictly to `institutional` chunks whose parent document has `status = 'published'` or `student_supplementary` chunks owned by `auth.uid()`.
5. **Faculty Cohort Aggregation & Privacy Thresholds**: Faculty query aggregated insights (`get_course_cohort_objective_summary`, `get_course_cohort_period_series`, `misconception_clusters`, `faculty_intervention_recommendations`) gated by `can_manage_course(p_course_id)`, enforcing `institutions.analytics_min_cohort_size` suppression with zero student PII or private transcript excerpts.

## 5. Storage Buckets

Defined in `202611300002_phase1_storage_buckets.sql` and aligned in `202611300007_phase6_storage_and_integrity_fixes.sql`:
- `academic-documents` (private, 50 MiB limit; allows PDF, DOCX, PPTX, TXT, MD, PNG, JPEG, and API-validated octet-stream): `{institution_id}/{course_id}/institutional/{document_id}/{filename}`
- `student-documents` (private, 25 MiB limit; allows PDF, TXT, MD, PNG, JPEG, and API-validated octet-stream): `{institution_id}/{course_id}/students/{user_id}/{document_id}/{filename}`
- `voice-audio` (private, 25 MiB limit; WAV/MP3/MP4/M4A/WebM/OGG): `{institution_id}/{student_id}/{session_id}/{turn_file}`
