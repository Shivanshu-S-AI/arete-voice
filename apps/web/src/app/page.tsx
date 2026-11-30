import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckSquare,
  GraduationCap,
  Mic,
  ShieldCheck,
  Smartphone,
  UploadCloud,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/StatusBadge';
import { SystemHealthPanel } from '@/components/SystemHealthPanel';
import { Card } from '@/components/ui/card';
import { getServerAuthContext } from '@/lib/auth';
import { getWebPublicEnv } from '@/lib/env';

export const dynamic = 'force-dynamic';

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Add Course Files',
    detail: 'Upload PDF, Word, Slides, or text.',
    icon: UploadCloud,
  },
  {
    step: '02',
    title: 'Check & Publish',
    detail: 'Approve topics and goals.',
    icon: CheckSquare,
  },
  {
    step: '03',
    title: 'Voice Check',
    detail: 'Students explain in EN, HI, or Hinglish.',
    icon: Mic,
  },
  {
    step: '04',
    title: 'Class View',
    detail: 'Spot shared gaps without private logs.',
    icon: BarChart3,
  },
];

const ROLE_CARDS = [
  {
    title: 'School Admin',
    icon: ShieldCheck,
    items: ['Manage schools', 'Set privacy threshold', 'Oversee courses'],
  },
  {
    title: 'Teacher / Faculty',
    icon: GraduationCap,
    items: ['Upload course notes', 'Publish goals & codes', 'View class gaps'],
  },
  {
    title: 'Student',
    icon: BookOpen,
    items: ['Join with code', 'Practice by voice', 'Track skill growth'],
  },
];

export default async function HomePage() {
  const { actor } = await getServerAuthContext();
  const env = getWebPublicEnv();
  const isStaff = actor?.role === 'faculty' || actor?.role === 'institution_admin';
  const isStudent = Boolean(actor && !isStaff);

  return (
    <AppShell activePath="/" actor={actor}>
      <div className="space-y-8">
        <section className="arete-hero-mesh rounded-[16px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-6 py-10 sm:px-10">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-xl">
              <p className="font-mono text-xs font-medium uppercase leading-4 text-[var(--color-mute)]">
                ARETE LEARNING PLATFORM
              </p>
              <h1 className="mt-2 text-[32px] font-semibold leading-10 tracking-[-1.28px] text-[var(--color-ink)] sm:text-[44px] sm:leading-[48px] sm:tracking-[-2px]">
                Voice Learning. Clear Insights.
              </h1>
              <p className="mt-3 text-base leading-6 text-[var(--color-body)]">
                Upload course notes, publish goals, and track what your class understands.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {isStaff ? (
                <>
                  <Link
                    href="/dashboard"
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-[100px] bg-[var(--color-primary)] px-5 text-sm font-medium text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)]"
                  >
                    <BookOpen className="h-4 w-4" aria-hidden="true" />
                    <span>Open Courses Workspace</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/dashboard/analytics"
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-[100px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-5 text-sm font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-hairline-soft)]"
                  >
                    <BarChart3 className="h-4 w-4" aria-hidden="true" />
                    <span>Class Analytics</span>
                  </Link>
                </>
              ) : isStudent ? (
                <a
                  href={env.studentAppUrl}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-[100px] bg-[var(--color-primary)] px-5 text-sm font-medium text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)]"
                >
                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                  <span>Open Student Voice App</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
              ) : (
                <>
                  <Link
                    href="/login"
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-[100px] bg-[var(--color-primary)] px-5 text-sm font-medium text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)]"
                  >
                    <Smartphone className="h-4 w-4" aria-hidden="true" />
                    <span>Student Sign In</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/login?portal=institution"
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-[100px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-5 text-sm font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-hairline-soft)]"
                  >
                    <GraduationCap className="h-4 w-4" aria-hidden="true" />
                    <span>Institution Login</span>
                  </Link>
                </>
              )}
            </div>
          </div>

          {/* Visual 4-Step Workflow */}
          <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {WORKFLOW_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] text-[var(--color-ink)]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="font-mono text-[11px] text-[var(--color-mute)]">{item.step}</span>
                  </div>
                  <p className="mt-3 text-sm font-semibold text-[var(--color-ink)]">{item.title}</p>
                  <p className="mt-1 text-xs text-[var(--color-body)]">{item.detail}</p>
                </div>
              );
            })}
          </div>
        </section>

        <SystemHealthPanel />

        <Card className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-xs font-medium uppercase leading-4 text-[var(--color-mute)]">
                ACCESS ROLES
              </p>
              <h2 className="mt-1 text-[20px] font-semibold leading-7 tracking-[-0.4px] text-[var(--color-ink)]">
                Who Uses Arete
              </h2>
            </div>
            <StatusBadge label="Private by Design" tone="ok" />
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-3">
            {ROLE_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.title} className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] text-[var(--color-ink)]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <h3 className="text-sm font-semibold text-[var(--color-ink)]">{card.title}</h3>
                  </div>
                  <ul className="mt-3 space-y-1.5 text-xs text-[var(--color-body)]">
                    {card.items.map((line) => (
                      <li key={line}>• {line}</li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
