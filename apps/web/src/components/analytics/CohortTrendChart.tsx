'use client';

import React from 'react';
import { TrendingUp } from 'lucide-react';
import type { CohortPeriodSeriesPoint } from '@arete/shared';
import { InfoTooltip } from '@/components/analytics/AnalyticsTooltip';

export function CohortTrendChart({ series }: { series: CohortPeriodSeriesPoint[] }) {
  if (series.length === 0) {
    return null;
  }

  if (series.length === 1) {
    const pt = series[0];
    return (
      <div className="rounded-[10px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink)]">
            <TrendingUp className="h-3.5 w-3.5 text-[var(--color-link)]" aria-hidden="true" />
            <span>Learning Progress Over Time</span>
            <InfoTooltip text="Weekly trajectory unlocks once diagnostic evaluations span at least 2 distinct weeks." />
          </div>
          <span className="font-mono text-[11px] text-[var(--color-mute)]">
            Week of {pt.periodStart.slice(5)}
          </span>
        </div>
        <p className="mt-2 text-xs text-[var(--color-body)]">
          {pt.assessmentEvents} evaluation{pt.assessmentEvents === 1 ? '' : 's'} recorded in this
          initial week ({pt.demonstratedTransitions} demonstrated · +{pt.improvedOnReassessment}{' '}
          improved on recheck). Multi-week trend plots after a second week of data.
        </p>
      </div>
    );
  }

  const width = 560;
  const height = 160;
  const padLeft = 38;
  const padRight = 24;
  const padY = 18;
  const plotW = width - padLeft - padRight;
  const plotH = height - padY * 2;

  const rates = series.map((pt) => {
    const demoRate =
      pt.assessmentEvents > 0
        ? Math.round((pt.demonstratedTransitions / pt.assessmentEvents) * 100)
        : 0;
    const impRate =
      pt.reassessmentEvents > 0
        ? Math.round((pt.improvedOnReassessment / pt.reassessmentEvents) * 100)
        : 0;
    return { pt, demoRate, impRate };
  });

  const hasReassessment = rates.some((r) => r.pt.reassessmentEvents > 0);
  const xAt = (idx: number) =>
    rates.length > 1 ? padLeft + (idx / (rates.length - 1)) * plotW : padLeft + plotW / 2;
  const yAt = (pctVal: number) => padY + plotH - (pctVal / 100) * plotH;

  const demoPath = rates
    .map((r, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(r.demoRate).toFixed(1)}`)
    .join(' ');

  const areaPath = `${demoPath} L ${xAt(rates.length - 1).toFixed(1)} ${(padY + plotH).toFixed(1)} L ${xAt(0).toFixed(1)} ${(padY + plotH).toFixed(1)} Z`;

  return (
    <div className="rounded-[10px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink)]">
          <TrendingUp className="h-3.5 w-3.5 text-[var(--color-link)]" aria-hidden="true" />
          <span>Demonstrated Share Over Time</span>
          <InfoTooltip text="Weekly share of diagnostic transitions resulting in Demonstrated mastery vs reassessment improvements." />
        </div>
        <div className="flex items-center gap-3 text-[11px] text-[var(--color-body)]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[var(--color-link)]" />
            Demonstrated %
          </span>
          {hasReassessment ? (
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[var(--color-warning)]" />
              Reassessed Gain
            </span>
          ) : null}
        </div>
      </div>

      <div className="mt-3 w-full">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-40 w-full overflow-visible"
          role="img"
          aria-label="Weekly cohort understanding line chart"
        >
          {[0, 50, 100].map((tick) => {
            const y = yAt(tick);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke="var(--color-hairline)"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-[var(--color-mute)] font-mono text-[9px]"
                >
                  {tick}%
                </text>
              </g>
            );
          })}

          <path d={areaPath} fill="var(--color-link)" fillOpacity={0.08} />
          <path
            d={demoPath}
            fill="none"
            stroke="var(--color-link)"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {rates.map((r, i) => {
            const cx = xAt(i);
            const cy = yAt(r.demoRate);
            const iy = yAt(r.impRate);
            return (
              <g key={r.pt.periodStart}>
                <circle cx={cx} cy={cy} r={3.5} fill="var(--color-link)">
                  <title>{`${r.pt.periodStart}: ${r.demoRate}% demonstrated (${r.pt.assessmentEvents} checks)`}</title>
                </circle>
                {r.pt.reassessmentEvents > 0 ? (
                  <circle cx={cx} cy={iy} r={3} fill="var(--color-warning)">
                    <title>{`${r.pt.periodStart}: +${r.pt.improvedOnReassessment} improved on ${r.pt.reassessmentEvents} rechecks`}</title>
                  </circle>
                ) : null}
                <text
                  x={cx}
                  y={height - 2}
                  textAnchor="middle"
                  className="fill-[var(--color-mute)] font-mono text-[9px]"
                >
                  {r.pt.periodStart.slice(5)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
