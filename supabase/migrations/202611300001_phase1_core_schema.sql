-- ============================================================================
-- ARETE — PHASE 1 CORE SCHEMA, PGVECTOR KNOWLEDGE STORE, AND RLS FOUNDATION
-- ============================================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector" WITH SCHEMA extensions;

-- Ensure vector operators are resolvable on default search_path
SET search_path = public, extensions;

-- ----------------------------------------------------------------------------
-- Enums
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.user_role AS ENUM ('institution_admin', 'faculty', 'student');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.membership_status AS ENUM ('active', 'invited', 'suspended');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.language_preference AS ENUM ('en', 'hi', 'hi-en');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.course_status AS ENUM ('draft', 'published', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.enrollment_status AS ENUM ('active', 'completed', 'dropped');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.document_scope AS ENUM ('institutional', 'student_supplementary');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.document_status AS ENUM (
    'uploaded',
    'queued',
    'extracting',
    'ocr_processing',
    'structuring',
    'ready_for_review',
    'published',
    'failed'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.curriculum_review_status AS ENUM ('draft', 'needs_review', 'approved', 'published');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.objective_mastery_state AS ENUM ('not_yet_assessed', 'uncertain', 'emerging', 'demonstrated');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.voice_session_status AS ENUM ('active', 'paused', 'completed', 'abandoned', 'error_fallback');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.interaction_modality AS ENUM ('voice', 'text_fallback', 'mixed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.evidence_classification AS ENUM (
    'demonstrated',
    'incomplete_reasoning',
    'uncertain',
    'possible_misconception',
    'insufficient_evidence'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- Shared Trigger Function: updated_at
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. Identity & Institutional Structure
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.institutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) >= 2),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  code text NOT NULL UNIQUE CHECK (char_length(trim(code)) >= 3),
  domain text,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text,
  email text NOT NULL,
  avatar_url text,
  preferred_language public.language_preference NOT NULL DEFAULT 'en',
  onboarding_completed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.institution_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role public.user_role NOT NULL,
  status public.membership_status NOT NULL DEFAULT 'active',
  department text,
  external_student_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institution_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_memberships_user ON public.institution_memberships(user_id, status);
CREATE INDEX IF NOT EXISTS idx_memberships_inst_role ON public.institution_memberships(institution_id, role, status);

-- Auto-create profile row when a Supabase Auth user signs up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', NULL)
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 2. Programmes, Courses, Instructors, Enrollments & Curriculum Hierarchy
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.programmes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (char_length(trim(code)) >= 2),
  title text NOT NULL CHECK (char_length(trim(title)) >= 2),
  description text,
  degree_level text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institution_id, code)
);

CREATE INDEX IF NOT EXISTS idx_programmes_institution ON public.programmes(institution_id);

CREATE TABLE IF NOT EXISTS public.courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  programme_id uuid REFERENCES public.programmes(id) ON DELETE SET NULL,
  code text NOT NULL CHECK (char_length(trim(code)) >= 2),
  title text NOT NULL CHECK (char_length(trim(title)) >= 2),
  description text,
  academic_term text,
  status public.course_status NOT NULL DEFAULT 'draft',
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institution_id, code, academic_term)
);

CREATE INDEX IF NOT EXISTS idx_courses_institution_status ON public.courses(institution_id, status);
CREATE INDEX IF NOT EXISTS idx_courses_programme ON public.courses(programme_id);

CREATE TABLE IF NOT EXISTS public.course_instructors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.course_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status public.enrollment_status NOT NULL DEFAULT 'active',
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_enrollments_student ON public.course_enrollments(student_id, status);
CREATE INDEX IF NOT EXISTS idx_enrollments_course ON public.course_enrollments(course_id, status);

CREATE TABLE IF NOT EXISTS public.subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  sort_order int NOT NULL DEFAULT 0,
  review_status public.curriculum_review_status NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subjects_course ON public.subjects(course_id, sort_order);

CREATE TABLE IF NOT EXISTS public.chapters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  sort_order int NOT NULL DEFAULT 0,
  review_status public.curriculum_review_status NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chapters_subject ON public.chapters(subject_id, sort_order);

