-- ============================================================================
-- ARETE — PHASE 5: LEARNER INTELLIGENCE, STATE HISTORY & FACULTY ANALYTICS
-- Extends Phases 1-4 cleanly with longitudinal history, prerequisite-aware
-- recommendations, misconception clustering, faculty interventions, and
-- k-anonymity cohort privacy controls.
-- ============================================================================

SET search_path = public, extensions;

-- ----------------------------------------------------------------------------
-- 1. Configurable Institution Cohort Privacy Threshold (Default >= 3 learners)
-- ----------------------------------------------------------------------------
ALTER TABLE public.institutions
  ADD COLUMN IF NOT EXISTS analytics_min_cohort_size int NOT NULL DEFAULT 3
    CHECK (analytics_min_cohort_size BETWEEN 1 AND 50);

-- ----------------------------------------------------------------------------
-- 2. Extend objective_mastery_states with Longitudinal Counters & Reasoning
-- ----------------------------------------------------------------------------
ALTER TABLE public.objective_mastery_states
  ADD COLUMN IF NOT EXISTS attempt_count int NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  ADD COLUMN IF NOT EXISTS reassessment_count int NOT NULL DEFAULT 0 CHECK (reassessment_count >= 0),
  ADD COLUMN IF NOT EXISTS has_conflicting_evidence boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_state_change_reason text,
  ADD COLUMN IF NOT EXISTS last_updated_session_id uuid REFERENCES public.voice_sessions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_state_changed_at timestamptz;

-- ----------------------------------------------------------------------------
-- 3. Historical Learning-Objective State Transitions (Append-Only Audit Log)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.learning_objective_state_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  objective_id uuid NOT NULL REFERENCES public.learning_objectives(id) ON DELETE CASCADE,
  session_id uuid REFERENCES public.voice_sessions(id) ON DELETE SET NULL,
  turn_id uuid REFERENCES public.session_turns(id) ON DELETE SET NULL,
  evidence_id uuid REFERENCES public.assessment_evidence(id) ON DELETE SET NULL,
  previous_state public.objective_mastery_state NOT NULL DEFAULT 'not_yet_assessed',
  new_state public.objective_mastery_state NOT NULL,
  trigger_classification public.evidence_classification NOT NULL,
  confidence_score numeric(4, 3) NOT NULL DEFAULT 0 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  reason text NOT NULL,
  policy_version text NOT NULL DEFAULT 'phase5-v1',
  conflicting_signal boolean NOT NULL DEFAULT false,
  is_reassessment boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_obj_state_history_student_obj
  ON public.learning_objective_state_history(student_id, objective_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_obj_state_history_course_date
  ON public.learning_objective_state_history(course_id, created_at DESC);

ALTER TABLE public.learning_objective_state_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS obj_state_history_own ON public.learning_objective_state_history;
CREATE POLICY obj_state_history_own ON public.learning_objective_state_history
  FOR SELECT USING (student_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 4. Student Prerequisite-Aware & Reassessment Recommendations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.learner_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  objective_id uuid REFERENCES public.learning_objectives(id) ON DELETE CASCADE,
  prerequisite_topic_id uuid REFERENCES public.topics(id) ON DELETE SET NULL,
  recommendation_type text NOT NULL CHECK (
    recommendation_type IN ('revision', 'reassessment', 'prerequisite_review')
  ),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
  title text NOT NULL,
  rationale text NOT NULL,
  source_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  source_pages int[] NOT NULL DEFAULT '{}'::int[],
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'dismissed')),
  evidence_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_learner_recs_student_status
  ON public.learner_recommendations(student_id, status, priority, created_at DESC);

ALTER TABLE public.learner_recommendations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS learner_recs_own ON public.learner_recommendations;
CREATE POLICY learner_recs_own ON public.learner_recommendations
  FOR ALL
  USING (student_id = auth.uid())
  WITH CHECK (student_id = auth.uid() AND public.can_access_course(course_id));

-- ----------------------------------------------------------------------------
-- 5. Cohort Misconception Clusters (Strict Faculty/Admin Access, Zero PII)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.misconception_clusters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  objective_id uuid NOT NULL REFERENCES public.learning_objectives(id) ON DELETE CASCADE,
  cluster_key text NOT NULL,
  canonical_label text NOT NULL,
  category text NOT NULL DEFAULT 'conceptual_gap',
  evidence_summary text NOT NULL,
  observation_count int NOT NULL DEFAULT 0 CHECK (observation_count >= 0),
  affected_student_count int NOT NULL DEFAULT 0 CHECK (affected_student_count >= 0),
  sample_quotes jsonb NOT NULL DEFAULT '[]'::jsonb,
  latest_observed_at timestamptz,
  ai_assisted boolean NOT NULL DEFAULT false,
  model_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, objective_id, cluster_key)
);

