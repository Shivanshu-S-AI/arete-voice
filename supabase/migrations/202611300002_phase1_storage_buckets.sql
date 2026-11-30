-- ============================================================================
-- ARETE — PHASE 1 STORAGE BUCKETS & ACCESS POLICIES
-- Applied in Supabase environment where `storage` schema is active.
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'academic-documents',
    'academic-documents',
    false,
    52428800,
    ARRAY['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain', 'text/markdown', 'image/png', 'image/jpeg']
  ),
  (
    'student-documents',
    'student-documents',
    false,
    26214400,
    ARRAY['application/pdf', 'text/plain', 'text/markdown', 'image/png', 'image/jpeg']
  ),
  (
    'voice-audio',
    'voice-audio',
    false,
    26214400,
    ARRAY['audio/wav', 'audio/mpeg', 'audio/mp4', 'audio/m4a', 'audio/webm', 'audio/ogg']
  )
ON CONFLICT (id) DO NOTHING;

-- Path conventions:
-- academic-documents: {institution_id}/{course_id}/institutional/{document_id}/{filename}
-- student-documents:  {institution_id}/{course_id}/students/{user_id}/{document_id}/{filename}
-- voice-audio:        {institution_id}/{student_id}/{session_id}/{turn_file}

CREATE POLICY "academic_docs_manage_upload"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'academic-documents'
  AND public.can_manage_course((storage.foldername(name))[2]::uuid)
);

CREATE POLICY "academic_docs_read_accessible"
ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'academic-documents'
  AND public.can_access_course((storage.foldername(name))[2]::uuid)
);

CREATE POLICY "student_docs_own"
ON storage.objects FOR ALL
TO authenticated
USING (
  bucket_id = 'student-documents'
  AND (storage.foldername(name))[4] = auth.uid()::text
)
WITH CHECK (
  bucket_id = 'student-documents'
  AND (storage.foldername(name))[4] = auth.uid()::text
  AND public.can_access_course((storage.foldername(name))[2]::uuid)
);

CREATE POLICY "voice_audio_own"
ON storage.objects FOR ALL
TO authenticated
USING (
  bucket_id = 'voice-audio'
  AND (storage.foldername(name))[2] = auth.uid()::text
)
WITH CHECK (
  bucket_id = 'voice-audio'
  AND (storage.foldername(name))[2] = auth.uid()::text
);
