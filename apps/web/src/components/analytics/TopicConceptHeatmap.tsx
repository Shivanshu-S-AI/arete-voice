'use client';

import React from 'react';
import { Grid } from 'lucide-react';
import type {
  CohortObjectiveAnalyticsRow,
  TopicUnderstandingBreakdown,
} from '@arete/shared';
import { InfoTooltip, UnderstandingStackedBar } from '@/components/analytics/AnalyticsTooltip';

function resolveHeatTone(obj: CohortObjectiveAnalyticsRow): {
  surfaceClass: string;
  badgeText: string;
  badgeClass: string;
  label: string;
} {
  if (obj.privacySuppressed || obj.assessedStudents === 0) {
    return {
      surfaceClass: 'border-[var(--color-hairline)] bg-[var(--color-canvas)]',
      badgeText: 'Unassessed',
      badgeClass: 'text-[var(--color-mute)]',
      label: 'No checks yet',
    };
  }
  const diff = obj.difficultyIndex ?? 0;
  if (diff >= 0.6) {
    return {
      surfaceClass: 'border-[var(--color-error)]/40 bg-[var(--color-error-soft)]',
      badgeText: `${Math.round(diff * 100)}% gap`,
      badgeClass: 'text-[var(--color-error-deep)]',
      label: 'Needs attention',
    };
  }
  if (diff >= 0.3) {
    return {
      surfaceClass: 'border-[var(--color-warning)]/40 bg-[var(--color-warning-soft)]',
      badgeText: `${Math.round(diff * 100)}% gap`,
      badgeClass: 'text-[var(--color-warning-deep)]',
      label: 'Developing',
    };
  }
  return {
    surfaceClass: 'border-[var(--color-link)]/30 bg-[var(--color-link-soft)]',
    badgeText: 'Strong',
    badgeClass: 'text-[var(--color-link-deep)]',
    label: 'Well understood',
  };
}

export function TopicConceptHeatmap({
  topics,
  objectives,
}: {
  topics: TopicUnderstandingBreakdown[];
  objectives: CohortObjectiveAnalyticsRow[];
}) {
  if (topics.length === 0) {
    return (
      <div className="rounded-[10px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-5 text-xs text-[var(--color-body)]">
        No published topics match the current filters.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Grid className="h-4 w-4 text-[var(--color-mute)]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[var(--color-ink)]">
            Topic &amp; Concept Heatmap
          </h3>
          <InfoTooltip text="Color intensity reflects difficulty index across assessed students: blue = strong mastery, amber = developing/emerging, crimson = high uncertainty." />
        </div>
        <span className="font-mono text-[11px] text-[var(--color-mute)]">
          {topics.length} topic{topics.length === 1 ? '' : 's'} · {objectives.length} goal
          {objectives.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="space-y-3">
        {topics.map((tb) => {
          const tObjs = objectives.filter((o) => o.topicId === tb.topicId);
          return (
            <div
              key={tb.topicId}
              className="rounded-[10px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-[10px] uppercase text-[var(--color-mute)]">
                    {tb.subjectTitle}
                    {tb.chapterTitle ? ` · ${tb.chapterTitle}` : ''}
                  </p>
                  <h4 className="mt-0.5 text-sm font-semibold text-[var(--color-ink)]">
                    {tb.topicTitle}
                  </h4>
                </div>
                <div className="w-full sm:w-44">
                  <UnderstandingStackedBar
                    demonstrated={tb.demonstratedCount}
                    emerging={tb.emergingCount}
                    uncertain={tb.uncertainCount}
                    notYetAssessed={tb.notYetAssessedCount}
                    heightClass="h-2"
                  />
                </div>
              </div>

              {tObjs.length > 0 ? (
                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {tObjs.map((obj) => {
                    const tone = resolveHeatTone(obj);
                    return (
                      <div
                        key={obj.objectiveId}
                        title={`${obj.objectiveStatement}\nAssessed: ${obj.assessedStudents}/${obj.totalEnrolledStudents} | Demo: ${obj.demonstratedCount}, Emerging: ${obj.emergingCount}, Uncertain: ${obj.uncertainCount}`}
                        className={`rounded-[8px] border p-3 transition-colors ${tone.surfaceClass}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-medium text-[var(--color-ink)]">
                            {obj.objectiveCode ?? 'LO'}
                          </span>
                          <span className={`font-mono text-[11px] font-medium ${tone.badgeClass}`}>
                            {tone.badgeText}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs leading-4 text-[var(--color-ink)]">
                          {obj.objectiveStatement}
                        </p>
                        <div className="mt-2 flex items-center justify-between font-mono text-[10px] text-[var(--color-body)]">
                          <span>
                            {obj.assessedStudents}/{obj.totalEnrolledStudents} checked
                          </span>
                          <span>
                            {obj.demonstratedCount}D · {obj.emergingCount}E · {obj.uncertainCount}U
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
