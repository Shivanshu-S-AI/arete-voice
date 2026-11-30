import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { getWebPublicEnv } from '@/lib/env';

export async function getSupabaseServerClient(): Promise<SupabaseClient | null> {
  const env = getWebPublicEnv();
  if (!env.supabaseConfigured) {
    return null;
  }

  const cookieStore = await cookies();
  return createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called inside a Server Component where cookie mutation is a no-op
        }
      },
    },
  });
}
