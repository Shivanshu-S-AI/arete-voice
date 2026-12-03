import React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  Mic,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';

interface PerspectivesSectionProps {
  isStaff: boolean;
  isStudent: boolean;
  studentAppUrl: string;
}

export function PerspectivesSection({
  isStaff,
  isStudent,
  studentAppUrl,
}: PerspectivesSectionProps) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Panel 1: For Students */}
      <div
        id="for-students"
        className="flex min-w-0 flex-col justify-between rounded-[16px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-5 sm:p-8"
      >
        <div className="min-w-0">
          <span className="inline-flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-[0.06em] text-[var(--color-link)]">
            <Mic className="h-3.5 w-3.5" aria-hidden="true" />
            <span>For Students</span>
          </span>

          <h3 className="mt-4 text-[22px] font-semibold leading-7 tracking-[-0.44px] text-[var(--color-ink)]">
            Explain concepts. Find gaps.
          </h3>
          <p className="mt-2 text-sm leading-6 text-[var(--color-body)]">
            Speak your reasoning and check weak areas.
          </p>

          {/* Student Experience Preview */}
          <div className="mt-6 min-w-0 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
            <div className="flex items-center gap-2 border-b border-[var(--color-hairline)] pb-3">
              <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--color-link)]" aria-hidden="true" />
              <span className="truncate text-xs font-medium text-[var(--color-ink)]">
                Newton&apos;s Laws of Motion
              </span>
            </div>

            <div className="divide-y divide-[var(--color-hairline)]">
              <div className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0 text-[#ef4444]" aria-hidden="true" />
                  <span className="truncate text-xs text-[var(--color-ink)]">
                    Inertia during motion change
                  </span>
                </div>
                <span className="shrink-0 rounded-full border border-[#ef4444]/35 bg-[#ef4444]/10 px-2 py-0.5 text-[11px] font-medium text-[#ef4444]">
                  Needs Check
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <TrendingUp className="h-4 w-4 shrink-0 text-[#f5a623]" aria-hidden="true" />
                  <span className="truncate text-xs text-[var(--color-ink)]">
                    Mass and acceleration relation
                  </span>
                </div>
                <span className="shrink-0 rounded-full border border-[#f5a623]/35 bg-[#f5a623]/10 px-2 py-0.5 text-[11px] font-medium text-[#f5a623]">
                  Growing
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-link)]" aria-hidden="true" />
                  <span className="truncate text-xs text-[var(--color-ink)]">
                    Action-reaction force pairs
                  </span>
                </div>
                <span className="shrink-0 rounded-full border border-[var(--color-link)]/35 bg-[var(--color-link)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--color-link)]">
                  Clear
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 flex items-center border-t border-[var(--color-hairline)] pt-4">
          {isStudent ? (
            <a
              href={studentAppUrl}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-ink)] transition-colors hover:text-[var(--color-link)]"
            >
              <span>Open Student Voice App</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
          ) : (
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-ink)] transition-colors hover:text-[var(--color-link)]"
            >
              <span>Student Sign In</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      {/* Panel 2: For Educators */}
      <div
        id="for-educators"
        className="flex min-w-0 flex-col justify-between rounded-[16px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-5 sm:p-8"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-[0.06em] text-[#8b5cf6]">
              <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
              <span>For Educators</span>
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--color-mute)]">
              <ShieldCheck className="h-3 w-3 text-[#10b981]" aria-hidden="true" />
              Private
            </span>
          </div>

          <h3 className="mt-4 text-[22px] font-semibold leading-7 tracking-[-0.44px] text-[var(--color-ink)]">
            Track class understanding.
          </h3>
          <p className="mt-2 text-sm leading-6 text-[var(--color-body)]">
            Find shared class gaps to guide lessons.
          </p>

          {/* Educator Insights Preview */}
          <div className="mt-6 min-w-0 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
            <div className="flex items-center gap-2 border-b border-[var(--color-hairline)] pb-3">
              <BarChart3 className="h-3.5 w-3.5 shrink-0 text-[#8b5cf6]" aria-hidden="true" />
              <span className="truncate text-xs font-medium text-[var(--color-ink)]">
                Cohort Understanding
              </span>
            </div>

            {/* Segmented Distribution Bar */}
            <div className="mt-3.5">
              <div className="flex h-2.5 w-full overflow-hidden rounded-full border border-[var(--color-hairline)] bg-[var(--color-hairline-soft)]">
                <div className="h-full w-[42%] bg-[var(--color-link)]" />
                <div className="h-full w-[28%] bg-[#f5a623]" />
                <div className="h-full w-[18%] bg-[#ef4444]" />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-[var(--color-body)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--color-link)]" />
                  Clear
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#f5a623]" />
                  Growing
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#ef4444]" />
                  Shared Gap
                </span>
              </div>
            </div>

            {/* Shared Gap Preview */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-hairline)] pt-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--color-ink)]">
                  Common gap: Acceleration vs. Speed
                </p>
                <p className="text-[11px] text-[var(--color-mute)]">
                  Transcripts stay private.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--color-body)]">
                  Worked Examples
                </span>
                <span className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--color-body)]">
                  Re-explain
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 flex items-center border-t border-[var(--color-hairline)] pt-4">
          {isStaff ? (
            <Link
              href="/dashboard/analytics"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-ink)] transition-colors hover:text-[#8b5cf6]"
            >
              <span>Open Class Analytics</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          ) : (
            <Link
              href="/login?portal=institution"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-ink)] transition-colors hover:text-[#8b5cf6]"
            >
              <span>Institution Login</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
