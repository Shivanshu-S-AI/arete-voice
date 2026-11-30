import React from 'react';
import Link from 'next/link';
import type { AuthContext } from '@arete/shared';
import { getWebPublicEnv } from '@/lib/env';
import { WebNavLinks } from '@/components/WebNavLinks';

interface AppShellProps {
  activePath: '/' | '/login' | '/dashboard' | '/dashboard/analytics';
  actor?: AuthContext | null;
  children: React.ReactNode;
}

export function AppShell({ activePath, actor, children }: AppShellProps) {
  const env = getWebPublicEnv();

  return (
    <div className="min-h-screen bg-[var(--color-canvas)] text-[var(--color-ink)]">
      <header className="border-b border-[var(--color-hairline)] bg-[var(--color-canvas)]">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="text-[20px] font-semibold leading-7 tracking-[-0.4px] text-[var(--color-ink)]"
            >
              Arete
            </Link>
          </div>

          <WebNavLinks
            activePath={activePath}
            initialActor={actor}
            studentAppUrl={env.studentAppUrl}
          />
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] px-6 py-10">{children}</main>
    </div>
  );
}
