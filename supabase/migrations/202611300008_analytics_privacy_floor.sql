-- ============================================================================
-- ARETE — ANALYTICS PRIVACY FLOOR ENFORCEMENT (DEFAULT & MIN = 5)
-- Ensures institutional analytics cohorts require >= 5 students by default and
-- prevents lowering the floor below 5 in Postgres.
-- ============================================================================

UPDATE public.institutions
SET analytics_min_cohort_size = 5
WHERE analytics_min_cohort_size < 5;

ALTER TABLE public.institutions
  DROP CONSTRAINT IF EXISTS institutions_analytics_min_cohort_size_check;

ALTER TABLE public.institutions
  ALTER COLUMN analytics_min_cohort_size SET DEFAULT 5;

ALTER TABLE public.institutions
  ADD CONSTRAINT institutions_analytics_min_cohort_size_check
    CHECK (analytics_min_cohort_size BETWEEN 5 AND 50);
