-- ============================================================================
-- ARETE — PHASE 2: DOCUMENT INGESTION, CURRICULUM DRAFTS & REVIEW WORKFLOW
-- Extends Phase 1 schema without recreating existing tables.
-- ============================================================================

SET search_path = public, extensions;

-- ----------------------------------------------------------------------------
-- 1. Extend Curriculum Hierarchy with Source Document Provenance
-- ----------------------------------------------------------------------------
ALTER TABLE public.subjects
  ADD COLUMN IF NOT EXISTS source_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_pages int[] NOT NULL DEFAULT '{}'::int[];

ALTER TABLE public.chapters
  ADD COLUMN IF NOT EXISTS source_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_pages int[] NOT NULL DEFAULT '{}'::int[];

ALTER TABLE public.learning_objectives
  ADD COLUMN IF NOT EXISTS source_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL;

-- ----------------------------------------------------------------------------
-- 2. Extend Document Pages & Chunks for Slides/Sections & Deduplication
-- ----------------------------------------------------------------------------
ALTER TABLE public.document_pages
  ADD COLUMN IF NOT EXISTS unit_label text NOT NULL DEFAULT 'Page',
  ADD COLUMN IF NOT EXISTS heading text;

ALTER TABLE public.document_chunks
  ADD COLUMN IF NOT EXISTS unit_label text NOT NULL DEFAULT 'Page';

-- Enforce uniqueness per course for active institutional documents with identical SHA-256
CREATE UNIQUE INDEX IF NOT EXISTS idx_documents_course_sha256_unique
  ON public.documents(course_id, sha256_hash)
  WHERE sha256_hash IS NOT NULL
    AND scope = 'institutional'
    AND status <> 'failed';

-- ----------------------------------------------------------------------------
-- 3. Curriculum Drafts & Review Audit Trail (Never Auto-Published)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.curriculum_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  document_id uuid NOT NULL UNIQUE REFERENCES public.documents(id) ON DELETE CASCADE,
  job_id uuid REFERENCES public.ingestion_jobs(id) ON DELETE SET NULL,
  status public.curriculum_review_status NOT NULL DEFAULT 'needs_review',
  ai_provider text NOT NULL DEFAULT 'dev_fallback',
  ai_model text NOT NULL DEFAULT 'heuristic-v1',
  is_fallback boolean NOT NULL DEFAULT false,
  structured_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  edited_payload jsonb,
  review_notes text,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_curriculum_drafts_course_status
  ON public.curriculum_drafts(course_id, status);

CREATE TABLE IF NOT EXISTS public.curriculum_review_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id uuid NOT NULL REFERENCES public.curriculum_drafts(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES public.profiles(id),
  action text NOT NULL CHECK (action IN ('generated', 'edited', 'approved', 'rejected', 'published')),
  notes text,
  snapshot jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_review_events_draft ON public.curriculum_review_events(draft_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_curriculum_drafts_updated_at ON public.curriculum_drafts;
CREATE TRIGGER trg_curriculum_drafts_updated_at
  BEFORE UPDATE ON public.curriculum_drafts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. RLS Policies for Phase 2 Tables & Institution Onboarding RPC
-- ----------------------------------------------------------------------------
ALTER TABLE public.curriculum_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_review_events ENABLE ROW LEVEL SECURITY;

-- Only authorized course managers (faculty/institution_admin) can inspect or edit drafts
CREATE POLICY curriculum_drafts_manage ON public.curriculum_drafts
  FOR ALL
  USING (public.can_manage_course(course_id))
  WITH CHECK (public.can_manage_course(course_id));

CREATE POLICY curriculum_review_events_select ON public.curriculum_review_events
  FOR SELECT USING (public.can_manage_course(course_id));

CREATE POLICY curriculum_review_events_insert ON public.curriculum_review_events
  FOR INSERT WITH CHECK (
    actor_id = auth.uid()
    AND public.can_manage_course(course_id)
  );

-- Allow course managers to enqueue ingestion jobs for their courses
CREATE POLICY ingestion_jobs_insert_manager ON public.ingestion_jobs
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.id = document_id
        AND (
          (d.scope = 'institutional' AND public.can_manage_course(d.course_id))
          OR (d.scope = 'student_supplementary' AND d.uploaded_by = auth.uid())
        )
    )
  );

-- Atomic RPC for creating a new institution and assigning the creator as active institution_admin
CREATE OR REPLACE FUNCTION public.create_institution_with_membership(
  p_name text,
  p_slug text,
  p_code text,
  p_domain text DEFAULT NULL,
  p_role public.user_role DEFAULT 'institution_admin'
)
RETURNS public.institutions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_inst public.institutions;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: authentication required' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.institutions (name, slug, code, domain)
  VALUES (trim(p_name), lower(trim(p_slug)), upper(trim(p_code)), NULLIF(trim(COALESCE(p_domain, '')), ''))
  RETURNING * INTO v_inst;

  INSERT INTO public.institution_memberships (institution_id, user_id, role, status)
  VALUES (v_inst.id, v_user_id, p_role, 'active');

  RETURN v_inst;
END;
$$;
