-- ============================================================================
-- ARETE — PHASE 4: VOICE SESSIONS, TURNS, ASSESSMENT EVIDENCE & DIAGNOSTICS
-- Extends Phase 1-3 tables cleanly without recreating existing schemas.
-- ============================================================================

SET search_path = public, extensions;

-- ----------------------------------------------------------------------------
-- 1. Extend voice_sessions with learning mode, target objectives, and stop policy
-- ----------------------------------------------------------------------------
ALTER TABLE public.voice_sessions
  ADD COLUMN IF NOT EXISTS learning_mode text NOT NULL DEFAULT 'diagnostic'
    CHECK (learning_mode IN ('teaching', 'diagnostic')),
  ADD COLUMN IF NOT EXISTS selected_objective_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  ADD COLUMN IF NOT EXISTS max_turns int NOT NULL DEFAULT 10 CHECK (max_turns BETWEEN 2 AND 30),
  ADD COLUMN IF NOT EXISTS stop_reason text;

-- ----------------------------------------------------------------------------
-- 2. Extend session_turns with idempotency, duration, status, and audio deletion audit
-- ----------------------------------------------------------------------------
ALTER TABLE public.session_turns
  ADD COLUMN IF NOT EXISTS client_turn_id text,
  ADD COLUMN IF NOT EXISTS duration_ms int CHECK (duration_ms IS NULL OR duration_ms >= 0),
  ADD COLUMN IF NOT EXISTS learning_mode text CHECK (learning_mode IN ('teaching', 'diagnostic')),
  ADD COLUMN IF NOT EXISTS processing_status text NOT NULL DEFAULT 'completed'
    CHECK (processing_status IN ('transcribing', 'awaiting_confirmation', 'analysing', 'completed', 'failed')),
  ADD COLUMN IF NOT EXISTS error_detail text,
  ADD COLUMN IF NOT EXISTS audio_deleted_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS idx_session_turns_client_idempotent
  ON public.session_turns(session_id, client_turn_id)
  WHERE client_turn_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 3. Allow turn-by-turn assessment_evidence before final diagnostic_reports generation
-- ----------------------------------------------------------------------------
ALTER TABLE public.assessment_evidence
  ALTER COLUMN report_id DROP NOT NULL;

ALTER TABLE public.assessment_evidence
  ADD COLUMN IF NOT EXISTS assessment_version text NOT NULL DEFAULT 'phase4-v1';

-- ----------------------------------------------------------------------------
-- 4. Semantic + Keyword Course Material Retrieval Helper (Institutional + Student Own)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_course_chunks_text(
  p_course_id uuid,
  p_query text,
  p_topic_id uuid DEFAULT NULL,
  p_limit int DEFAULT 8
)
RETURNS TABLE (
  chunk_id uuid,
  document_id uuid,
  document_title text,
  scope public.document_scope,
  page_number int,
  unit_label text,
  content text,
  rank float
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.can_access_course(p_course_id) THEN
    RAISE EXCEPTION 'Forbidden: caller cannot retrieve course materials for %', p_course_id
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    dc.id AS chunk_id,
    dc.document_id,
    d.title AS document_title,
    dc.scope,
    dc.page_number,
    dc.unit_label,
    dc.content,
    ts_rank_cd(to_tsvector('english', dc.content), plainto_tsquery('english', coalesce(p_query, '')))::float AS rank
  FROM public.document_chunks dc
  JOIN public.documents d ON d.id = dc.document_id
  WHERE dc.course_id = p_course_id
    AND (
      (dc.scope = 'institutional' AND d.status = 'published')
      OR (dc.scope = 'student_supplementary' AND dc.owner_user_id = auth.uid())
    )
    AND (p_topic_id IS NULL OR dc.topic_id = p_topic_id OR dc.topic_id IS NULL)
  ORDER BY
    CASE WHEN p_topic_id IS NOT NULL AND dc.topic_id = p_topic_id THEN 0 ELSE 1 END,
    rank DESC,
    dc.chunk_index ASC
  LIMIT LEAST(GREATEST(p_limit, 1), 20);
END;
$$;
