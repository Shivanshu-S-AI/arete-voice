import { corsHeaders, verifySupabaseAuthHeader } from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const auth = await verifySupabaseAuthHeader(req);
  const body = {
    ok: true,
    data: {
      service: 'supabase-edge-health',
      phase: 'phase-6',
      status: 'healthy',
      authenticated: auth.authenticated,
      userId: auth.userId,
      timestamp: new Date().toISOString(),
    },
    error: null,
  };

  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