-- ----------------------------------------------------------------------------
-- 3. Academic Documents, OCR Pages & pgvector Chunks
-- (Declared before topics/objectives so topics can reference source_document_id)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  subject_id uuid REFERENCES public.subjects(id) ON DELETE SET NULL,
  topic_id uuid, -- FK added after topics table creation
  uploaded_by uuid NOT NULL REFERENCES public.profiles(id),
  scope public.document_scope NOT NULL DEFAULT 'institutional',
  title text NOT NULL,
  original_filename text NOT NULL,
  mime_type text NOT NULL,
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0),
  sha256_hash text,
  storage_bucket text NOT NULL,
  storage_path text NOT NULL,
  page_count int,
  status public.document_status NOT NULL DEFAULT 'uploaded',
  ocr_used boolean NOT NULL DEFAULT false,
  extraction_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_message text,
  processed_at timestamptz,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_documents_course_scope_status ON public.documents(course_id, scope, status);
CREATE INDEX IF NOT EXISTS idx_documents_uploader ON public.documents(uploaded_by, scope);

CREATE TABLE IF NOT EXISTS public.topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  chapter_id uuid REFERENCES public.chapters(id) ON DELETE SET NULL,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  summary text,
  sort_order int NOT NULL DEFAULT 0,
  estimated_minutes int,
  review_status public.curriculum_review_status NOT NULL DEFAULT 'draft',
  source_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  source_pages int[] NOT NULL DEFAULT '{}'::int[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_topics_subject ON public.topics(subject_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_topics_chapter ON public.topics(chapter_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_topics_course_review ON public.topics(course_id, review_status);

ALTER TABLE public.documents
  DROP CONSTRAINT IF EXISTS fk_documents_topic;
ALTER TABLE public.documents
  ADD CONSTRAINT fk_documents_topic
  FOREIGN KEY (topic_id) REFERENCES public.topics(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.topic_prerequisites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  prerequisite_topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  rationale text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (topic_id, prerequisite_topic_id),
  CHECK (topic_id <> prerequisite_topic_id)
);

CREATE TABLE IF NOT EXISTS public.learning_objectives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  code text,
  statement text NOT NULL,
  bloom_level text,
  key_concepts text[] NOT NULL DEFAULT '{}'::text[],
  common_misconceptions text[] NOT NULL DEFAULT '{}'::text[],
  assessment_criteria jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order int NOT NULL DEFAULT 0,
  review_status public.curriculum_review_status NOT NULL DEFAULT 'draft',
  source_pages int[] NOT NULL DEFAULT '{}'::int[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_objectives_topic ON public.learning_objectives(topic_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_objectives_course_review ON public.learning_objectives(course_id, review_status);

CREATE TABLE IF NOT EXISTS public.document_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  page_number int NOT NULL CHECK (page_number >= 1),
  extracted_text text NOT NULL DEFAULT '',
  extraction_method text NOT NULL CHECK (extraction_method IN ('pymupdf', 'ocr', 'hybrid')),
  ocr_confidence numeric(4, 3),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, page_number)
);

CREATE TABLE IF NOT EXISTS public.document_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  topic_id uuid REFERENCES public.topics(id) ON DELETE SET NULL,
  scope public.document_scope NOT NULL DEFAULT 'institutional',
  owner_user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  page_number int CHECK (page_number >= 1),
  chunk_index int NOT NULL CHECK (chunk_index >= 0),
  content text NOT NULL,
  token_count int,
  embedding extensions.vector(1536),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_chunks_course_topic_scope ON public.document_chunks(course_id, topic_id, scope);
CREATE INDEX IF NOT EXISTS idx_chunks_embedding_hnsw
  ON public.document_chunks USING hnsw (embedding extensions.vector_cosine_ops)
  WHERE embedding IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.ingestion_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  batch_id uuid,
  status public.document_status NOT NULL DEFAULT 'queued',
  attempt_count int NOT NULL DEFAULT 0,
  started_at timestamptz,
  finished_at timestamptz,
  error_detail text,
  worker_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ingestion_jobs_status ON public.ingestion_jobs(status, created_at);

-- ----------------------------------------------------------------------------
-- 4. Voice Sessions, Turns, Diagnostic Reports & Assessment Evidence
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.voice_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  status public.voice_session_status NOT NULL DEFAULT 'active',
  modality public.interaction_modality NOT NULL DEFAULT 'voice',
  language_mode public.language_preference NOT NULL DEFAULT 'en',
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  last_active_at timestamptz NOT NULL DEFAULT now(),
  turn_count int NOT NULL DEFAULT 0,
  fallback_reason text,
  context_summary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_voice_sessions_student ON public.voice_sessions(student_id, course_id, started_at DESC);

CREATE TABLE IF NOT EXISTS public.session_turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.voice_sessions(id) ON DELETE CASCADE,
  turn_index int NOT NULL CHECK (turn_index >= 0),
  speaker text NOT NULL CHECK (speaker IN ('student', 'tutor')),
  modality text NOT NULL CHECK (modality IN ('voice', 'text')),
  audio_storage_path text,
  raw_transcript text,
  edited_transcript text,
  transcript_confidence numeric(4, 3),
  detected_language public.language_preference,
  assistant_response_text text,
  tts_audio_path text,
  cited_chunk_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  cited_pages jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_objective_id uuid REFERENCES public.learning_objectives(id) ON DELETE SET NULL,
  diagnostic_signal jsonb NOT NULL DEFAULT '{}'::jsonb,
  latency_ms int,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, turn_index)
);

CREATE TABLE IF NOT EXISTS public.diagnostic_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL UNIQUE REFERENCES public.voice_sessions(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  overall_summary text NOT NULL,
  strengths jsonb NOT NULL DEFAULT '[]'::jsonb,
  gaps jsonb NOT NULL DEFAULT '[]'::jsonb,
  suspected_misconceptions jsonb NOT NULL DEFAULT '[]'::jsonb,
  recommended_next_steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  confidence_level numeric(4, 3) NOT NULL CHECK (confidence_level >= 0 AND confidence_level <= 1),
  insufficient_evidence_flag boolean NOT NULL DEFAULT false,
  model_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_diagnostic_reports_student ON public.diagnostic_reports(student_id, course_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.assessment_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.diagnostic_reports(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.voice_sessions(id) ON DELETE CASCADE,
  turn_id uuid REFERENCES public.session_turns(id) ON DELETE SET NULL,
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  objective_id uuid NOT NULL REFERENCES public.learning_objectives(id) ON DELETE CASCADE,
  classification public.evidence_classification NOT NULL,
  confidence_score numeric(4, 3) NOT NULL CHECK (confidence_score >= 0 AND confidence_score <= 1),
  reasoning_summary text NOT NULL,
  quote_excerpt text,
  misconception_label text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_evidence_student_objective ON public.assessment_evidence(student_id, objective_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_evidence_course_objective ON public.assessment_evidence(course_id, objective_id, classification);

-- ----------------------------------------------------------------------------
-- 5. Persistent Objective-Level Mastery Intelligence
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.objective_mastery_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  objective_id uuid NOT NULL REFERENCES public.learning_objectives(id) ON DELETE CASCADE,
  state public.objective_mastery_state NOT NULL DEFAULT 'not_yet_assessed',
  confidence_score numeric(4, 3) NOT NULL DEFAULT 0 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  evidence_count int NOT NULL DEFAULT 0 CHECK (evidence_count >= 0),
  last_assessed_at timestamptz,
  last_evidence_id uuid REFERENCES public.assessment_evidence(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, objective_id)
);

CREATE INDEX IF NOT EXISTS idx_mastery_student_course ON public.objective_mastery_states(student_id, course_id, state);
CREATE INDEX IF NOT EXISTS idx_mastery_course_objective ON public.objective_mastery_states(course_id, objective_id, state);

-- Apply updated_at triggers
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'institutions',
    'profiles',
    'institution_memberships',
    'programmes',
    'courses',
    'course_enrollments',
    'subjects',
    'chapters',
    'topics',
    'learning_objectives',
    'documents',
    'ingestion_jobs',
    'voice_sessions',
    'objective_mastery_states'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 6. Security-Definer Authorization Helpers (Avoids RLS Recursion)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_institution_member(
  p_institution_id uuid,
  p_roles public.user_role[] DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.institution_memberships m
    WHERE m.institution_id = p_institution_id
      AND m.user_id = auth.uid()
      AND m.status = 'active'
      AND (p_roles IS NULL OR m.role = ANY(p_roles))
  );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_course(p_course_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.courses c
    JOIN public.institution_memberships m
      ON m.institution_id = c.institution_id
     AND m.user_id = auth.uid()
     AND m.status = 'active'
    WHERE c.id = p_course_id
      AND (
        m.role = 'institution_admin'
        OR (
          m.role = 'faculty'
          AND (
            c.created_by = auth.uid()
            OR EXISTS (
              SELECT 1 FROM public.course_instructors ci
              WHERE ci.course_id = c.id AND ci.user_id = auth.uid()
            )
          )
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_enrolled_in_course(p_course_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.course_enrollments e
    WHERE e.course_id = p_course_id
      AND e.student_id = auth.uid()
      AND e.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_course(p_course_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT public.can_manage_course(p_course_id)
    OR (
      public.is_enrolled_in_course(p_course_id)
      AND EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.id = p_course_id AND c.status = 'published'
      )
    );
$$;

-- ----------------------------------------------------------------------------
-- 7. Row Level Security (RLS) Enablement & Policies
-- ----------------------------------------------------------------------------
ALTER TABLE public.institutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institution_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.programmes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_instructors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chapters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.topic_prerequisites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_objectives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingestion_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_turns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diagnostic_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.objective_mastery_states ENABLE ROW LEVEL SECURITY;

-- Profiles: own profile only
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT USING (id = auth.uid());
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- Institutions: visible to active members; manageable by institution_admin
CREATE POLICY institutions_select_member ON public.institutions
  FOR SELECT USING (public.is_institution_member(id));
CREATE POLICY institutions_update_admin ON public.institutions
  FOR UPDATE USING (public.is_institution_member(id, ARRAY['institution_admin']::public.user_role[]));

-- Institution memberships: own membership visible, admins manage their institution
CREATE POLICY memberships_select_own_or_admin ON public.institution_memberships
  FOR SELECT USING (
    user_id = auth.uid()
    OR public.is_institution_member(institution_id, ARRAY['institution_admin']::public.user_role[])
  );
CREATE POLICY memberships_manage_admin ON public.institution_memberships
  FOR ALL
  USING (public.is_institution_member(institution_id, ARRAY['institution_admin']::public.user_role[]))
  WITH CHECK (public.is_institution_member(institution_id, ARRAY['institution_admin']::public.user_role[]));

-- Programmes: visible to institution members; manageable by institution_admin / faculty
CREATE POLICY programmes_select_member ON public.programmes
  FOR SELECT USING (public.is_institution_member(institution_id));
CREATE POLICY programmes_manage_staff ON public.programmes
  FOR ALL
  USING (public.is_institution_member(institution_id, ARRAY['institution_admin', 'faculty']::public.user_role[]))
  WITH CHECK (public.is_institution_member(institution_id, ARRAY['institution_admin', 'faculty']::public.user_role[]));

-- Courses: managers see all; enrolled students see published only
CREATE POLICY courses_select_accessible ON public.courses
  FOR SELECT USING (public.can_access_course(id));
CREATE POLICY courses_insert_faculty_or_admin ON public.courses
  FOR INSERT WITH CHECK (
    created_by = auth.uid()
    AND public.is_institution_member(institution_id, ARRAY['institution_admin', 'faculty']::public.user_role[])
  );
CREATE POLICY courses_update_manager ON public.courses
  FOR UPDATE USING (public.can_manage_course(id)) WITH CHECK (public.can_manage_course(id));
CREATE POLICY courses_delete_manager ON public.courses
  FOR DELETE USING (public.can_manage_course(id));

-- Course instructors
CREATE POLICY course_instructors_select ON public.course_instructors
  FOR SELECT USING (public.can_access_course(course_id));
CREATE POLICY course_instructors_manage ON public.course_instructors
  FOR ALL USING (public.can_manage_course(course_id)) WITH CHECK (public.can_manage_course(course_id));

-- Course enrollments: students see own enrollment; managers manage course roster
CREATE POLICY enrollments_select ON public.course_enrollments
  FOR SELECT USING (student_id = auth.uid() OR public.can_manage_course(course_id));
CREATE POLICY enrollments_manage ON public.course_enrollments
  FOR ALL USING (public.can_manage_course(course_id)) WITH CHECK (public.can_manage_course(course_id));

-- Subjects / Topics / Prerequisites / Objectives:
-- Managers see all review states; enrolled students see ONLY 'published'
CREATE POLICY subjects_select ON public.subjects
  FOR SELECT USING (
    public.can_manage_course(course_id)
    OR (public.can_access_course(course_id) AND review_status = 'published')
  );
CREATE POLICY subjects_manage ON public.subjects
  FOR ALL USING (public.can_manage_course(course_id)) WITH CHECK (public.can_manage_course(course_id));

CREATE POLICY chapters_select ON public.chapters
  FOR SELECT USING (
    public.can_manage_course(course_id)
    OR (public.can_access_course(course_id) AND review_status = 'published')
  );
CREATE POLICY chapters_manage ON public.chapters
  FOR ALL USING (public.can_manage_course(course_id)) WITH CHECK (public.can_manage_course(course_id));

CREATE POLICY topics_select ON public.topics
  FOR SELECT USING (
    public.can_manage_course(course_id)
    OR (public.can_access_course(course_id) AND review_status = 'published')
  );
CREATE POLICY topics_manage ON public.topics
  FOR ALL USING (public.can_manage_course(course_id)) WITH CHECK (public.can_manage_course(course_id));

CREATE POLICY topic_prereqs_select ON public.topic_prerequisites
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.topics t
      WHERE t.id = topic_id
        AND (public.can_manage_course(t.course_id) OR (public.can_access_course(t.course_id) AND t.review_status = 'published'))
    )
  );
CREATE POLICY topic_prereqs_manage ON public.topic_prerequisites
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.topics t WHERE t.id = topic_id AND public.can_manage_course(t.course_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.topics t WHERE t.id = topic_id AND public.can_manage_course(t.course_id)));

CREATE POLICY objectives_select ON public.learning_objectives
  FOR SELECT USING (
    public.can_manage_course(course_id)
    OR (public.can_access_course(course_id) AND review_status = 'published')
  );
CREATE POLICY objectives_manage ON public.learning_objectives
  FOR ALL USING (public.can_manage_course(course_id)) WITH CHECK (public.can_manage_course(course_id));

-- Documents:
-- Institutional: managers see all; enrolled students see published institutional docs
-- Student supplementary: strictly private to uploaded_by = auth.uid() within accessible course
CREATE POLICY documents_select ON public.documents
  FOR SELECT USING (
    (scope = 'institutional' AND (public.can_manage_course(course_id) OR (public.can_access_course(course_id) AND status = 'published')))
    OR (scope = 'student_supplementary' AND uploaded_by = auth.uid() AND public.can_access_course(course_id))
  );

CREATE POLICY documents_insert ON public.documents
  FOR INSERT WITH CHECK (
    uploaded_by = auth.uid()
    AND (
      (scope = 'institutional' AND public.can_manage_course(course_id))
      OR (scope = 'student_supplementary' AND public.can_access_course(course_id))
    )
  );

CREATE POLICY documents_update ON public.documents
  FOR UPDATE USING (
    (scope = 'institutional' AND public.can_manage_course(course_id))
    OR (scope = 'student_supplementary' AND uploaded_by = auth.uid())
  );

CREATE POLICY documents_delete ON public.documents
  FOR DELETE USING (
    (scope = 'institutional' AND public.can_manage_course(course_id))
    OR (scope = 'student_supplementary' AND uploaded_by = auth.uid())
  );

-- Document pages & chunks mirror document access rules
CREATE POLICY doc_pages_select ON public.document_pages
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.id = document_id
        AND (
          (d.scope = 'institutional' AND (public.can_manage_course(d.course_id) OR (public.can_access_course(d.course_id) AND d.status = 'published')))
          OR (d.scope = 'student_supplementary' AND d.uploaded_by = auth.uid())
        )
    )
  );

CREATE POLICY doc_chunks_select ON public.document_chunks
  FOR SELECT USING (
    (scope = 'institutional' AND (public.can_manage_course(course_id) OR (public.can_access_course(course_id) AND EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND d.status = 'published'))))
    OR (scope = 'student_supplementary' AND owner_user_id = auth.uid())
  );

CREATE POLICY ingestion_jobs_select ON public.ingestion_jobs
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.id = document_id
        AND (
          (d.scope = 'institutional' AND public.can_manage_course(d.course_id))
          OR (d.scope = 'student_supplementary' AND d.uploaded_by = auth.uid())
        )
    )
  );

