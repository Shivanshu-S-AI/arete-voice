'use client';

import React from 'react';
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Check,
  Layers,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import type {
  CourseAnalyticsDashboardResponse,
  FacultyInterventionStatus,
} from '@arete/shared';
import { InfoTooltip, UnderstandingStackedBar } from '@/components/analytics/AnalyticsTooltip';
import { CohortTrendChart } from '@/components/analytics/CohortTrendChart';
import { TopicConceptHeatmap } from '@/components/analytics/TopicConceptHeatmap';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

const INTERVENTION_META: Record<
  string,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  re_explain: { label: 'Re-explain', icon: BookOpen },
  add_examples: { label: 'Worked Examples', icon: Layers },
  revisit_prerequisite: { label: 'Prerequisites', icon: Target },
  classroom_discussion: { label: 'Discussion', icon: MessageSquare },
  follow_up_diagnostic: { label: 'Follow-up Check', icon: Sparkles },
};

export function CourseInsightsSection({
  data,
  busyAction,
  hasNarrowFilters,
  onClearFilters,
  onInterventionStatus,
}: {
  data: CourseAnalyticsDashboardResponse;
  busyAction: string | null;
  hasNarrowFilters?: boolean;
  onClearFilters?: () => void;
  onInterventionStatus: (id: string, status: FacultyInterventionStatus) => void;
}) {
  const dist = data.summary.cohortDistribution;

  // 1. Privacy Guard State
  if (data.privacy.privacySuppressed) {
    return (
      <Card className="p-6">
        <div className="flex flex-wrap items-start gap-4">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[var(--color-warning)]/40 bg-[var(--color-warning-soft)] text-[var(--color-warning-deep)]">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-[var(--color-ink)]">
                Cohort Privacy Floor Active
              </h3>
              <StatusBadge label={`Minimum ${data.privacy.minCohortSize} students`} tone="warn" />
            </div>
            <p className="text-xs leading-5 text-[var(--color-body)]">
              {data.privacy.suppressionReason ??
                `Detailed breakdowns unlock once at least ${data.privacy.minCohortSize} students participate in this cohort or filter slice. Currently ${data.privacy.enrolledStudentCount} student(s) enrolled.`}
            </p>
            {hasNarrowFilters && onClearFilters ? (
              <div className="pt-1">
                <Button size="sm" variant="outline" onClick={onClearFilters}>
                  Reset Subject &amp; Period Filters
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </Card>
    );
  }

  // 2. Empty Assessment State (honest: preserves real enrolled & published goal counts, zero fabricated charts)
  if (dist.totalStudents === 0 || dist.assessedStudents === 0) {
    return (
      <Card className="p-6">
        <div className="flex flex-wrap items-start gap-4">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[var(--color-mute)]">
            <BarChart3 className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 space-y-1.5">
            <h3 className="text-sm font-semibold text-[var(--color-ink)]">
              {dist.totalStudents === 0
                ? 'No Students Enrolled Yet'
                : 'Awaiting Diagnostic Assessments'}
            </h3>
            <p className="text-xs leading-5 text-[var(--color-body)]">
              {dist.totalStudents === 0
                ? `Share this course's enrolment code so students can join (${data.summary.totalPublishedObjectives} published goal${data.summary.totalPublishedObjectives === 1 ? '' : 's'} ready).`
                : `${dist.totalStudents} student${dist.totalStudents === 1 ? ' is' : 's are'} enrolled across ${data.summary.totalPublishedObjectives} published goal${data.summary.totalPublishedObjectives === 1 ? '' : 's'}. Once learners complete voice or text diagnostic checks, understanding distribution, weekly trends, topic heatmaps, and misconception cards will appear here.`}
            </p>
          </div>
        </div>
      </Card>
    );
  }

  const totalStateSlots =
    dist.demonstrated + dist.emerging + dist.uncertain + dist.notYetAssessed;

  return (
    <div className="space-y-5">
      {/* Learning Overview Visualizations: Stacked Distribution + Progress Line Chart */}
      <Card className="p-5 sm:p-6">
        <div className="space-y-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <h3 className="text-sm font-semibold text-[var(--color-ink)]">
                  Understanding Distribution
                </h3>
                <InfoTooltip text="Aggregated mastery across every student-objective pair in the active filter scope. Calculated strictly from structured diagnostic evidence." />
              </div>
              <span className="font-mono text-[11px] tabular-nums text-[var(--color-mute)]">
                {dist.assessedStudents}/{dist.totalStudents} learners checked · {totalStateSlots}{' '}
                pairs
              </span>
            </div>

            <div className="mt-3">
              <UnderstandingStackedBar
                demonstrated={dist.demonstrated}
                emerging={dist.emerging}
                uncertain={dist.uncertain}
                notYetAssessed={dist.notYetAssessed}
                heightClass="h-3"
                showLegend
              />
            </div>
          </div>

          <CohortTrendChart series={data.periodSeries} />
        </div>
      </Card>

      {/* Topic & Concept Understanding Heatmap */}
      <Card className="p-5 sm:p-6">
        <TopicConceptHeatmap
          topics={data.topicBreakdowns}
          objectives={data.objectiveBreakdowns}
        />
      </Card>

      {/* Misconception Analysis & Interventions */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <AlertCircle className="h-4 w-4 text-[var(--color-warning-deep)]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[var(--color-ink)]">
                Misconception Patterns
              </h3>
              <InfoTooltip text="Recurring conceptual gaps detected across at least 2 independent diagnostic observations." />
            </div>
            <span className="font-mono text-[11px] tabular-nums text-[var(--color-mute)]">
              {data.misconceptionClusters.length}
            </span>
          </div>

          {data.misconceptionClusters.length === 0 ? (
            <p className="mt-3 text-xs leading-5 text-[var(--color-body)]">
              No recurring conceptual gaps (&ge; 2 observations) detected under the current filter
              selection.
            </p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {data.misconceptionClusters.map((cl) => (
                <div
                  key={cl.id}
                  className="rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase text-[var(--color-mute)]">
                      {cl.objectiveCode ?? 'LO'} · {cl.category}
                    </span>
                    <StatusBadge
                      label={`${cl.observationCount} obs · ${cl.affectedStudentCount} learners`}
                      tone="warn"
                    />
                  </div>
                  <p className="mt-1 text-sm font-medium text-[var(--color-ink)]">
                    {cl.canonicalLabel}
                  </p>
                  <p className="mt-0.5 text-xs leading-4 text-[var(--color-body)]">
                    {cl.evidenceSummary}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-[var(--color-link-deep)]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[var(--color-ink)]">
                Recommended Interventions
              </h3>
              <InfoTooltip text="Evidence-grounded teaching steps linked to observed misconception patterns." />
            </div>
            <span className="font-mono text-[11px] tabular-nums text-[var(--color-mute)]">
              {data.interventions.length}
            </span>
          </div>

          {data.interventions.length === 0 ? (
            <p className="mt-3 text-xs leading-5 text-[var(--color-body)]">
              Suggested actions will appear once shared conceptual gaps or elevated uncertainty
              trigger recommendations.
            </p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {data.interventions.map((iv) => {
                const meta = INTERVENTION_META[iv.interventionType] ?? {
                  label: iv.interventionType,
                  icon: Sparkles,
                };
                const Icon = meta.icon;
                return (
                  <div
                    key={iv.id}
                    className="rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase text-[var(--color-mute)]">
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                        {meta.label} · {iv.objectiveCode ?? iv.topicTitle ?? 'Topic'}
                      </span>
                      <StatusBadge
                        label={iv.status}
                        tone={
                          iv.status === 'applied'
                            ? 'ok'
                            : iv.status === 'acknowledged'
                            ? 'warn'
                            : 'neutral'
                        }
                      />
                    </div>
                    <p className="mt-1 text-sm font-medium text-[var(--color-ink)]">{iv.title}</p>
                    <p className="mt-0.5 text-xs leading-4 text-[var(--color-body)]">
                      {iv.rationale}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {iv.status === 'suggested' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyAction === iv.id}
                          onClick={() => onInterventionStatus(iv.id, 'acknowledged')}
                        >
                          Acknowledge
                        </Button>
                      ) : null}
                      {iv.status !== 'applied' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyAction === iv.id}
                          onClick={() => onInterventionStatus(iv.id, 'applied')}
                        >
                          <Check className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                          Applied
                        </Button>
                      ) : null}
                      {iv.status !== 'dismissed' ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyAction === iv.id}
                          onClick={() => onInterventionStatus(iv.id, 'dismissed')}
                        >
                          <X className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                          Dismiss
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
