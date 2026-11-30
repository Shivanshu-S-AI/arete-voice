// Shared Supabase Edge Function auth & CORS helper (Deno runtime)

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export interface EdgeAuthResult {
  authenticated: boolean;
  userId: string | null;
  email: string | null;
  error: string | null;
}

export async function verifySupabaseAuthHeader(req: Request): Promise<EdgeAuthResult> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { authenticated: false, userId: null, email: null, error: 'Missing bearer token' };
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !supabaseAnonKey) {
    return { authenticated: false, userId: null, email: null, error: 'Supabase environment variables not configured' };
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: supabaseAnonKey,
    },
  });

  if (!res.ok) {
    return { authenticated: false, userId: null, email: null, error: 'Invalid or expired JWT' };
  }

  const user = await res.json();
  return {
    authenticated: true,
    userId: user.id ?? null,
    email: user.email ?? null,
    error: null,
  };
}
