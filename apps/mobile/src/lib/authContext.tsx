import React, { createContext, useContext, useEffect, useState } from 'react';
import type { AuthContext as AreteAuthContext, LanguagePreference, UserRole } from '@arete/shared';
import { getMobilePublicEnv } from '@/src/lib/env';
import { queryClient } from '@/src/lib/queryClient';
import { useStudyPrefsStore } from '@/src/lib/stores/studyPrefsStore';
import { DEV_TOKEN_STORAGE_KEY, getSupabaseMobileClient, mobileAuthStorage } from '@/src/lib/supabase';

interface AuthResult {
  error: string | null;
  needsEmailConfirmation?: boolean;
}

interface AuthProviderState {
  supabaseConfigured: boolean;
  loading: boolean;
  actor: AreteAuthContext | null;
  preferredLanguage: LanguagePreference;
  onboardingCompleted: boolean;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (email: string, password: string, fullName: string) => Promise<AuthResult>;
  resetPassword: (email: string) => Promise<AuthResult>;
  refreshSessionActor: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthProviderState>({
  supabaseConfigured: false,
  loading: true,
  actor: null,
  preferredLanguage: 'en',
  onboardingCompleted: false,
  signIn: async () => ({ error: 'AuthProvider not initialized' }),
  signUp: async () => ({ error: 'AuthProvider not initialized' }),
  resetPassword: async () => ({ error: 'AuthProvider not initialized' }),
  refreshSessionActor: async () => {},
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const env = getMobilePublicEnv();
  const [loading, setLoading] = useState(true);
  const [actor, setActor] = useState<AreteAuthContext | null>(null);
  const [preferredLanguage, setPreferredLanguage] = useState<LanguagePreference>('en');
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);

  async function resolveDevFallbackActor() {
    try {
      const devToken = await mobileAuthStorage.getItem(DEV_TOKEN_STORAGE_KEY);
      if (!devToken) {
        setActor(null);
        setPreferredLanguage('en');
        setOnboardingCompleted(false);
        return;
      }
      const res = await fetch(`${env.aiApiUrl}/api/v1/auth/me`, {
        headers: { Authorization: `Bearer ${devToken}` },
      });
      const json = await res.json();
      if (!res.ok || !json?.ok || !json?.data) {
        await mobileAuthStorage.removeItem(DEV_TOKEN_STORAGE_KEY);
        setActor(null);
        setOnboardingCompleted(false);
        return;
      }
      setActor({
        userId: json.data.userId,
        email: json.data.email ?? 'student@arete.local',
        fullName: 'Aarav Sharma',
        activeInstitutionId: json.data.institutionId ?? null,
        role: (json.data.role as UserRole | undefined) ?? 'student',
        membershipStatus: 'active',
      });
      setPreferredLanguage('en');
      setOnboardingCompleted(true);
    } catch {
      setActor(null);
      setOnboardingCompleted(false);
    } finally {
      setLoading(false);
    }
  }

  async function resolveActor() {
    const supabase = getSupabaseMobileClient();
    if (!supabase) {
      await resolveDevFallbackActor();
      return;
    }

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user) {
        setActor(null);
        setPreferredLanguage('en');
        setOnboardingCompleted(false);
        setLoading(false);
        return;
      }

      const [{ data: membership }, { data: profile }] = await Promise.all([
        supabase
          .from('institution_memberships')
          .select('institution_id, role, status')
          .eq('user_id', session.user.id)
          .eq('status', 'active')
          .limit(1)
          .maybeSingle(),
        supabase
          .from('profiles')
          .select('full_name, preferred_language, onboarding_completed')
          .eq('id', session.user.id)
          .maybeSingle(),
      ]);

      setActor({
        userId: session.user.id,
        email: session.user.email ?? '',
        fullName:
          profile?.full_name ??
          (session.user.user_metadata?.full_name as string | undefined) ??
          null,
        activeInstitutionId: membership?.institution_id ?? null,
        role: (membership?.role as UserRole | undefined) ?? null,
        membershipStatus: membership?.status ?? null,
      });
      setPreferredLanguage((profile?.preferred_language as LanguagePreference) ?? 'en');
      setOnboardingCompleted(Boolean(profile?.onboarding_completed));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const supabase = getSupabaseMobileClient();
    if (!supabase) {
      async function bootstrapDevSession() {
        if (typeof window !== 'undefined' && window.location.hash) {
          const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
          const devToken = hashParams.get('arete_dev_at');
          if (devToken) {
            await mobileAuthStorage.setItem(DEV_TOKEN_STORAGE_KEY, devToken);
            window.history.replaceState(
              null,
              '',
              window.location.pathname + window.location.search
            );
          }
        }
        await resolveDevFallbackActor();
      }
      void bootstrapDevSession();
      return;
    }

    async function bootstrapSession() {
      if (typeof window !== 'undefined' && window.location.hash) {
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        const handoffAccessToken = hashParams.get('arete_at');
        const handoffRefreshToken = hashParams.get('arete_rt');
        if (handoffAccessToken && handoffRefreshToken) {
          try {
            await supabase!.auth.setSession({
              access_token: handoffAccessToken,
              refresh_token: handoffRefreshToken,
            });
          } finally {
            window.history.replaceState(
              null,
              '',
              window.location.pathname + window.location.search
            );
          }
        }
      }
      await resolveActor();
    }

    void bootstrapSession();

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        setActor(null);
        setPreferredLanguage('en');
        setOnboardingCompleted(false);
        setLoading(false);
        return;
      }
      void resolveActor();
    });

    return () => {
      subscription.subscription.unsubscribe();
    };
  }, []);

  async function signIn(email: string, password: string): Promise<AuthResult> {
    const supabase = getSupabaseMobileClient();
    if (!supabase) {
      try {
        const res = await fetch(`${env.aiApiUrl}/api/v1/dev-auth/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ persona: 'student-a', seedDemo: true }),
        });
        const json = await res.json();
        if (!res.ok || !json?.ok || !json?.data?.accessToken) {
          return {
            error: json?.error?.message ?? 'Dev auth fallback unavailable.',
          };
        }
        await mobileAuthStorage.setItem(DEV_TOKEN_STORAGE_KEY, json.data.accessToken);
        await resolveDevFallbackActor();
        return { error: null };
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : 'Unable to reach AI processor service.',
        };
      }
    }

    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (!error) {
      await resolveActor();
    }
    return { error: error ? error.message : null };
  }

  async function signUp(email: string, password: string, fullName: string): Promise<AuthResult> {
    const supabase = getSupabaseMobileClient();
    if (!supabase) {
      return {
        error:
          'Supabase Auth is not configured. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.',
      };
    }

    const trimmedName = fullName.trim();
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: trimmedName ? { full_name: trimmedName } : undefined,
      },
    });
    if (error) {
      return { error: error.message };
    }
    if (data.session) {
      await resolveActor();
      return { error: null, needsEmailConfirmation: false };
    }
    return { error: null, needsEmailConfirmation: true };
  }

  async function resetPassword(email: string): Promise<AuthResult> {
    const supabase = getSupabaseMobileClient();
    if (!supabase) {
      return { error: 'Supabase Auth is not configured.' };
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
    return { error: error ? error.message : null };
  }

  async function signOut(): Promise<void> {
    const supabase = getSupabaseMobileClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    await mobileAuthStorage.removeItem(DEV_TOKEN_STORAGE_KEY);
    queryClient.clear();
    useStudyPrefsStore.getState().clearFailedUploads();
    useStudyPrefsStore.getState().setActiveLearningContext(null);
    setActor(null);
    setPreferredLanguage('en');
    setOnboardingCompleted(false);
  }

  return (
    <AuthContext.Provider
      value={{
        supabaseConfigured: env.supabaseConfigured,
        loading,
        actor,
        preferredLanguage,
        onboardingCompleted,
        signIn,
        signUp,
        resetPassword,
        refreshSessionActor: resolveActor,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
