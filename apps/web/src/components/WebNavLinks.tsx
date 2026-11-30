'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BarChart3, BookOpen, Home, LogIn, LogOut, Smartphone, UserCheck } from 'lucide-react';
import type { AuthContext, UserRole } from '@arete/shared';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { ThemeToggle } from '@/components/ThemeProvider';

export function WebNavLinks({
  activePath,
  initialActor,
  studentAppUrl,
}: {
  activePath: '/' | '/login' | '/dashboard' | '/dashboard/analytics';
  initialActor?: AuthContext | null;
  studentAppUrl: string;
}) {
  const router = useRouter();
  const [clientActor, setClientActor] = useState<AuthContext | null | undefined>(initialActor);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (initialActor !== undefined) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    let active = true;
    async function resolveClientUser() {
      const {
        data: { user },
      } = await supabase!.auth.getUser();
      if (!active) return;
      if (!user) {
        setClientActor(null);
        return;
      }
      const [{ data: profile }, { data: membership }] = await Promise.all([
        supabase!
          .from('profiles')
          .select('full_name')
          .eq('id', user.id)
          .maybeSingle(),
        supabase!
          .from('institution_memberships')
          .select('institution_id, role, status')
          .eq('user_id', user.id)
          .eq('status', 'active')
          .limit(1)
          .maybeSingle(),
      ]);
      if (!active) return;
      setClientActor({
        userId: user.id,
        email: user.email ?? '',
        fullName: profile?.full_name ?? null,
        activeInstitutionId: membership?.institution_id ?? null,
        role: (membership?.role as UserRole | undefined) ?? null,
        membershipStatus: membership?.status ?? null,
      });
    }
    void resolveClientUser();

    const { data: sub } = supabase.auth.onAuthStateChange((_evt, session) => {
      if (!session) {
        setClientActor(null);
      } else {
        void resolveClientUser();
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [initialActor]);

  const actor = (initialActor !== undefined ? initialActor : clientActor) ?? null;
  const isStudent = actor?.role === 'student';

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = getSupabaseBrowserClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
      await fetch('/api/dev-session', { method: 'DELETE' });
      setClientActor(null);
      router.push('/login');
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  const navItems: Array<{
    href: '/' | '/dashboard' | '/dashboard/analytics';
    label: string;
    icon: typeof Home;
  }> = [
    { href: '/', label: 'Home', icon: Home },
    ...(!isStudent
      ? [
          { href: '/dashboard' as const, label: 'Courses', icon: BookOpen },
          { href: '/dashboard/analytics' as const, label: 'Analytics', icon: BarChart3 },
        ]
      : []),
  ];

  const roleText =
    actor?.role === 'institution_admin'
      ? 'Admin'
      : actor?.role === 'faculty'
      ? 'Teacher'
      : actor?.role === 'student'
      ? 'Student'
      : null;

  return (
    <nav aria-label="Primary" className="flex flex-wrap items-center gap-2">
      {navItems.map((item) => {
        const isActive = activePath === item.href;
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-sm leading-5 transition-colors ${
              isActive
                ? 'bg-[var(--color-primary)] font-medium text-[var(--color-on-primary)]'
                : 'text-[var(--color-body)] hover:bg-[var(--color-hairline-soft)] hover:text-[var(--color-ink)]'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{item.label}</span>
          </Link>
        );
      })}

      {isStudent ? (
        <a
          href={studentAppUrl}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--color-primary)] px-3.5 py-2 text-sm font-medium leading-5 text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)]"
        >
          <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Student App</span>
        </a>
      ) : null}

      {actor ? (
        <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] py-1 pl-3 pr-1.5">
          <UserCheck className="h-3.5 w-3.5 shrink-0 text-[var(--color-link)]" aria-hidden="true" />
          <span className="max-w-[130px] truncate text-xs font-medium text-[var(--color-ink)]">
            {actor.fullName || actor.email}
          </span>
          {roleText ? (
            <span className="hidden font-mono text-[10px] uppercase text-[var(--color-mute)] sm:inline">
              · {roleText}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
            aria-label="Sign out"
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-[var(--color-body)] transition-colors hover:bg-[var(--color-hairline-soft)] hover:text-[var(--color-ink)]"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{signingOut ? 'Out...' : 'Sign Out'}</span>
          </button>
        </div>
      ) : (
        <Link
          href="/login"
          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-sm leading-5 transition-colors ${
            activePath === '/login'
              ? 'bg-[var(--color-primary)] font-medium text-[var(--color-on-primary)]'
              : 'text-[var(--color-body)] hover:bg-[var(--color-hairline-soft)] hover:text-[var(--color-ink)]'
          }`}
        >
          <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Sign In</span>
        </Link>
      )}

      <ThemeToggle />
    </nav>
  );
}
