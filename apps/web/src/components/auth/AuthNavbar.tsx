'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, GraduationCap } from 'lucide-react';
import { ThemeToggle } from '@/components/ThemeProvider';

export function AuthNavbar() {
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--color-hairline)] bg-[var(--color-canvas)]/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          href="/"
          className="inline-flex min-h-[40px] items-center gap-2.5 text-[var(--color-ink)] transition-opacity hover:opacity-85"
        >
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] bg-[var(--color-primary)] text-[var(--color-on-primary)]">
            <GraduationCap className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="text-[18px] font-semibold leading-none tracking-[-0.4px]">
            Arete
          </span>
        </Link>

        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3 text-sm font-medium text-[var(--color-body)] transition-colors hover:bg-[var(--color-hairline-soft)] hover:text-[var(--color-ink)]"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Home</span>
            <span className="hidden sm:inline">Back to Home</span>
          </Link>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}

