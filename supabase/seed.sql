-- Arete Phase 1 Idempotent Development Seed
-- Creates a sample institution record for local setup verification.
-- Users and memberships are linked once real auth.users records exist via Supabase Auth.

INSERT INTO public.institutions (name, slug, code, domain, settings)
VALUES (
  'Arete Demo Institute',
  'arete-demo-institute',
  'ARETE-DEMO',
  'demo.arete.edu',
  '{"default_language": "en", "supported_languages": ["en", "hi", "hi-en"]}'::jsonb
)
ON CONFLICT (slug) DO NOTHING;