CREATE INDEX IF NOT EXISTS idx_misconception_clusters_course
  ON public.misconception_clusters(course_id, observation_count DESC);

ALTER TABLE public.misconception_clusters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS misconception_clusters_manage ON public.misconception_clusters;
CREATE POLICY misconception_clusters_manage ON public.misconception_clusters
  FOR SELECT USING (public.can_manage_course(course_id));

-- ----------------------------------------------------------------------------
-- 6. Faculty Intervention Recommendations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.faculty_intervention_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  objective_id uuid REFERENCES public.learning_objectives(id) ON DELETE SET NULL,
  cluster_id uuid REFERENCES public.misconception_clusters(id) ON DELETE SET NULL,
  intervention_type text NOT NULL CHECK (
    intervention_type IN (
      're_explain',
      'add_examples',
      'revisit_prerequisite',
      'classroom_discussion',
      'follow_up_diagnostic'
    )
  ),
  title text NOT NULL,
  rationale text NOT NULL,
  supporting_metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  ai_assisted boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'suggested' CHECK (
    status IN ('suggested', 'acknowledged', 'applied', 'dismissed')
  ),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_faculty_interventions_course
  ON public.faculty_intervention_recommendations(course_id, status, created_at DESC);

ALTER TABLE public.faculty_intervention_recommendations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS faculty_interventions_select ON public.faculty_intervention_recommendations;
CREATE POLICY faculty_interventions_select ON public.faculty_intervention_recommendations
  FOR SELECT USING (public.can_manage_course(course_id));

DROP POLICY IF EXISTS faculty_interventions_update ON public.faculty_intervention_recommendations;
CREATE POLICY faculty_interventions_update ON public.faculty_intervention_recommendations
  FOR UPDATE
  USING (public.can_manage_course(course_id))
  WITH CHECK (public.can_manage_course(course_id));

-- Updated-at triggers on Phase 5 mutable tables
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'learner_recommendations',
    'misconception_clusters',
    'faculty_intervention_recommendations'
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
-- 7. Privacy-Preserving Cohort Period Analytics RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_course_cohort_period_series(
  p_course_id uuid,
  p_days int DEFAULT 90
)
RETURNS TABLE (
  period_start date,
  assessment_events bigint,
  reassessment_events bigint,
  demonstrated_transitions bigint,
  emerging_transitions bigint,
  uncertain_transitions bigint,
  improved_on_reassessment bigint,
  privacy_suppressed boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_min_cohort int;
  v_active_students bigint;
BEGIN
  IF NOT public.can_manage_course(p_course_id) THEN
    RAISE EXCEPTION 'Forbidden: caller cannot access cohort period analytics for course %', p_course_id
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(i.analytics_min_cohort_size, 3)
  INTO v_min_cohort
  FROM public.courses c
  JOIN public.institutions i ON i.id = c.institution_id
  WHERE c.id = p_course_id;

  SELECT COUNT(DISTINCT e.student_id)
  INTO v_active_students
  FROM public.course_enrollments e
  WHERE e.course_id = p_course_id AND e.status = 'active';

  -- Enforce k-anonymity floor when 1..(min_cohort-1) students exist to prevent re-identification
  IF v_active_students > 0 AND v_active_students < COALESCE(v_min_cohort, 3) THEN
    RETURN QUERY
    SELECT
      CURRENT_DATE AS period_start,
      0::bigint AS assessment_events,
      0::bigint AS reassessment_events,
      0::bigint AS demonstrated_transitions,
      0::bigint AS emerging_transitions,
      0::bigint AS uncertain_transitions,
      0::bigint AS improved_on_reassessment,
      true AS privacy_suppressed;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    date_trunc('week', h.created_at)::date AS period_start,
    COUNT(*)::bigint AS assessment_events,
    COUNT(*) FILTER (WHERE h.is_reassessment)::bigint AS reassessment_events,
    COUNT(*) FILTER (WHERE h.new_state = 'demonstrated')::bigint AS demonstrated_transitions,
    COUNT(*) FILTER (WHERE h.new_state = 'emerging')::bigint AS emerging_transitions,
    COUNT(*) FILTER (WHERE h.new_state = 'uncertain')::bigint AS uncertain_transitions,
    COUNT(*) FILTER (
      WHERE h.is_reassessment
        AND (
          (h.previous_state IN ('not_yet_assessed', 'uncertain') AND h.new_state IN ('emerging', 'demonstrated'))
          OR (h.previous_state = 'emerging' AND h.new_state = 'demonstrated')
        )
    )::bigint AS improved_on_reassessment,
    false AS privacy_suppressed
  FROM public.learning_objective_state_history h
  WHERE h.course_id = p_course_id
    AND (p_days <= 0 OR h.created_at >= now() - make_interval(days => p_days))
  GROUP BY date_trunc('week', h.created_at)::date
  ORDER BY period_start ASC;
END;
$$;
