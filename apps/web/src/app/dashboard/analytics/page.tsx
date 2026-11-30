import React from 'react';
import Link from 'next/link';
import { ArrowRight, Smartphone } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { InstitutionAnalyticsClient } from '@/components/InstitutionAnalyticsClient';
import { Card } from '@/components/ui/card';
import { getServerAuthContext } from '@/lib/auth';
import { getWebPublicEnv } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ courseId?: string }>;
}) {
  const { courseId } = await searchParams;
  const { actor } = await getServerAuthContext();
  const env = getWebPublicEnv();
  const isStudent = actor?.role === 'student';

  return (
    <AppShell activePath="/dashboard/analytics" actor={actor}>
      {!actor ? (
        <Card className="p-6">
          <p className="text-sm font-medium text-[var(--color-ink)]">Authentication required</p>
          <p className="mt-1 text-xs text-[var(--color-body)]">
            Sign in with a faculty or institution administrator account to view cohort analytics.
          </p>
          <Link
            href="/login?portal=institution"
            className="mt-4 inline-flex h-8 items-center rounded-[6px] bg-[var(--color-primary)] px-3 text-xs font-medium text-[var(--color-on-primary)]"
          >
            Go to Institution Sign In
          </Link>
        </Card>
      ) : isStudent ? (
        <Card className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[var(--color-ink)]">
                <Smartphone className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-semibold text-[var(--color-ink)]">
                  Cohort Analytics Is for Institution Staff
                </p>
                <p className="mt-1 text-xs text-[var(--color-body)]">
                  View your personal skill growth and diagnostic reports inside the Student App.
                </p>
              </div>
            </div>
            <a
              href={env.studentAppUrl}
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-[var(--color-primary)] px-4 text-xs font-medium text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)]"
            >
              <span>Open Student App</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </Card>
      ) : (
        <InstitutionAnalyticsClient initialCourseId={courseId} />
      )}
    </AppShell>
  );
}
