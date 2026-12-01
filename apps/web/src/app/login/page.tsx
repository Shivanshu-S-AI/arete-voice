'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Building2, GraduationCap, LogOut, ShieldCheck, UserCheck } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
    fullName: 'Aarav Sharma',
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

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const env = getWebPublicEnv();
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
  const [institutionCode, setInstitutionCode] = useState<string>(DEMO_CREDENTIALS.student.institutionCode);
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

  if (signedInUser) {
    const isStaff =
      signedInUser.role === 'faculty' || signedInUser.role === 'institution_admin';
    return (
      <AppShell activePath="/login">
        <div className="mx-auto max-w-md">
          <Card className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-[var(--color-link)]" aria-hidden="true" />
                <h1 className="text-[20px] font-semibold leading-7 text-[var(--color-ink)]">
                  Already Signed In
                </h1>
              </div>
              <StatusBadge label={signedInUser.role ?? 'Signed In'} tone="ok" />
            </div>
            <p className="text-sm text-[var(--color-body)]">
              Signed in as <span className="font-medium text-[var(--color-ink)]">{signedInUser.email}</span>.
            </p>
            <div className="flex flex-wrap gap-2">
              {isStaff ? (
                <Button type="button" onClick={() => router.push('/dashboard')} className="flex-1">
                  Open Courses Workspace
                </Button>
              ) : (
                <Button type="button" onClick={() => redirectStudentApp()} className="flex-1">
                  Open Student Voice App
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => void handleSignOutExisting()}
              >
                <LogOut className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Sign Out
              </Button>
            </div>
          </Card>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell activePath="/login">
      <div className="mx-auto max-w-md space-y-4">
        <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-1.5">
          <button
            type="button"
            onClick={() => switchPortal('student')}
            className={`inline-flex flex-1 items-center justify-center gap-2 rounded-[8px] px-3 py-2 text-sm font-medium transition-colors ${
              portal === 'student'
                ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                : 'text-[var(--color-body)] hover:bg-[var(--color-hairline-soft)] hover:text-[var(--color-ink)]'
            }`}
          >
            <GraduationCap className="h-4 w-4" aria-hidden="true" />
            <span>Student Login</span>
          </button>
          <button
            type="button"
            onClick={() => switchPortal('institution')}
            className={`inline-flex flex-1 items-center justify-center gap-2 rounded-[8px] px-3 py-2 text-sm font-medium transition-colors ${
              portal === 'institution'
                ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                : 'text-[var(--color-body)] hover:bg-[var(--color-hairline-soft)] hover:text-[var(--color-ink)]'
            }`}
          >
            <Building2 className="h-4 w-4" aria-hidden="true" />
            <span>Institution Login</span>
          </button>
        </div>

        <Card className="p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="font-mono text-xs font-medium uppercase leading-4 text-[var(--color-mute)]">
                {portal === 'student' ? 'STUDENT PORTAL' : 'INSTITUTION PORTAL'}
              </p>
              <h1 className="mt-1 text-[20px] font-semibold leading-7 tracking-[-0.4px] text-[var(--color-ink)]">
                {portal === 'student'
                  ? mode === 'signin'
                    ? 'Student Sign In'
                    : 'Create Student Account'
                  : mode === 'signin'
                  ? institutionRole === 'admin'
                    ? 'Admin Sign In'
                    : 'Teacher Sign In'
                  : 'Create Institution Account'}
              </h1>
            </div>
            <StatusBadge
              label={env.supabaseConfigured ? 'Demo Ready' : 'Demo Mode'}
              tone={env.supabaseConfigured ? 'ok' : 'warn'}
            />
          </div>

          {portal === 'institution' ? (
            <div className="mt-4 grid grid-cols-2 gap-2 rounded-[10px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-1">
              <button
                type="button"
                onClick={() => switchInstitutionRole('teacher')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-[7px] px-3 py-1.5 text-xs font-medium transition-colors ${
                  institutionRole === 'teacher'
                    ? 'bg-[var(--color-canvas-elevated)] text-[var(--color-ink)] shadow-xs ring-1 ring-[var(--color-hairline)]'
                    : 'text-[var(--color-body)] hover:text-[var(--color-ink)]'
                }`}
              >
                <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Teacher Login</span>
              </button>
              <button
                type="button"
                onClick={() => switchInstitutionRole('admin')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-[7px] px-3 py-1.5 text-xs font-medium transition-colors ${
                  institutionRole === 'admin'
                    ? 'bg-[var(--color-canvas-elevated)] text-[var(--color-ink)] shadow-xs ring-1 ring-[var(--color-hairline)]'
                    : 'text-[var(--color-body)] hover:text-[var(--color-ink)]'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Admin Login</span>
              </button>
            </div>
          ) : null}

          <div className="mt-4 flex gap-2">
            <Button
              type="button"
              variant={mode === 'signin' ? 'default' : 'outline'}
              size="sm"
              onClick={() => switchAuthMode('signin')}
            >
              Sign In
            </Button>
            <Button
              type="button"
              variant={mode === 'signup' ? 'default' : 'outline'}
              size="sm"
              onClick={() => switchAuthMode('signup')}
            >
              Create Account
            </Button>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <Label htmlFor="institution-code">Institution Code</Label>
              <Input
                id="institution-code"
                type="text"
                value={institutionCode}
                onChange={(e) => setInstitutionCode(e.target.value.toUpperCase())}
                placeholder="ARETE-DEMO"
                className="mt-1 font-mono uppercase"
              />
            </div>

            {mode === 'signup' ? (
              <div>
                <Label htmlFor="full-name">Full Name</Label>
                <Input
                  id="full-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={portal === 'student' ? 'Aarav Sharma' : 'Dr. Asha Verma'}
                  className="mt-1"
                />
              </div>
            ) : null}

            <div>
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={
                  portal === 'student' ? 'student@arete.local' : 'faculty@arete.local'
                }
                className="mt-1"
              />
            </div>

            <div>
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="mt-1"
              />
            </div>

            {errorMessage ? (
              <div
                role="alert"
                className="rounded-[6px] border border-[var(--color-error)]/30 bg-[var(--color-error-soft)] p-3 text-sm text-[var(--color-error-deep)]"
              >
                {errorMessage}
              </div>
            ) : null}

            {successMessage ? (
              <div className="rounded-[6px] border border-[var(--color-link)]/30 bg-[var(--color-link-soft)] p-3 text-sm text-[var(--color-link-deep)]">
                {successMessage}
              </div>
            ) : null}

            <Button type="submit" disabled={submitting} className="w-full">
              {submitting
                ? mode === 'signin'
                  ? 'Signing in...'
                  : 'Creating account...'
                : mode === 'signin'
                ? 'Sign In'
                : 'Create Account'}
            </Button>
          </form>
        </Card>
      </div>
    </AppShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <AppShell activePath="/login">
          <div className="mx-auto max-w-md">
            <Card className="p-6 text-sm text-[var(--color-body)]">Loading sign in...</Card>
          </div>
        </AppShell>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
