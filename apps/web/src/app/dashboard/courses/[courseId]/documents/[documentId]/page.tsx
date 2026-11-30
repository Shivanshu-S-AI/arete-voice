import React from 'react';
import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import { DocumentReviewClient } from '@/components/DocumentReviewClient';
import { Card } from '@/components/ui/card';
import { getServerAuthContext } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function DocumentReviewPage({
  params,
}: {
  params: Promise<{ courseId: string; documentId: string }>;
}) {
  const { courseId, documentId } = await params;
  const { actor } = await getServerAuthContext();

  return (
    <AppShell activePath="/dashboard">
      {!actor ? (
        <Card className="p-6">
          <p className="text-sm font-medium text-[var(--color-ink)]">Authentication required</p>
          <Link
            href="/login"
            className="mt-4 inline-flex h-8 items-center rounded-[6px] bg-[var(--color-primary)] px-3 text-xs font-medium text-[var(--color-on-primary)]"
          >
            Go to Sign In
          </Link>
        </Card>
      ) : (
        <DocumentReviewClient courseId={courseId} documentId={documentId} />
      )}
    </AppShell>
  );
}