-- Student-owned diagnostic & voice records (strict student privacy!)
CREATE POLICY voice_sessions_own ON public.voice_sessions
  FOR ALL
  USING (student_id = auth.uid())
  WITH CHECK (student_id = auth.uid() AND public.can_access_course(course_id));

CREATE POLICY session_turns_own ON public.session_turns
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.voice_sessions s WHERE s.id = session_id AND s.student_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.voice_sessions s WHERE s.id = session_id AND s.student_id = auth.uid()));

CREATE POLICY diagnostic_reports_own ON public.diagnostic_reports
  FOR SELECT USING (student_id = auth.uid());

CREATE POLICY assessment_evidence_own ON public.assessment_evidence
  FOR SELECT USING (student_id = auth.uid());

CREATE POLICY mastery_states_own ON public.objective_mastery_states
  FOR SELECT USING (student_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 8. Aggregated Faculty Cohort Analytics & Semantic Retrieval RPCs
-- ----------------------------------------------------------------------------
-- Privacy-preserving cohort summary for faculty/admins: aggregates counts per
-- objective without exposing individual student identifiers.
CREATE OR REPLACE FUNCTION public.get_course_cohort_objective_summary(p_course_id uuid)
RETURNS TABLE (
  course_id uuid,
  topic_id uuid,
  objective_id uuid,
  objective_statement text,
  total_students bigint,
  demonstrated_count bigint,
  emerging_count bigint,
  uncertain_count bigint,
  not_yet_assessed_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.can_manage_course(p_course_id) THEN
    RAISE EXCEPTION 'Forbidden: caller cannot access cohort analytics for course %', p_course_id
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    lo.course_id,
    lo.topic_id,
    lo.id AS objective_id,
    lo.statement AS objective_statement,
    COUNT(DISTINCT e.student_id) AS total_students,
    COUNT(*) FILTER (WHERE oms.state = 'demonstrated') AS demonstrated_count,
    COUNT(*) FILTER (WHERE oms.state = 'emerging') AS emerging_count,
    COUNT(*) FILTER (WHERE oms.state = 'uncertain') AS uncertain_count,
    COUNT(DISTINCT e.student_id)
      - COUNT(*) FILTER (WHERE oms.state IN ('demonstrated', 'emerging', 'uncertain')) AS not_yet_assessed_count
  FROM public.learning_objectives lo
  LEFT JOIN public.course_enrollments e
    ON e.course_id = lo.course_id AND e.status = 'active'
  LEFT JOIN public.objective_mastery_states oms
    ON oms.objective_id = lo.id AND oms.student_id = e.student_id
  WHERE lo.course_id = p_course_id
  GROUP BY lo.course_id, lo.topic_id, lo.id, lo.statement, lo.sort_order
  ORDER BY lo.sort_order ASC;
END;
$$;

-- Semantic retrieval RPC enforcing course access + supplementary-note isolation
CREATE OR REPLACE FUNCTION public.match_document_chunks(
  p_query_embedding extensions.vector(1536),
  p_course_id uuid,
  p_topic_id uuid DEFAULT NULL,
  p_match_count int DEFAULT 8
)
RETURNS TABLE (
  chunk_id uuid,
  document_id uuid,
  scope public.document_scope,
  page_number int,
  content text,
  similarity float
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, auth
AS $$
BEGIN
  IF NOT public.can_access_course(p_course_id) THEN
    RAISE EXCEPTION 'Forbidden: caller cannot retrieve materials for course %', p_course_id
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    dc.id AS chunk_id,
    dc.document_id,
    dc.scope,
    dc.page_number,
    dc.content,
    1 - (dc.embedding <=> p_query_embedding) AS similarity
  FROM public.document_chunks dc
  JOIN public.documents d ON d.id = dc.document_id
  WHERE dc.course_id = p_course_id
    AND dc.embedding IS NOT NULL
    AND (p_topic_id IS NULL OR dc.topic_id = p_topic_id)
    AND (
      (dc.scope = 'institutional' AND d.status = 'published')
      OR (dc.scope = 'student_supplementary' AND dc.owner_user_id = auth.uid())
    )
  ORDER BY dc.embedding <=> p_query_embedding
  LIMIT LEAST(GREATEST(p_match_count, 1), 25);
END;
$$;
