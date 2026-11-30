import React from 'react';
import Link from 'next/link';
import { ArrowRight, Database, ShieldCheck, Smartphone, UserCheck } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { InstitutionWorkspaceClient } from '@/components/InstitutionWorkspaceClient';
import { SignOutButton } from '@/components/SignOutButton';
import { StatusBadge } from '@/components/StatusBadge';
import { Card } from '@/components/ui/card';
import { getServerAuthContext } from '@/lib/auth';
import { getWebPublicEnv } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const { configured, localDevMode, actor } = await getServerAuthContext();
  const env = getWebPublicEnv();
  const isStudent = actor?.role === 'student';

  return (
    <AppShell activePath="/dashboard" actor={actor}>
      <div className="space-y-6">
        <Card className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-mono text-xs font-medium uppercase leading-4 text-[var(--color-mute)]">
                SCHOOL WORKSPACE
              </p>
              <h1 className="mt-1 text-[20px] font-semibold leading-7 tracking-[-0.4px] text-[var(--color-ink)]">
                Courses &amp; Files
              </h1>
              <p className="mt-1 text-sm leading-5 text-[var(--color-body)]">
                Manage schools, courses, files, and learning goals.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {localDevMode ? <StatusBadge label="Demo" tone="neutral" /> : null}
              {actor ? <SignOutButton /> : null}
            </div>
          </div>

          {!actor ? (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
              <div>
                <p className="text-sm font-medium text-[var(--color-ink)]">
                  {configured ? 'No active session' : 'Sign in to open institutional workspace'}
                </p>
                <p className="mt-0.5 text-xs text-[var(--color-body)]">
                  {configured
                    ? 'Sign in as an institution administrator or faculty member.'
                    : 'Supabase is unconfigured; choose a Local Dev Session on the sign-in page to run live workflows.'}
                </p>
              </div>
              <Link
                href="/login?portal=institution"
                className="inline-flex h-8 items-center rounded-[6px] bg-[var(--color-primary)] px-3 text-sm font-medium text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)]"
              >
                Go to Institution Sign In
              </Link>
            </div>
          ) : (
            <div className="mt-5 grid gap-4 sm:grid-cols-3">
              <div className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3">
                <div className="flex items-center gap-1.5 text-xs text-[var(--color-mute)]">
                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>User</span>
                </div>
                <div className="mt-1 truncate text-sm font-medium text-[var(--color-ink)]">{actor.email}</div>
              </div>
              <div className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3">
                <div className="flex items-center gap-1.5 text-xs text-[var(--color-mute)]">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Role</span>
                </div>
                <div className="mt-1 text-sm font-medium text-[var(--color-ink)]">
                  {actor.role === 'institution_admin'
                    ? 'School Admin'
                    : actor.role === 'student'
                    ? 'Student'
                    : 'Faculty'}
                </div>
              </div>
              <div className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3">
                <div className="flex items-center gap-1.5 text-xs text-[var(--color-mute)]">
                  <Database className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Workspace</span>
                </div>
                <div className="mt-1">
                  <StatusBadge
                    label={configured ? 'Synced' : 'Local'}
                    tone={configured ? 'ok' : 'neutral'}
                  />
                </div>
              </div>
            </div>
          )}
        </Card>

        {actor && isStudent ? (
          <Card className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[var(--color-ink)]">
                  <Smartphone className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-base font-semibold text-[var(--color-ink)]">Open the Student App</h2>
                  <p className="mt-1 text-sm text-[var(--color-body)]">
                    This portal is for teachers and school admins. Use the Student App for your courses, voice practice, and progress.
                  </p>
                </div>
              </div>
              <a
                href={env.studentAppUrl}
                className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-[var(--color-primary)] px-4 text-sm font-medium text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)]"
              >
                <span>Open Student App</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          </Card>
        ) : null}

        {actor && !isStudent ? <InstitutionWorkspaceClient /> : null}
      </div>
    </AppShell>
  );
}
