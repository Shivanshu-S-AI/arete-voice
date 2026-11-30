import React from 'react';
import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import { CourseWorkspaceClient } from '@/components/CourseWorkspaceClient';
import { Card } from '@/components/ui/card';
import { getServerAuthContext } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function CourseDetailPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { courseId } = await params;
  const { actor } = await getServerAuthContext();

  return (
    <AppShell activePath="/dashboard">
      {!actor ? (
        <Card className="p-6">
          <p className="text-sm font-medium text-[var(--color-ink)]">Authentication required</p>
          <p className="mt-1 text-xs text-[var(--color-body)]">
            Sign in to access course materials and curriculum controls.
          </p>
          <Link
            href="/login"
            className="mt-4 inline-flex h-8 items-center rounded-[6px] bg-[var(--color-primary)] px-3 text-xs font-medium text-[var(--color-on-primary)]"
          >
            Go to Sign In
          </Link>
        </Card>
      ) : (
        <CourseWorkspaceClient courseId={courseId} />
      )}
    </AppShell>
  );
}
