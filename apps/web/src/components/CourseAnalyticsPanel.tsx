'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import type { AnalyticsPeriodFilter, FacultyInterventionStatus } from '@arete/shared';
import { CourseInsightsSection } from '@/components/analytics/CourseInsightsSection';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  fetchCourseAnalyticsDashboard,
  recomputeCourseAnalytics,
  updateInterventionStatus,
} from '@/lib/apiClient';

const PERIOD_OPTIONS: Array<{ value: AnalyticsPeriodFilter; label: string }> = [
  { value: 'all', label: 'All Time' },
  { value: '7d', label: '7 Days' },
  { value: '30d', label: '30 Days' },
  { value: '90d', label: '90 Days' },
];

export function CourseAnalyticsPanel({ courseId }: { courseId: string }) {
  const queryClient = useQueryClient();
  const [subjectId, setSubjectId] = useState<string>('');
  const [topicId, setTopicId] = useState<string>('');
  const [period, setPeriod] = useState<AnalyticsPeriodFilter>('all');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const analyticsQuery = useQuery({
    queryKey: ['course-analytics', courseId, subjectId, topicId, period],
    queryFn: () =>
      fetchCourseAnalyticsDashboard(courseId, {
        subjectId: subjectId || undefined,
        topicId: topicId || undefined,
        period,
      }),
    enabled: Boolean(courseId),
  });

  const data = analyticsQuery.data;

  async function handleRecompute() {
    setBusyAction('recompute');
    setActionMsg(null);
    try {
      const res = await recomputeCourseAnalytics(courseId);
      setActionMsg(
        `Refreshed ${res.clustersCount} gap pattern(s) and ${res.interventionsCount} recommendation(s).`
      );
      await queryClient.invalidateQueries({ queryKey: ['course-analytics', courseId] });
      await queryClient.invalidateQueries({ queryKey: ['institution-analytics-overview'] });
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to refresh insights.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleInterventionStatus(id: string, status: FacultyInterventionStatus) {
    setBusyAction(id);
    setActionMsg(null);
    try {
      await updateInterventionStatus(id, status);
      await queryClient.invalidateQueries({ queryKey: ['course-analytics', courseId] });
      await queryClient.invalidateQueries({ queryKey: ['institution-analytics-overview'] });
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Failed updating intervention status.');
    } finally {
      setBusyAction(null);
    }
  }

  if (analyticsQuery.isLoading) {
    return (
      <Card className="p-6">
        <p className="text-xs text-[var(--color-body)]">Loading course analytics...</p>
      </Card>
    );
  }

  if (analyticsQuery.isError || !data) {
    return (
      <Card className="p-6">
        <p className="text-xs text-[var(--color-error-deep)]">
          {(analyticsQuery.error as Error)?.message ?? 'Unable to load course analytics.'}
        </p>
      </Card>
    );
  }

  const filteredTopics = subjectId
    ? data.filterOptions.topics.filter((t) => t.subjectId === subjectId)
    : data.filterOptions.topics;

  return (
    <div className="space-y-5">
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {data.filterOptions.subjects.length > 0 ? (
              <select
                aria-label="Filter course analytics by subject"
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setTopicId('');
                }}
                className="h-9 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 text-sm text-[var(--color-ink)]"
              >
                <option value="">All Subjects</option>
                {data.filterOptions.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            ) : null}

            {filteredTopics.length > 0 ? (
              <select
                aria-label="Filter course analytics by topic"
                value={topicId}
                onChange={(e) => setTopicId(e.target.value)}
                className="h-9 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 text-sm text-[var(--color-ink)]"
              >
                <option value="">All Topics</option>
                {filteredTopics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            ) : null}

            <select
              aria-label="Filter course analytics by period"
              value={period}
              onChange={(e) => setPeriod(e.target.value as AnalyticsPeriodFilter)}
              className="h-9 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 text-sm text-[var(--color-ink)]"
            >
              {PERIOD_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <Button
            size="sm"
            variant="outline"
            disabled={busyAction === 'recompute'}
            onClick={() => void handleRecompute()}
          >
            <RefreshCw
              className={`mr-1.5 h-3.5 w-3.5 ${busyAction === 'recompute' ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {busyAction === 'recompute' ? 'Refreshing...' : 'Refresh Insights'}
          </Button>
        </div>

        {actionMsg ? (
          <p className="mt-3 text-xs text-[var(--color-body)]">{actionMsg}</p>
        ) : null}
      </Card>

      <CourseInsightsSection
        data={data}
        busyAction={busyAction}
        hasNarrowFilters={Boolean(subjectId || topicId || period !== 'all')}
        onClearFilters={() => {
          setSubjectId('');
          setTopicId('');
          setPeriod('all');
        }}
        onInterventionStatus={(id, status) => void handleInterventionStatus(id, status)}
      />
    </div>
  );
}
