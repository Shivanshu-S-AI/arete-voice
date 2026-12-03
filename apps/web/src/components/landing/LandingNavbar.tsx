'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  GraduationCap,
  LogOut,
  Menu,
  Smartphone,
  UserCheck,
  X,
} from 'lucide-react';
import type { AuthContext, UserRole } from '@arete/shared';
import { ThemeToggle } from '@/components/ThemeProvider';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

interface LandingNavbarProps {
  initialActor?: AuthContext | null;
  studentAppUrl: string;
}

const NAV_LINKS = [
  { href: '#hero', label: 'Home' },
  { href: '#how-it-works', label: 'How It Works' },
  { href: '#perspectives', label: 'For Educators' },
] as const;

export function LandingNavbar({ initialActor, studentAppUrl }: LandingNavbarProps) {
  const router = useRouter();
  const [clientActor, setClientActor] = useState<AuthContext | null | undefined>(initialActor);
  const [mobileOpen, setMobileOpen] = useState(false);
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
  const isStaff = actor?.role === 'faculty' || actor?.role === 'institution_admin';
  const isStudent = Boolean(actor && !isStaff);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = getSupabaseBrowserClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
      await fetch('/api/dev-session', { method: 'DELETE' });
      setClientActor(null);
      setMobileOpen(false);
      router.push('/login');
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header className="sticky top-0 z-50 border-b border-[var(--color-hairline)] bg-[var(--color-canvas)]/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-5 sm:px-6">
        {/* Brand mark */}
        <a
          href="#hero"
          className="inline-flex items-center gap-2.5 text-[var(--color-ink)] transition-opacity hover:opacity-85"
        >
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] bg-[var(--color-primary)] text-[var(--color-on-primary)]">
            <GraduationCap className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="text-[18px] font-semibold leading-none tracking-[-0.4px]">
            Arete
          </span>
        </a>

        {/* Desktop primary links */}
        <nav aria-label="Landing navigation" className="hidden items-center gap-1 md:flex">
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="rounded-full px-3.5 py-1.5 text-sm leading-5 text-[var(--color-body)] transition-colors hover:bg-[var(--color-hairline-soft)] hover:text-[var(--color-ink)]"
            >
              {item.label}
            </a>
          ))}
        </nav>

        {/* Right controls */}
        <div className="flex items-center gap-2">
          {actor ? (
            <div className="hidden items-center gap-2 sm:flex">
              {isStudent ? (
                <a
                  href={studentAppUrl}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-[var(--color-primary)] px-3 text-sm font-medium text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)]"
                >
                  <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Student App</span>
                </a>
              ) : (
                <Link
                  href="/dashboard"
                  className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-[var(--color-primary)] px-3 text-sm font-medium text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)]"
                >
                  <span>Workspace</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              )}
              <div className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] pl-2.5 pr-1.5">
                <UserCheck className="h-3.5 w-3.5 text-[var(--color-link)]" aria-hidden="true" />
                <span className="max-w-[110px] truncate text-xs font-medium text-[var(--color-ink)]">
                  {actor.fullName || actor.email}
                </span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={signingOut}
                  aria-label="Sign out"
                  className="inline-flex h-6 items-center gap-1 rounded-[4px] px-2 text-xs text-[var(--color-body)] transition-colors hover:bg-[var(--color-hairline-soft)] hover:text-[var(--color-ink)]"
                >
                  <LogOut className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <Link
              href="/login"
              className="inline-flex h-9 items-center justify-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3.5 text-sm font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-hairline-soft)]"
            >
              Sign In
            </Link>
          )}

          <ThemeToggle />

          {/* Mobile menu button */}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] text-[var(--color-ink)] transition-colors hover:bg-[var(--color-hairline-soft)] md:hidden"
          >
            {mobileOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile navigation panel */}
      {mobileOpen ? (
        <div className="border-t border-[var(--color-hairline)] bg-[var(--color-canvas)] px-5 py-4 md:hidden">
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-[8px] px-3 py-2.5 text-sm font-medium text-[var(--color-body)] transition-colors hover:bg-[var(--color-hairline-soft)] hover:text-[var(--color-ink)]"
              >
                {item.label}
              </a>
            ))}
            <div className="my-2 border-t border-[var(--color-hairline)]" />
            {actor ? (
              <div className="flex flex-col gap-2">
                {isStudent ? (
                  <a
                    href={studentAppUrl}
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-[8px] bg-[var(--color-primary)] px-4 text-sm font-medium text-[var(--color-on-primary)]"
                  >
                    <Smartphone className="h-4 w-4" aria-hidden="true" />
                    <span>Open Student Voice App</span>
                  </a>
                ) : (
                  <Link
                    href="/dashboard"
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-[8px] bg-[var(--color-primary)] px-4 text-sm font-medium text-[var(--color-on-primary)]"
                  >
                    <span>Open Workspace</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={signingOut}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-4 text-sm font-medium text-[var(--color-ink)]"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2 pt-1">
                <Link
                  href="/login"
                  onClick={() => setMobileOpen(false)}
                  className="inline-flex h-10 items-center justify-center rounded-[100px] bg-[var(--color-primary)] px-4 text-sm font-medium text-[var(--color-on-primary)]"
                >
                  Student Sign In
                </Link>
                <Link
                  href="/login?portal=institution"
                  onClick={() => setMobileOpen(false)}
                  className="inline-flex h-10 items-center justify-center rounded-[100px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-4 text-sm font-medium text-[var(--color-ink)]"
                >
                  Institution Login
                </Link>
              </div>
            )}
          </nav>
        </div>
      ) : null}
    </header>
  );
}
