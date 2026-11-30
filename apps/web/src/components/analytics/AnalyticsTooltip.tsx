'use client';

import React from 'react';
import { HelpCircle } from 'lucide-react';

export function InfoTooltip({ text, label }: { text: string; label?: string }) {
  return (
    <span className="group relative inline-flex items-center">
      <button
        type="button"
        aria-label={label ?? text}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--color-mute)] transition-colors hover:text-[var(--color-ink)] focus:outline-none"
      >
        <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 hidden w-56 -translate-x-1/2 rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-2.5 py-2 text-[11px] font-normal normal-case leading-4 tracking-normal text-[var(--color-body)] shadow-md group-hover:block group-focus-within:block"
      >
        {text}
      </span>
    </span>
  );
}

export function UnderstandingStackedBar({
  demonstrated,
  emerging,
  uncertain,
  notYetAssessed,
  heightClass = 'h-2.5',
  showLegend = false,
}: {
  demonstrated: number;
  emerging: number;
  uncertain: number;
  notYetAssessed: number;
  heightClass?: string;
  showLegend?: boolean;
}) {
  const total = demonstrated + emerging + uncertain + notYetAssessed;
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
  const wPct = (n: number) => (total > 0 ? `${(n / total) * 100}%` : '0%');

  const segments = [
    {
      key: 'demo',
      label: 'Demonstrated',
      count: demonstrated,
      colorClass: 'bg-[var(--color-link)]',
      textClass: 'text-[var(--color-link-deep)]',
    },
    {
      key: 'emerging',
      label: 'Emerging',
      count: emerging,
      colorClass: 'bg-[var(--color-warning)]',
      textClass: 'text-[var(--color-warning-deep)]',
    },
    {
      key: 'uncertain',
      label: 'Uncertain',
      count: uncertain,
      colorClass: 'bg-[var(--color-error)]',
      textClass: 'text-[var(--color-error-deep)]',
    },
    {
      key: 'unassessed',
      label: 'Unassessed',
      count: notYetAssessed,
      colorClass: 'bg-[var(--color-hairline-strong)]',
      textClass: 'text-[var(--color-mute)]',
    },
  ];

  return (
    <div className="space-y-2.5">
      <div
        className={`flex w-full overflow-hidden rounded-full border border-[var(--color-hairline)] bg-[var(--color-hairline-soft)] ${heightClass}`}
        title={
          total > 0
            ? `Demonstrated ${pct(demonstrated)}% · Emerging ${pct(emerging)}% · Uncertain ${pct(uncertain)}% · Unassessed ${pct(notYetAssessed)}%`
            : 'No student evaluations yet'
        }
      >
        {total > 0 ? (
          segments.map((seg) =>
            seg.count > 0 ? (
              <div
                key={seg.key}
                style={{ width: wPct(seg.count) }}
                className={`${seg.colorClass} transition-all`}
                title={`${seg.label}: ${seg.count} (${pct(seg.count)}%)`}
              />
            ) : null
          )
        ) : null}
      </div>

      {showLegend ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          {segments.map((seg) => (
            <div key={seg.key} className="inline-flex items-center gap-1.5">
              <span className={`inline-block h-2 w-2 rounded-full ${seg.colorClass}`} />
              <span className="text-[var(--color-body)]">{seg.label}</span>
              <span className="font-mono font-medium tabular-nums text-[var(--color-ink)]">
                {seg.count}
                {total > 0 ? (
                  <span className="text-[var(--color-mute)]"> ({pct(seg.count)}%)</span>
                ) : null}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
