-- ============================================================================
-- ARETE — PHASE 3: STUDENT ENROLMENT CODES, ACTIVITY & PROFILE RLS EXTENSIONS
-- Extends Phase 1 & Phase 2 schemas without recreating existing tables.
-- ============================================================================

SET search_path = public, extensions;

-- ----------------------------------------------------------------------------
-- 1. Institution-Issued Course Enrolment Codes (Faculty/Admin Managed Only)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.course_enrollment_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE CHECK (char_length(trim(code)) >= 4),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  max_uses int CHECK (max_uses IS NULL OR max_uses > 0),
  use_count int NOT NULL DEFAULT 0 CHECK (use_count >= 0),
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_course_enrollment_codes_course
  ON public.course_enrollment_codes(course_id, is_active);

DROP TRIGGER IF EXISTS trg_course_enrollment_codes_updated_at ON public.course_enrollment_codes;
CREATE TRIGGER trg_course_enrollment_codes_updated_at
  BEFORE UPDATE ON public.course_enrollment_codes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.course_enrollment_codes ENABLE ROW LEVEL SECURITY;

-- Only course managers (faculty/institution_admin) may inspect or manage codes.
-- Students NEVER have direct SELECT access to raw invitation codes.
DROP POLICY IF EXISTS course_enrollment_codes_manage ON public.course_enrollment_codes;
CREATE POLICY course_enrollment_codes_manage ON public.course_enrollment_codes
  FOR ALL
  USING (public.can_manage_course(course_id))
  WITH CHECK (public.can_manage_course(course_id));

-- ----------------------------------------------------------------------------
-- 2. Student Topic & Material Activity (Continue Learning Persistence)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_topic_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  topic_id uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  last_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  open_count int NOT NULL DEFAULT 1 CHECK (open_count >= 1),
  last_opened_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, topic_id)
);

CREATE INDEX IF NOT EXISTS idx_student_topic_activity_recent
  ON public.student_topic_activity(student_id, last_opened_at DESC);

DROP TRIGGER IF EXISTS trg_student_topic_activity_updated_at ON public.student_topic_activity;
CREATE TRIGGER trg_student_topic_activity_updated_at
  BEFORE UPDATE ON public.student_topic_activity
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.student_topic_activity ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS student_topic_activity_own ON public.student_topic_activity;
CREATE POLICY student_topic_activity_own ON public.student_topic_activity
  FOR ALL
  USING (student_id = auth.uid() AND public.can_access_course(course_id))
  WITH CHECK (student_id = auth.uid() AND public.can_access_course(course_id));

-- Allow authenticated user to insert their own profile row if triggered outside signup
DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT WITH CHECK (id = auth.uid());

-- ----------------------------------------------------------------------------
-- 3. Secure RPC for Institution-Authorized Student Enrolment via Code
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.redeem_course_enrollment_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_code_row public.course_enrollment_codes%ROWTYPE;
  v_course public.courses%ROWTYPE;
  v_membership public.institution_memberships%ROWTYPE;
  v_existing_enrollment public.course_enrollments%ROWTYPE;
  v_enrollment_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to redeem an enrolment code.'
      USING ERRCODE = '42501';
  END IF;

  IF char_length(v_code) < 4 THEN
    RAISE EXCEPTION 'Enrolment code must be at least 4 characters.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_code_row
  FROM public.course_enrollment_codes
  WHERE upper(code) = v_code
  FOR UPDATE;

  IF v_code_row.id IS NULL OR NOT v_code_row.is_active THEN
    RAISE EXCEPTION 'Enrolment code is invalid or inactive.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_code_row.expires_at IS NOT NULL AND v_code_row.expires_at < now() THEN
    RAISE EXCEPTION 'Enrolment code has expired.'
      USING ERRCODE = '22000';
  END IF;

  SELECT * INTO v_course
  FROM public.courses
  WHERE id = v_code_row.course_id;

  IF v_course.id IS NULL OR v_course.status <> 'published' THEN
    RAISE EXCEPTION 'This course is not currently published for student enrolment.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_membership
  FROM public.institution_memberships
  WHERE institution_id = v_course.institution_id AND user_id = v_uid;

  IF v_membership.id IS NOT NULL AND v_membership.status = 'suspended' THEN
    RAISE EXCEPTION 'Your institutional membership is suspended.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.profiles (id, email)
  SELECT id, COALESCE(email, '')
  FROM auth.users
  WHERE id = v_uid
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.institution_memberships (institution_id, user_id, role, status)
  VALUES (v_course.institution_id, v_uid, 'student', 'active')
  ON CONFLICT (institution_id, user_id) DO NOTHING;

  SELECT * INTO v_existing_enrollment
  FROM public.course_enrollments
  WHERE course_id = v_course.id AND student_id = v_uid;

  IF v_existing_enrollment.id IS NULL OR v_existing_enrollment.status <> 'active' THEN
    IF v_code_row.max_uses IS NOT NULL AND v_code_row.use_count >= v_code_row.max_uses THEN
      RAISE EXCEPTION 'This enrolment code has reached its maximum usage limit.'
        USING ERRCODE = '22000';
    END IF;

    UPDATE public.course_enrollment_codes
    SET use_count = use_count + 1
    WHERE id = v_code_row.id;
  END IF;

  INSERT INTO public.course_enrollments (course_id, student_id, status)
  VALUES (v_course.id, v_uid, 'active')
  ON CONFLICT (course_id, student_id)
  DO UPDATE SET status = 'active', updated_at = now()
  RETURNING id INTO v_enrollment_id;

  UPDATE public.profiles
  SET onboarding_completed = true
  WHERE id = v_uid;

  RETURN jsonb_build_object(
    'enrollmentId', v_enrollment_id,
    'institutionId', v_course.institution_id,
    'courseId', v_course.id,
    'courseCode', v_course.code,
    'courseTitle', v_course.title
  );
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_course_enrollment_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_course_enrollment_code(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_course_enrollment_code(text) TO service_role;
