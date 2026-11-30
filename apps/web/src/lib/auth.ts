import { cookies } from 'next/headers';
import { hasPermission, type AuthContext, type Permission, type UserRole } from '@arete/shared';
import { getWebPublicEnv } from '@/lib/env';
import { getSupabaseServerClient } from '@/lib/supabase/server';

const DEV_COOKIE_NAME = 'arete_dev_token';

export async function getServerAuthContext(): Promise<{
  configured: boolean;
  localDevMode: boolean;
  actor: AuthContext | null;
}> {
  const supabase = await getSupabaseServerClient();
  if (supabase) {
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { configured: true, localDevMode: false, actor: null };
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', user.id)
      .maybeSingle();

    const { data: membership } = await supabase
      .from('institution_memberships')
      .select('institution_id, role, status')
      .eq('user_id', user.id)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle();

    return {
      configured: true,
      localDevMode: false,
      actor: {
        userId: user.id,
        email: user.email ?? '',
        fullName: profile?.full_name ?? null,
        activeInstitutionId: membership?.institution_id ?? null,
        role: (membership?.role as UserRole | undefined) ?? null,
        membershipStatus: membership?.status ?? null,
      },
    };
  }

  // Local dev fallback session cookie when Supabase is not configured
  const cookieStore = await cookies();
  const devToken = cookieStore.get(DEV_COOKIE_NAME)?.value;
  if (!devToken) {
    return { configured: false, localDevMode: true, actor: null };
  }

  const env = getWebPublicEnv();
  try {
    const res = await fetch(`${env.aiApiUrl.replace(/\/$/, '')}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${devToken}` },
      cache: 'no-store',
    });
    const json = await res.json();
    if (!res.ok || !json?.ok || !json?.data) {
      return { configured: false, localDevMode: true, actor: null };
    }
    return {
      configured: false,
      localDevMode: true,
      actor: {
        userId: json.data.userId,
        email: json.data.email ?? '',
        fullName: null,
        activeInstitutionId: json.data.institutionId ?? null,
        role: (json.data.role as UserRole | undefined) ?? null,
        membershipStatus: 'active',
      },
    };
  } catch {
    return { configured: false, localDevMode: true, actor: null };
  }
}

export function actorCan(actor: AuthContext | null, permission: Permission): boolean {
  return hasPermission(actor?.role, permission);
}
