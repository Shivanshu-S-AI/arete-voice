'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import type {
  AnalyticsPeriodFilter,
  FacultyInterventionStatus,
} from '@arete/shared';
import { InfoTooltip, UnderstandingStackedBar } from '@/components/analytics/AnalyticsTooltip';
import { CourseInsightsSection } from '@/components/analytics/CourseInsightsSection';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  fetchCourseAnalyticsDashboard,
  fetchInstitutionAnalyticsOverview,
  recomputeCourseAnalytics,
  updateInstitutionAnalyticsSettings,
  updateInterventionStatus,
} from '@/lib/apiClient';

const PERIOD_OPTIONS: Array<{ value: AnalyticsPeriodFilter; label: string }> = [
  { value: 'all', label: 'All Time' },
  { value: '7d', label: '7 Days' },
  { value: '30d', label: '30 Days' },
  { value: '90d', label: '90 Days' },
];

export function InstitutionAnalyticsClient({ initialCourseId }: { initialCourseId?: string }) {
  const queryClient = useQueryClient();

  const [institutionId, setInstitutionId] = useState<string>('');
  const [programmeId, setProgrammeId] = useState<string>('');
  const [selectedCourseId, setSelectedCourseId] = useState<string>(initialCourseId ?? '');
  const [subjectId, setSubjectId] = useState<string>('');
  const [topicId, setTopicId] = useState<string>('');
  const [period, setPeriod] = useState<AnalyticsPeriodFilter>('all');

  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [adminPrivacyOpen, setAdminPrivacyOpen] = useState(false);
  const [minCohortInput, setMinCohortInput] = useState<string>('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const overviewQuery = useQuery({
    queryKey: ['institution-analytics-overview', institutionId, programmeId, period],
    queryFn: () =>
      fetchInstitutionAnalyticsOverview({
        institutionId: institutionId || undefined,
        programmeId: programmeId || undefined,
        period,
      }),
  });

  const data = overviewQuery.data;
  const activeInst = data?.activeInstitution ?? null;
  const isAdmin = activeInst?.viewerRole === 'institution_admin';
  const courses = data?.courses ?? [];
  const effectiveCourseId =
    selectedCourseId && courses.some((c) => c.course.id === selectedCourseId)
      ? selectedCourseId
      : courses[0]?.course.id ?? '';

  const courseQuery = useQuery({
    queryKey: ['course-analytics', effectiveCourseId, subjectId, topicId, period],
    queryFn: () =>
      fetchCourseAnalyticsDashboard(effectiveCourseId, {
        subjectId: subjectId || undefined,
        topicId: topicId || undefined,
        period,
      }),
    enabled: Boolean(effectiveCourseId),
  });

  const courseData = courseQuery.data;
  const filteredTopics = courseData
    ? subjectId
      ? courseData.filterOptions.topics.filter((t) => t.subjectId === subjectId)
      : courseData.filterOptions.topics
    : [];

  const activeAdvancedCount =
    (programmeId ? 1 : 0) +
    (subjectId ? 1 : 0) +
    (topicId ? 1 : 0) +
    (data && data.institutions.length > 1 && institutionId ? 1 : 0);

  function clearFilters() {
    setProgrammeId('');
    setSubjectId('');
    setTopicId('');
    setPeriod('all');
  }

  async function handleRecompute() {
    if (!effectiveCourseId) return;
    setBusyAction('recompute');
    setFeedback(null);
    try {
      const res = await recomputeCourseAnalytics(effectiveCourseId);
      setFeedback({
        tone: 'ok',
        text: `Insights refreshed (${res.clustersCount} misconception pattern${res.clustersCount === 1 ? '' : 's'}, ${res.interventionsCount} action${res.interventionsCount === 1 ? '' : 's'}).`,
      });
      await queryClient.invalidateQueries({ queryKey: ['course-analytics', effectiveCourseId] });
      await queryClient.invalidateQueries({ queryKey: ['institution-analytics-overview'] });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to refresh insights.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleInterventionStatus(id: string, status: FacultyInterventionStatus) {
    setBusyAction(id);
    setFeedback(null);
    try {
      await updateInterventionStatus(id, status);
      await queryClient.invalidateQueries({ queryKey: ['course-analytics', effectiveCourseId] });
      await queryClient.invalidateQueries({ queryKey: ['institution-analytics-overview'] });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed updating intervention status.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveAdminThreshold(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInst || !isAdmin) return;
    const val = Number.parseInt(
      minCohortInput || String(activeInst.analyticsMinCohortSize),
      10
    );
    if (!Number.isFinite(val) || val < 5 || val > 50) {
      setFeedback({
        tone: 'error',
        text: 'Minimum cohort privacy floor must be between 5 and 50 students.',
      });
      return;
    }
    setBusyAction('privacy');
    setFeedback(null);
    try {
      await updateInstitutionAnalyticsSettings(activeInst.id, val);
      setMinCohortInput('');
      setAdminPrivacyOpen(false);
      setFeedback({
        tone: 'ok',
        text: `Institution privacy floor updated to ${val} students.`,
      });
      await queryClient.invalidateQueries({ queryKey: ['institution-analytics-overview'] });
      await queryClient.invalidateQueries({ queryKey: ['course-analytics'] });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to update threshold.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  if (overviewQuery.isLoading) {
    return (
      <Card className="p-6">
        <p className="text-sm text-[var(--color-body)]">Loading analytics...</p>
      </Card>
    );
  }

  if (overviewQuery.isError || !data) {
    return (
      <Card className="p-6">
        <p className="font-mono text-xs uppercase text-[var(--color-error-deep)]">
          Unable to Load Analytics
        </p>
        <p className="mt-1 text-sm text-[var(--color-body)]">
          {(overviewQuery.error as Error)?.message ?? 'Check institutional permissions and retry.'}
        </p>
      </Card>
    );
  }

  const dist = courseData?.summary.cohortDistribution;
  const suppressed = Boolean(courseData?.privacy.privacySuppressed);

  return (
    <div className="space-y-6">
      {/* 1. Page Heading */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold leading-8 tracking-[-0.6px] text-[var(--color-ink)]">
            Learning Analytics
          </h1>
          <p className="mt-1 text-sm text-[var(--color-body)]">
            Aggregated cohort understanding and shared learning gaps across courses.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && activeInst ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setAdminPrivacyOpen((v) => !v)}
            >
              <Shield className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Privacy ({activeInst.analyticsMinCohortSize}+)
            </Button>
          ) : null}

          {effectiveCourseId ? (
            <Button
              type="button"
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
          ) : null}
        </div>
      </div>

      {/* Admin-Only Privacy Threshold Drawer (Hidden from regular faculty & out of main dashboard) */}
      {isAdmin && adminPrivacyOpen && activeInst ? (
        <Card className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-[var(--color-ink)]">
                Institution Cohort Privacy Floor ({activeInst.code})
              </p>
              <p className="text-xs text-[var(--color-body)]">
                Minimum enrolled/assessed students required before subgroup charts appear (floor:
                5–50).
              </p>
            </div>
            <form onSubmit={(e) => void handleSaveAdminThreshold(e)} className="flex items-center gap-2">
              <input
                type="number"
                min={5}
                max={50}
                aria-label="Minimum cohort size"
                placeholder={String(activeInst.analyticsMinCohortSize)}
                value={minCohortInput}
                onChange={(e) => setMinCohortInput(e.target.value)}
                className="h-8 w-20 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-2.5 text-sm text-[var(--color-ink)]"
              />
              <Button type="submit" size="sm" disabled={busyAction === 'privacy'}>
                Save
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setAdminPrivacyOpen(false)}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </form>
          </div>
        </Card>
      ) : null}

      {feedback ? (
        <div
          role="status"
          className={`rounded-[8px] border px-3.5 py-2.5 text-xs ${
            feedback.tone === 'error'
              ? 'border-[var(--color-error)]/30 bg-[var(--color-error-soft)] text-[var(--color-error-deep)]'
              : 'border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] text-[var(--color-ink)]'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {/* 2. Consolidated Global Filter Bar */}
      <Card className="p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          {courses.length > 0 ? (
            <select
              aria-label="Filter by course"
              value={effectiveCourseId}
              onChange={(e) => {
                setSelectedCourseId(e.target.value);
                setSubjectId('');
                setTopicId('');
              }}
              className="h-9 min-w-[180px] flex-1 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 text-sm text-[var(--color-ink)] sm:max-w-[240px]"
            >
              {courses.map((c) => (
                <option key={c.course.id} value={c.course.id}>
                  {c.course.code} — {c.course.title}
                </option>
              ))}
            </select>
          ) : null}

          <select
            aria-label="Filter by period"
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

          {/* Desktop secondary filters inline */}
          <div className="hidden flex-1 flex-wrap items-center gap-2.5 md:flex">
            {data.institutions.length > 1 ? (
              <select
                aria-label="Filter by institution"
                value={activeInst?.id ?? ''}
                onChange={(e) => {
                  setInstitutionId(e.target.value);
                  setProgrammeId('');
                  setSelectedCourseId('');
                  setSubjectId('');
                  setTopicId('');
                }}
                className="h-9 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 text-sm text-[var(--color-ink)]"
              >
                {data.institutions.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.code} — {inst.name}
                  </option>
                ))}
              </select>
            ) : null}

            {data.programmes.length > 0 ? (
              <select
                aria-label="Filter by programme"
                value={programmeId}
                onChange={(e) => {
                  setProgrammeId(e.target.value);
                  setSelectedCourseId('');
                  setSubjectId('');
                  setTopicId('');
                }}
                className="h-9 min-w-[130px] max-w-[185px] flex-1 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 text-sm text-[var(--color-ink)]"
              >
                <option value="">All Programmes</option>
                {data.programmes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.title}
                  </option>
                ))}
              </select>
            ) : null}

            {courseData && courseData.filterOptions.subjects.length > 0 ? (
              <select
                aria-label="Filter by subject"
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setTopicId('');
                }}
                className="h-9 min-w-[130px] max-w-[195px] flex-1 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 text-sm text-[var(--color-ink)]"
              >
                <option value="">All Subjects</option>
                {courseData.filterOptions.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            ) : null}

            {courseData && filteredTopics.length > 0 ? (
              <select
                aria-label="Filter by topic"
                value={topicId}
                onChange={(e) => setTopicId(e.target.value)}
                className="h-9 min-w-[130px] max-w-[195px] flex-1 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 text-sm text-[var(--color-ink)]"
              >
                <option value="">All Topics</option>
                {filteredTopics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          {/* Mobile collapsible filters toggle */}
          <div className="md:hidden">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setMobileFiltersOpen((v) => !v)}
            >
              <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Filters{activeAdvancedCount > 0 ? ` (${activeAdvancedCount})` : ''}
            </Button>
          </div>

          {programmeId || subjectId || topicId || period !== 'all' ? (
            <Button type="button" size="sm" variant="ghost" onClick={clearFilters}>
              Reset
            </Button>
          ) : null}
        </div>

        {/* Collapsible Mobile Filter Panel */}
        {mobileFiltersOpen ? (
          <div className="mt-3 grid gap-2.5 border-t border-[var(--color-hairline)] pt-3 md:hidden">
            {data.institutions.length > 1 ? (
              <select
                aria-label="Mobile institution filter"
                value={activeInst?.id ?? ''}
                onChange={(e) => {
                  setInstitutionId(e.target.value);
                  setProgrammeId('');
                  setSelectedCourseId('');
                  setSubjectId('');
                  setTopicId('');
                }}
                className="h-9 w-full rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 text-sm text-[var(--color-ink)]"
              >
                {data.institutions.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.code} — {inst.name}
                  </option>
                ))}
              </select>
            ) : null}
            {data.programmes.length > 0 ? (
              <select
                aria-label="Mobile programme filter"
                value={programmeId}
                onChange={(e) => {
                  setProgrammeId(e.target.value);
                  setSelectedCourseId('');
                  setSubjectId('');
                  setTopicId('');
                }}
                className="h-9 w-full rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 text-sm text-[var(--color-ink)]"
              >
                <option value="">All Programmes</option>
                {data.programmes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.title}
                  </option>
                ))}
              </select>
            ) : null}
            {courseData && courseData.filterOptions.subjects.length > 0 ? (
              <select
                aria-label="Mobile subject filter"
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setTopicId('');
                }}
                className="h-9 w-full rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 text-sm text-[var(--color-ink)]"
              >
                <option value="">All Subjects</option>
                {courseData.filterOptions.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            ) : null}
            {courseData && filteredTopics.length > 0 ? (
              <select
                aria-label="Mobile topic filter"
                value={topicId}
                onChange={(e) => setTopicId(e.target.value)}
                className="h-9 w-full rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 text-sm text-[var(--color-ink)]"
              >
                <option value="">All Topics</option>
                {filteredTopics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        ) : null}
      </Card>

      {/* 3. Learning Overview Strip */}
      {courseData ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Card className="p-3.5">
            <div className="flex items-center justify-between text-xs text-[var(--color-mute)]">
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                Enrolled
              </span>
              <InfoTooltip text="Active enrolled learners in the selected course." />
            </div>
            <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[var(--color-ink)]">
              {courseData.privacy.enrolledStudentCount}
            </p>
          </Card>

          <Card className="p-3.5">
            <div className="flex items-center justify-between text-xs text-[var(--color-mute)]">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Assessed
              </span>
              <InfoTooltip text="Distinct students who have completed at least one diagnostic evaluation in this scope." />
            </div>
            <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[var(--color-ink)]">
              {suppressed ? '—' : dist?.assessedStudents ?? 0}
            </p>
          </Card>

          <Card className="p-3.5">
            <div className="flex items-center justify-between text-xs text-[var(--color-mute)]">
              <span className="inline-flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                Evaluations
              </span>
              <InfoTooltip text="Structured diagnostic evidence records collected against published curriculum goals." />
            </div>
            <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[var(--color-ink)]">
              {suppressed ? '—' : courseData.summary.totalEvidenceObservations}
            </p>
          </Card>

          <Card className="p-3.5">
            <div className="flex items-center justify-between text-xs text-[var(--color-mute)]">
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                Active Gaps
              </span>
              <InfoTooltip text="Detected shared misconception clusters paired with actionable interventions." />
            </div>
            <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[var(--color-ink)]">
              {suppressed ? '—' : courseData.misconceptionClusters.length}
            </p>
          </Card>
        </div>
      ) : null}

      {/* 4. Course Performance (Simplified Interactive Overview — Table on Desktop, Cards on Mobile) */}
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-semibold text-[var(--color-ink)]">Course Performance</h2>
            <InfoTooltip text="Click any course row to focus charts, topic heatmaps, and interventions below." />
          </div>
          <span className="font-mono text-[11px] text-[var(--color-mute)]">
            {courses.length} course{courses.length === 1 ? '' : 's'}
          </span>
        </div>

        {courses.length === 0 ? (
          <p className="mt-3 text-xs text-[var(--color-body)]">
            No courses found under the active filters.
          </p>
        ) : (
          <>
            {/* Desktop compact table */}
            <div className="mt-3 hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-hairline)] font-mono text-[10px] uppercase text-[var(--color-mute)]">
                    <th className="py-2 pr-4">Course</th>
                    <th className="py-2 pr-4">Cohort</th>
                    <th className="py-2 pr-4">Understanding Distribution</th>
                    <th className="py-2 text-right">Signals</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-hairline)]">
                  {courses.map((row) => {
                    const selected = row.course.id === effectiveCourseId;
                    return (
                      <tr
                        key={row.course.id}
                        onClick={() => {
                          setSelectedCourseId(row.course.id);
                          setSubjectId('');
                          setTopicId('');
                        }}
                        className={`cursor-pointer transition-colors ${
                          selected
                            ? 'bg-[var(--color-canvas)]'
                            : 'hover:bg-[var(--color-canvas)]/70'
                        }`}
                      >
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-2">
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${
                                selected
                                  ? 'bg-[var(--color-link)]'
                                  : 'bg-[var(--color-hairline-strong)]'
                              }`}
                            />
                            <span className="font-mono text-[var(--color-mute)]">
                              {row.course.code}
                            </span>
                            <span className="font-medium text-[var(--color-ink)]">
                              {row.course.title}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-[var(--color-body)]">
                          {row.privacySuppressed
                            ? `${row.enrolledStudents} enrolled`
                            : `${row.assessedStudents}/${row.enrolledStudents}`}
                        </td>
                        <td className="w-64 py-3 pr-4">
                          {row.privacySuppressed ? (
                            <StatusBadge label="Privacy protected" tone="warn" />
                          ) : (
                            <UnderstandingStackedBar
                              demonstrated={row.demonstratedCount}
                              emerging={row.emergingCount}
                              uncertain={row.uncertainCount}
                              notYetAssessed={row.notYetAssessedCount}
                              heightClass="h-2"
                            />
                          )}
                        </td>
                        <td className="py-3 text-right font-mono tabular-nums text-[var(--color-mute)]">
                          {row.privacySuppressed
                            ? '—'
                            : `${row.misconceptionClusterCount} gaps · ${row.activeInterventionCount} steps`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile stacked course cards */}
            <div className="mt-3 space-y-2.5 md:hidden">
              {courses.map((row) => {
                const selected = row.course.id === effectiveCourseId;
                return (
                  <button
                    key={row.course.id}
                    type="button"
                    onClick={() => {
                      setSelectedCourseId(row.course.id);
                      setSubjectId('');
                      setTopicId('');
                    }}
                    className={`w-full rounded-[10px] border p-3.5 text-left transition-colors ${
                      selected
                        ? 'border-[var(--color-link)] bg-[var(--color-canvas)]'
                        : 'border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-[var(--color-mute)]">
                        {row.course.code}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--color-body)]">
                        {row.privacySuppressed
                          ? `${row.enrolledStudents} enrolled`
                          : `${row.assessedStudents}/${row.enrolledStudents} checked`}
                      </span>
                    </div>
                    <p className="mt-0.5 text-sm font-medium text-[var(--color-ink)]">
                      {row.course.title}
                    </p>
                    <div className="mt-2.5">
                      {row.privacySuppressed ? (
                        <StatusBadge label="Privacy protected" tone="warn" />
                      ) : (
                        <UnderstandingStackedBar
                          demonstrated={row.demonstratedCount}
                          emerging={row.emergingCount}
                          uncertain={row.uncertainCount}
                          notYetAssessed={row.notYetAssessedCount}
                          heightClass="h-2"
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </Card>

      {/* 5 & 6. Course Visualizations, Topic Heatmap, Misconception Cards */}
      {effectiveCourseId && courseQuery.isLoading ? (
        <Card className="p-6">
          <p className="text-xs text-[var(--color-body)]">Loading topic and gap insights...</p>
        </Card>
      ) : null}

      {effectiveCourseId && courseData ? (
        <CourseInsightsSection
          data={courseData}
          busyAction={busyAction}
          hasNarrowFilters={Boolean(subjectId || topicId || period !== 'all')}
          onClearFilters={clearFilters}
          onInterventionStatus={(id, status) => void handleInterventionStatus(id, status)}
        />
      ) : null}
    </div>
  );
}
