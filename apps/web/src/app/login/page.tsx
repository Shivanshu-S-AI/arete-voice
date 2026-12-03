'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Building2, GraduationCap, LogOut, ShieldCheck, UserCheck } from 'lucide-react';
import { AuthNavbar } from '@/components/auth/AuthNavbar';
import { AreteOrb } from '@/components/landing/AreteOrb';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getWebPublicEnv } from '@/lib/env';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

type PortalType = 'student' | 'institution';
type InstitutionRole = 'teacher' | 'admin';

const DEMO_CREDENTIALS = {
  student: {
    email: 'student@arete.local',
    password: 'AreteDemo123!',
    fullName: 'Kabir Mehta',
    institutionCode: 'ARETE-DEMO',
    devPersona: 'student-a',
  },
  teacher: {
    email: 'faculty@arete.local',
    password: 'AreteDemo123!',
    fullName: 'Dr. Asha Verma',
    institutionCode: 'ARETE-DEMO',
    devPersona: 'faculty-a',
  },
  admin: {
    email: 'admin@arete.local',
    password: 'AreteDemo123!',
    fullName: 'Dean Meera Iyer',
    institutionCode: 'ARETE-DEMO',
    devPersona: 'admin-a',
  },
} as const;

function useViewportTier(): 'mobile' | 'tablet' | 'desktop' {
  const [tier, setTier] = useState<'mobile' | 'tablet' | 'desktop'>('desktop');

  useEffect(() => {
    const update = () => {
      const w = window.innerWidth;
      if (w < 640) {
        setTier('mobile');
      } else if (w < 1024) {
        setTier('tablet');
      } else {
        setTier('desktop');
      }
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  return tier;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const env = getWebPublicEnv();
  const tier = useViewportTier();
  const initialPortal: PortalType =
    searchParams.get('portal') === 'institution' ? 'institution' : 'student';

  const [signedInUser, setSignedInUser] = useState<{
    email: string;
    role: string | null;
  } | null>(null);
  const [portal, setPortal] = useState<PortalType>(initialPortal);
  const [institutionRole, setInstitutionRole] = useState<InstitutionRole>('teacher');
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [institutionCode, setInstitutionCode] = useState<string>(
    DEMO_CREDENTIALS.student.institutionCode
  );
  const [email, setEmail] = useState<string>(
    initialPortal === 'institution'
      ? DEMO_CREDENTIALS.teacher.email
      : DEMO_CREDENTIALS.student.email
  );
  const [password, setPassword] = useState<string>(
    initialPortal === 'institution'
      ? DEMO_CREDENTIALS.teacher.password
      : DEMO_CREDENTIALS.student.password
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    let active = true;
    async function checkExistingSession() {
      const {
        data: { user },
      } = await supabase!.auth.getUser();
      if (!active || !user) return;
      const { data: membership } = await supabase!
        .from('institution_memberships')
        .select('role')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .limit(1)
        .maybeSingle();
      if (!active) return;
      setSignedInUser({
        email: user.email ?? '',
        role: (membership?.role as string | undefined) ?? null,
      });
    }
    void checkExistingSession();
    return () => {
      active = false;
    };
  }, []);

  function switchPortal(nextPortal: PortalType) {
    setPortal(nextPortal);
    setMode('signin');
    setErrorMessage(null);
    setSuccessMessage(null);
    if (nextPortal === 'student') {
      setInstitutionCode(DEMO_CREDENTIALS.student.institutionCode);
      setEmail(DEMO_CREDENTIALS.student.email);
      setPassword(DEMO_CREDENTIALS.student.password);
    } else {
      const creds =
        institutionRole === 'admin' ? DEMO_CREDENTIALS.admin : DEMO_CREDENTIALS.teacher;
      setInstitutionCode(creds.institutionCode);
      setEmail(creds.email);
      setPassword(creds.password);
    }
  }

  function switchInstitutionRole(nextRole: InstitutionRole) {
    setInstitutionRole(nextRole);
    setMode('signin');
    setErrorMessage(null);
    setSuccessMessage(null);
    const creds = nextRole === 'admin' ? DEMO_CREDENTIALS.admin : DEMO_CREDENTIALS.teacher;
    setInstitutionCode(creds.institutionCode);
    setEmail(creds.email);
    setPassword(creds.password);
  }

  function switchAuthMode(nextMode: 'signin' | 'signup') {
    setMode(nextMode);
    setErrorMessage(null);
    setSuccessMessage(null);
    if (nextMode === 'signup') {
      setEmail('');
      setPassword('');
      setInstitutionCode('');
    } else if (portal === 'student') {
      setInstitutionCode(DEMO_CREDENTIALS.student.institutionCode);
      setEmail(DEMO_CREDENTIALS.student.email);
      setPassword(DEMO_CREDENTIALS.student.password);
    } else {
      const creds =
        institutionRole === 'admin' ? DEMO_CREDENTIALS.admin : DEMO_CREDENTIALS.teacher;
      setInstitutionCode(creds.institutionCode);
      setEmail(creds.email);
      setPassword(creds.password);
    }
  }

  function redirectStudentApp(accessToken?: string, refreshToken?: string, devAccessToken?: string) {
    const base = env.studentAppUrl.replace(/\/$/, '');
    let targetUrl = base;
    if (accessToken && refreshToken) {
      targetUrl = `${base}/#arete_at=${encodeURIComponent(accessToken)}&arete_rt=${encodeURIComponent(refreshToken)}`;
    } else if (devAccessToken) {
      targetUrl = `${base}/#arete_dev_at=${encodeURIComponent(devAccessToken)}`;
    }
    window.location.assign(targetUrl);
  }

  async function linkStudentInstitution(accessToken: string, rawCode: string) {
    const cleanCode = rawCode.trim().toUpperCase();
    if (!cleanCode) {
      throw new Error('Enter your Institution Code (e.g. ARETE-DEMO).');
    }
    const res = await fetch(`${env.aiApiUrl.replace(/\/$/, '')}/api/v1/student/institutions/join`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: cleanCode }),
    });
    const json = await res.json();
    if (!res.ok || !json?.ok) {
      throw new Error(json?.error?.message ?? 'Invalid institution code.');
    }
  }

  async function handleSignOutExisting() {
    setSubmitting(true);
    try {
      const supabase = getSupabaseBrowserClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
      await fetch('/api/dev-session', { method: 'DELETE' });
      setSignedInUser(null);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (portal === 'student' && !institutionCode.trim()) {
      setErrorMessage('Enter your Institution Code (e.g. ARETE-DEMO).');
      return;
    }

    if (!email.trim() || !password) {
      setErrorMessage('Enter both email and password.');
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      // Local dev fallback session when Supabase env vars are absent
      setSubmitting(true);
      try {
        const persona =
          portal === 'student'
            ? DEMO_CREDENTIALS.student.devPersona
            : institutionRole === 'admin'
              ? DEMO_CREDENTIALS.admin.devPersona
              : DEMO_CREDENTIALS.teacher.devPersona;
        const res = await fetch('/api/dev-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ persona }),
        });
        const json = await res.json();
        if (!res.ok || !json?.ok) {
          throw new Error(json?.error?.message ?? 'Failed to start local session.');
        }
        if (portal === 'student') {
          setSuccessMessage('Signed in. Opening Student App...');
          redirectStudentApp(undefined, undefined, json.data?.accessToken);
          return;
        }
        setSuccessMessage('Signed in. Opening dashboard...');
        router.push('/dashboard');
        router.refresh();
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Local sign-in failed.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const trimmedEmail = email.trim();
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: { full_name: fullName.trim() || null },
          },
        });
        if (error) {
          setErrorMessage(error.message);
          return;
        }
        if (data.session) {
          if (portal === 'student') {
            try {
              await linkStudentInstitution(data.session.access_token, institutionCode);
            } catch (linkErr) {
              await supabase.auth.signOut();
              setErrorMessage(
                linkErr instanceof Error ? linkErr.message : 'Invalid institution code.'
              );
              return;
            }
            setSuccessMessage('Account created. Opening Student App...');
            redirectStudentApp(data.session.access_token, data.session.refresh_token);
            return;
          }
          setSuccessMessage('Account created. Opening dashboard...');
          router.push('/dashboard');
          router.refresh();
          return;
        }
        setSuccessMessage('Account created. Click Sign In to continue.');
        setMode('signin');
        return;
      }

      const signInRes = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (!signInRes.error && signInRes.data.session) {
        if (portal === 'student') {
          try {
            await linkStudentInstitution(signInRes.data.session.access_token, institutionCode);
          } catch (linkErr) {
            await supabase.auth.signOut();
            setErrorMessage(
              linkErr instanceof Error ? linkErr.message : 'Invalid institution code.'
            );
            return;
          }
          setSuccessMessage('Signed in. Opening Student App...');
          redirectStudentApp(
            signInRes.data.session.access_token,
            signInRes.data.session.refresh_token
          );
          return;
        }
        setSuccessMessage('Signed in. Opening dashboard...');
        router.push('/dashboard');
        router.refresh();
        return;
      }

      // Auto-provision demo credentials if signing into a fresh unseeded Supabase database
      const matchingDemo = Object.values(DEMO_CREDENTIALS).find(
        (d) => d.email.toLowerCase() === trimmedEmail.toLowerCase() && d.password === password
      );
      if (matchingDemo) {
        const signUpRes = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: { data: { full_name: matchingDemo.fullName } },
        });
        if (!signUpRes.error && signUpRes.data.session) {
          if (portal === 'student') {
            await linkStudentInstitution(signUpRes.data.session.access_token, institutionCode);
            setSuccessMessage('Demo student ready. Opening Student App...');
            redirectStudentApp(
              signUpRes.data.session.access_token,
              signUpRes.data.session.refresh_token
            );
            return;
          }
          setSuccessMessage('Demo account ready. Opening dashboard...');
          router.push('/dashboard');
          router.refresh();
          return;
        }
      }

      setErrorMessage(signInRes.error?.message ?? 'Unable to sign in.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unexpected sign-in error.');
    } finally {
      setSubmitting(false);
    }
  }

  const formHeading =
    portal === 'student'
      ? mode === 'signin'
        ? 'Student Sign In'
        : 'Create Student Account'
      : mode === 'signin'
      ? institutionRole === 'admin'
        ? 'Admin Sign In'
        : 'Teacher Sign In'
      : 'Create Institution Account';

  if (signedInUser) {
    const isStaff =
      signedInUser.role === 'faculty' || signedInUser.role === 'institution_admin';
    return (
      <div className="min-h-screen bg-[var(--color-canvas)] text-[var(--color-ink)]">
        <AuthNavbar />
        <main className="relative flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-12 sm:px-6">
          <div className="arete-fade-up w-full max-w-[420px] rounded-[16px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-6 sm:p-8">
            <div className="flex items-center gap-3.5">
              <AreteOrb size={48} phase="idle" interactive={false} showRings={false} />
              <div>
                <h1 className="text-[20px] font-semibold leading-7 tracking-[-0.025em] text-[var(--color-ink)]">
                  Already signed in
                </h1>
                <p className="text-sm text-[var(--color-body)]">{signedInUser.email}</p>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              {isStaff ? (
                <Button
                  type="button"
                  onClick={() => router.push('/dashboard')}
                  className="h-11 flex-1 rounded-[8px] transition-all active:scale-[0.99]"
                >
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Open Courses Workspace</span>
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={() => redirectStudentApp()}
                  className="h-11 flex-1 rounded-[8px] transition-all active:scale-[0.99]"
                >
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Open Student Voice App</span>
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => void handleSignOutExisting()}
                className="h-11 rounded-[8px] px-4 transition-all active:scale-[0.99]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sign Out</span>
              </Button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--color-canvas)] text-[var(--color-ink)]">
      <AuthNavbar />

      <main className="relative overflow-x-clip">
        {/* Subtle pearl-lavender atmospheric gradient */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-80"
          style={{
            background:
              tier === 'desktop'
                ? 'radial-gradient(ellipse 46% 58% at 24% 46%, rgba(255,255,255,0.06) 0%, rgba(196,181,253,0.10) 42%, rgba(139,92,246,0.05) 65%, transparent 82%)'
                : 'radial-gradient(ellipse 64% 38% at 50% 8%, rgba(196,181,253,0.10) 0%, rgba(139,92,246,0.05) 48%, transparent 78%)',
          }}
        />

        <div className="relative mx-auto flex min-h-[calc(100vh-4rem)] max-w-[1140px] flex-col justify-start px-4 pb-10 pt-5 sm:px-6 sm:py-10 lg:justify-center lg:py-12">
          <div className="grid items-center gap-6 sm:gap-8 lg:grid-cols-[1fr_430px] lg:gap-14">
            {/* Compact Brand Header for Mobile & Tablet (hidden on Desktop) */}
            {tier !== 'desktop' ? (
              <div className="arete-fade-up mx-auto flex w-full max-w-[440px] items-center gap-4 lg:hidden">
                <AreteOrb
                  size={tier === 'mobile' ? 56 : 84}
                  phase="idle"
                  interactive={false}
                  showRings={false}
                  showHalo={tier === 'tablet'}
                  className="shrink-0"
                />
                <div className="min-w-0">
                  <h1 className="text-[22px] font-semibold leading-[1.18] tracking-[-0.03em] text-[var(--color-ink)] sm:text-[28px]">
                    Sign in to Arete
                  </h1>
                </div>
              </div>
            ) : null}

            {/* Desktop Split-Screen Left Column: Pearl Orb + Editorial Intro */}
            {tier === 'desktop' ? (
              <div className="arete-fade-up hidden lg:flex lg:flex-col lg:items-start">
                <div className="mb-8 flex items-center justify-start">
                  <AreteOrb size={220} phase="idle" interactive showRings showHalo />
                </div>

                <h1 className="max-w-[460px] text-[42px] font-semibold leading-[1.08] tracking-[-0.035em] text-[var(--color-ink)] xl:text-[46px]">
                  Speak concepts.{' '}
                  <span className="bg-gradient-to-r from-[#4c1d95] via-[#7c3aed] to-[#a78bfa] bg-clip-text text-transparent dark:from-[#ffffff] dark:via-[#ede9fe] dark:to-[#a78bfa]">
                    Continue learning.
                  </span>
                </h1>

                <p className="mt-4 max-w-[400px] text-base leading-7 text-[var(--color-body)]">
                  Sign in as a student or institution user.
                </p>
              </div>
            ) : null}

            {/* Auth Form Panel (approx. 400–440px on tablet & desktop, full width on mobile) */}
            <section
              aria-label="Authentication"
              className="arete-fade-up mx-auto w-full max-w-[440px] rounded-[16px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-5 sm:p-7 lg:mx-0 lg:w-[430px]"
            >
              {/* Student / Institution Portal Selector */}
              <div
                role="tablist"
                aria-label="Account type"
                className="grid grid-cols-2 gap-1.5 rounded-[10px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={portal === 'student'}
                  onClick={() => switchPortal('student')}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[7px] px-3 text-sm font-medium transition-all duration-150 ${
                    portal === 'student'
                      ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)] shadow-xs'
                      : 'text-[var(--color-body)] hover:bg-[var(--color-hairline-soft)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  <GraduationCap className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Student</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={portal === 'institution'}
                  onClick={() => switchPortal('institution')}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[7px] px-3 text-sm font-medium transition-all duration-150 ${
                    portal === 'institution'
                      ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)] shadow-xs'
                      : 'text-[var(--color-body)] hover:bg-[var(--color-hairline-soft)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Institution</span>
                </button>
              </div>

              {/* Clean Form Heading */}
              <div className="mt-5">
                <h2 className="text-[20px] font-semibold leading-7 tracking-[-0.025em] text-[var(--color-ink)] sm:text-[22px]">
                  {formHeading}
                </h2>
              </div>

              {/* Institution Sub-role Selector (Teacher / Admin) */}
              {portal === 'institution' ? (
                <div
                  role="group"
                  aria-label="Institution role"
                  className="mt-3.5 grid grid-cols-2 gap-2"
                >
                  <button
                    type="button"
                    onClick={() => switchInstitutionRole('teacher')}
                    className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[8px] border px-3 text-xs font-medium transition-colors ${
                      institutionRole === 'teacher'
                        ? 'border-[var(--color-ink)]/30 bg-[var(--color-hairline-soft)] text-[var(--color-ink)]'
                        : 'border-[var(--color-hairline)] bg-transparent text-[var(--color-body)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Teacher Login</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchInstitutionRole('admin')}
                    className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[8px] border px-3 text-xs font-medium transition-colors ${
                      institutionRole === 'admin'
                        ? 'border-[var(--color-ink)]/30 bg-[var(--color-hairline-soft)] text-[var(--color-ink)]'
                        : 'border-[var(--color-hairline)] bg-transparent text-[var(--color-body)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Admin Login</span>
                  </button>
                </div>
              ) : null}

              {/* Sign In / Create Account Tabs */}
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="mt-4 grid grid-cols-2 border-b border-[var(--color-hairline)]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signin'}
                  onClick={() => switchAuthMode('signin')}
                  className={`relative min-h-[44px] text-sm font-medium transition-colors ${
                    mode === 'signin'
                      ? 'text-[var(--color-ink)]'
                      : 'text-[var(--color-mute)] hover:text-[var(--color-body)]'
                  }`}
                >
                  Sign In
                  <span
                    className={`absolute inset-x-0 bottom-0 h-[2px] rounded-full transition-opacity duration-200 ${
                      mode === 'signin'
                        ? 'bg-[var(--color-ink)] opacity-100'
                        : 'opacity-0'
                    }`}
                  />
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  onClick={() => switchAuthMode('signup')}
                  className={`relative min-h-[44px] text-sm font-medium transition-colors ${
                    mode === 'signup'
                      ? 'text-[var(--color-ink)]'
                      : 'text-[var(--color-mute)] hover:text-[var(--color-body)]'
                  }`}
                >
                  Create Account
                  <span
                    className={`absolute inset-x-0 bottom-0 h-[2px] rounded-full transition-opacity duration-200 ${
                      mode === 'signup'
                        ? 'bg-[var(--color-ink)] opacity-100'
                        : 'opacity-0'
                    }`}
                  />
                </button>
              </div>

              {/* Form Fields */}
              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                <div>
                  <Label
                    htmlFor="institution-code"
                    className="text-xs font-medium text-[var(--color-body)]"
                  >
                    Institution Code
                  </Label>
                  <Input
                    id="institution-code"
                    type="text"
                    value={institutionCode}
                    onChange={(e) => setInstitutionCode(e.target.value.toUpperCase())}
                    placeholder="ARETE-DEMO"
                    className="mt-1.5 h-11 rounded-[8px] font-mono uppercase transition-colors focus-visible:border-[var(--color-ink)] focus-visible:ring-2 focus-visible:ring-[#a78bfa]/30"
                  />
                </div>

                {mode === 'signup' ? (
                  <div>
                    <Label
                      htmlFor="full-name"
                      className="text-xs font-medium text-[var(--color-body)]"
                    >
                      Full Name
                    </Label>
                    <Input
                      id="full-name"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={portal === 'student' ? 'Kabir Mehta' : 'Dr. Asha Verma'}
                      className="mt-1.5 h-11 rounded-[8px] transition-colors focus-visible:border-[var(--color-ink)] focus-visible:ring-2 focus-visible:ring-[#a78bfa]/30"
                    />
                  </div>
                ) : null}

                <div>
                  <Label htmlFor="email" className="text-xs font-medium text-[var(--color-body)]">
                    Email
                  </Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={
                      portal === 'student' ? 'student@arete.local' : 'faculty@arete.local'
                    }
                    className="mt-1.5 h-11 rounded-[8px] transition-colors focus-visible:border-[var(--color-ink)] focus-visible:ring-2 focus-visible:ring-[#a78bfa]/30"
                  />
                </div>

                <div>
                  <Label
                    htmlFor="password"
                    className="text-xs font-medium text-[var(--color-body)]"
                  >
                    Password
                  </Label>
                  <Input
                    id="password"
                    type="password"
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1.5 h-11 rounded-[8px] transition-colors focus-visible:border-[var(--color-ink)] focus-visible:ring-2 focus-visible:ring-[#a78bfa]/30"
                  />
                </div>

                {errorMessage ? (
                  <div
                    role="alert"
                    className="rounded-[8px] border border-[var(--color-error)]/30 bg-[var(--color-error-soft)] p-3 text-sm text-[var(--color-error-deep)]"
                  >
                    {errorMessage}
                  </div>
                ) : null}

                {successMessage ? (
                  <div className="rounded-[8px] border border-[#8b5cf6]/35 bg-[#8b5cf6]/10 p-3 text-sm text-[#6d28d9] dark:text-[#e9d5ff]">
                    {successMessage}
                  </div>
                ) : null}

                <Button
                  type="submit"
                  disabled={submitting}
                  className="mt-1 h-11 w-full rounded-[8px] text-sm font-medium transition-all duration-150 active:scale-[0.99]"
                >
                  {submitting
                    ? mode === 'signin'
                      ? 'Signing in...'
                      : 'Creating account...'
                    : mode === 'signin'
                    ? 'Sign In'
                    : 'Create Account'}
                </Button>
              </form>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--color-canvas)] text-[var(--color-ink)]">
          <AuthNavbar />
          <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-[440px] items-center justify-center px-4 py-12">
            <div className="w-full rounded-[16px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-6 text-sm text-[var(--color-body)]">
              Loading sign in...
            </div>
          </div>
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
