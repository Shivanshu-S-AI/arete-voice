-- ============================================================================
-- ARETE — PHASE 6 STORAGE MIME ALIGNMENT & INTEGRITY HARDENING
-- Aligns academic-documents bucket MIME allowlist with supported extractors
-- (.pptx slide decks and fallback application/octet-stream validated by API).
-- ============================================================================

UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/markdown',
  'image/png',
  'image/jpeg',
  'application/octet-stream'
]
WHERE id = 'academic-documents';

UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'application/pdf',
  'text/plain',
  'text/markdown',
  'image/png',
  'image/jpeg',
  'application/octet-stream'
]
WHERE id = 'student-documents';
