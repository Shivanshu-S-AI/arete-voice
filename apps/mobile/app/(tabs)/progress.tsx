import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import {
  type LearnerRecommendation,
  type ObjectiveMasteryStateValue,
} from '@arete/shared';
import { ObjectiveInspectorModal } from '@/src/components/ObjectiveInspectorModal';
import { ShellScreen } from '@/src/components/ShellScreen';
import { StatusPill } from '@/src/components/StatusPill';
import {
  ActionButton,
  HairlineCard,
  LoadingCard,
  MasteryBadge,
  StateNoticeCard,
  UnderstandingBar,
} from '@/src/components/ui';
import {
  fetchStudentProgress,
  startVoiceSession,
  updateLearnerRecommendationStatus,
} from '@/src/lib/api';
import { useAuth } from '@/src/lib/authContext';
import { useResponsiveLayout } from '@/src/lib/responsive';
import { useStudentSurface } from '@/src/lib/studentSurface';
import { useTheme } from '@/src/lib/themeContext';

type ProgressViewTab = 'overview' | 'insights' | 'history';
type HistoryFilter = 'all' | 'changes' | 'sessions';

const STATE_LABEL: Record<ObjectiveMasteryStateValue, string> = {
  not_yet_assessed: 'Not Assessed',
  uncertain: 'Needs Check',
  emerging: 'Developing',
  demonstrated: 'Clear',
};

function formatCompactDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCompactDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export default function ProgressScreen() {
  const { colors } = useTheme();
  const surface = useStudentSurface();
  const { contentWidth, isMobile, isDesktop, isFullDesktop, isLargeDesktop } =
    useResponsiveLayout();
  const isWide = contentWidth >= 820;
  const useWebGridObjectiveRow = !isMobile && Platform.OS === 'web';

  const { actor, preferredLanguage, loading: authLoading } = useAuth();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<ProgressViewTab>('overview');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('all');
  const [showCoverageTooltip, setShowCoverageTooltip] = useState(false);
  const [collapsedTopics, setCollapsedTopics] = useState<Record<string, boolean>>({});
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});
  const [inspectedObjectiveId, setInspectedObjectiveId] = useState<string | null>(null);
  const [busyRecId, setBusyRecId] = useState<string | null>(null);

  const progressQuery = useQuery({
    queryKey: ['student-progress', actor?.userId],
    queryFn: fetchStudentProgress,
    enabled: Boolean(actor),
  });

  const data = progressQuery.data;
  const hierarchy = data?.hierarchy ?? [];
  const filteredHierarchy = useMemo(() => {
    if (selectedCourseId === 'all') return hierarchy;
    return hierarchy.filter((c) => c.course.id === selectedCourseId);
  }, [hierarchy, selectedCourseId]);

  const activeRecs = useMemo(
    () => (data?.recommendations ?? []).filter((r) => r.status === 'active'),
    [data?.recommendations]
  );
  const stateHistory = data?.stateHistory ?? [];
  const reports = data?.reports ?? [];
  const sessions = data?.sessions ?? [];
  const revisionSuggestions = data?.revisionSuggestions ?? [];

  // Evidence-grounded Insights derivations (zero fabricated insights)
  const insightsData = useMemo(() => {
    const misconceptions: Array<{
      id: string;
      label: string;
      rationale?: string;
      quoteExcerpt?: string | null;
      courseCode?: string;
      objectiveId?: string;
    }> = [];

    const strengths: Array<{
      id: string;
      title: string;
      detail: string;
      courseCode?: string;
      objectiveId?: string;
    }> = [];

    const gaps: Array<{
      id: string;
      title: string;
      detail: string;
      state: ObjectiveMasteryStateValue;
      courseCode?: string;
      objectiveId?: string;
    }> = [];

    const seenGapObjIds = new Set<string>();
    const seenStrengthObjIds = new Set<string>();

    // 1. Pull real objective diagnoses from curriculum hierarchy
    for (const cNode of hierarchy) {
      for (const sNode of cNode.subjects) {
        for (const chNode of sNode.chapters) {
          for (const tNode of chNode.topics) {
            for (const oEntry of tNode.objectives) {
              if (oEntry.effectiveState === 'demonstrated') {
                seenStrengthObjIds.add(oEntry.objective.id);
                strengths.push({
                  id: `str-obj-${oEntry.objective.id}`,
                  title: `${oEntry.objective.code ?? 'LO'} · ${tNode.topic.title}`,
                  detail:
                    oEntry.lastStateChangeReason ??
                    oEntry.objective.statement,
                  courseCode: cNode.course.code,
                  objectiveId: oEntry.objective.id,
                });
              } else if (
                oEntry.effectiveState === 'uncertain' ||
                oEntry.effectiveState === 'emerging'
              ) {
                seenGapObjIds.add(oEntry.objective.id);
                gaps.push({
                  id: `gap-obj-${oEntry.objective.id}`,
                  title: `${oEntry.objective.code ?? 'LO'} · ${oEntry.objective.statement}`,
                  detail:
                    oEntry.lastStateChangeReason ??
                    (oEntry.effectiveState === 'uncertain'
                      ? 'Mixed or uncertain evidence recorded.'
                      : 'Developing understanding; additional explanation helps.'),
                  state: oEntry.effectiveState,
                  courseCode: cNode.course.code,
                  objectiveId: oEntry.objective.id,
                });
              }
              if (oEntry.hasConflictingEvidence) {
                misconceptions.push({
                  id: `conflict-${oEntry.objective.id}`,
                  label: `Conflicting understanding signal on ${oEntry.objective.code ?? tNode.topic.title}`,
                  rationale:
                    oEntry.lastStateChangeReason ??
                    'Both accurate explanations and uncertain reasoning appeared across checks.',
                  courseCode: cNode.course.code,
                  objectiveId: oEntry.objective.id,
                });
              }
            }
          }
        }
      }
    }

    // 2. Augment with diagnostic report evidence summaries
    for (const item of reports) {
      const code = item.course?.code ?? undefined;
      for (const m of item.report.suspectedMisconceptions) {
        misconceptions.push({
          id: `rep-misc-${item.report.id}-${m.label}`,
          label: m.label,
          rationale: m.rationale ?? m.summary,
          quoteExcerpt: m.quoteExcerpt,
          courseCode: code,
          objectiveId: m.objectiveId,
        });
      }
      for (const g of item.report.gaps) {
        if (g.objectiveId && seenGapObjIds.has(g.objectiveId)) continue;
        gaps.push({
          id: `rep-gap-${item.report.id}-${g.objectiveId ?? g.statement ?? gaps.length}`,
          title: g.statement ?? g.summary ?? 'Knowledge gap',
          detail: g.reason ?? g.summary ?? 'Review recommended from diagnostic report.',
          state: g.masteryState ?? 'emerging',
          courseCode: code,
          objectiveId: g.objectiveId,
        });
      }
      for (const s of item.report.strengths) {
        if (s.objectiveId && seenStrengthObjIds.has(s.objectiveId)) continue;
        strengths.push({
          id: `rep-str-${item.report.id}-${s.objectiveId ?? s.statement ?? strengths.length}`,
          title: s.statement ?? s.summary ?? 'Conceptual strength',
          detail: s.evidenceSummary ?? s.summary ?? 'Demonstrated clearly during check.',
          courseCode: code,
          objectiveId: s.objectiveId,
        });
      }
    }

    return {
      misconceptions,
      strengths,
      gaps,
      totalCount: misconceptions.length + strengths.length + gaps.length + activeRecs.length,
    };
  }, [hierarchy, reports, activeRecs.length]);

  const topRecommendation = activeRecs[0] ?? null;
  const topRevisionSuggestion = !topRecommendation ? revisionSuggestions[0] ?? null : null;

  const historyTotalCount = stateHistory.length + sessions.length;

  async function handleLaunchPractice(rec: LearnerRecommendation) {
    setBusyRecId(rec.id);
    try {
      const targetTopicId =
        rec.recommendationType === 'prerequisite_review' && rec.prerequisiteTopicId
          ? rec.prerequisiteTopicId
          : rec.topicId;
      const created = await startVoiceSession({
        courseId: rec.courseId,
        topicId: targetTopicId,
        languageMode: preferredLanguage,
        learningMode: rec.recommendationType === 'reassessment' ? 'diagnostic' : 'teaching',
        modality: 'voice',
        selectedObjectiveIds:
          rec.recommendationType !== 'prerequisite_review' && rec.objectiveId
            ? [rec.objectiveId]
            : [],
      });
      await queryClient.invalidateQueries({ queryKey: ['voice-sessions'] });
      router.push(`/voice/${created.session.id}`);
    } finally {
      setBusyRecId(null);
    }
  }

  async function handleDismissRec(recId: string) {
    setBusyRecId(recId);
    try {
      await updateLearnerRecommendationStatus(recId, 'dismissed');
      await queryClient.invalidateQueries({ queryKey: ['student-progress'] });
    } finally {
      setBusyRecId(null);
    }
  }

  function toggleTopic(topicId: string) {
    setCollapsedTopics((prev) => ({ ...prev, [topicId]: !prev[topicId] }));
  }

  function toggleHistoryItem(id: string) {
    setExpandedHistoryIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function getObjectiveVisual(
    state: ObjectiveMasteryStateValue
  ): {
    icon: keyof typeof Ionicons.glyphMap;
    palette: { bg: string; border: string; text: string };
  } {
    switch (state) {
      case 'demonstrated':
        return { icon: 'checkmark-circle', palette: surface.tones.info };
      case 'emerging':
        return { icon: 'trending-up', palette: surface.tones.warning };
      case 'uncertain':
        return { icon: 'alert-circle', palette: surface.tones.danger };
      case 'not_yet_assessed':
      default:
        return { icon: 'ellipse-outline', palette: surface.tones.neutral };
    }
  }

  const metrics = data?.honestMetrics;
  const clearRate = metrics?.demonstratedAmongAssessedPercentage ?? null;
  const hasInsightsLeft =
    insightsData.misconceptions.length > 0 ||
    insightsData.gaps.length > 0 ||
    insightsData.strengths.length > 0;
  const hasInsightsRight = activeRecs.length > 0 || revisionSuggestions.length > 0;
  const useTwoColInsights = isWide && hasInsightsLeft && hasInsightsRight;
  const useTwoColHistory =
    isFullDesktop && historyFilter === 'all' && stateHistory.length > 0;

  return (
    <ShellScreen
      eyebrow=""
      section="PROGRESS"
      title="Progress & Analysis"
      subtitle="See where you stand in the curriculum, inspect evidence, and plan your next steps."
      refreshing={progressQuery.isRefetching}
      onRefresh={() => {
        if (actor) void progressQuery.refetch();
      }}
    >
      {authLoading || (actor && progressQuery.isLoading) ? (
        <LoadingCard label="Loading curriculum understanding and diagnostic evidence..." />
      ) : null}

      {!authLoading && !actor ? (
        <HairlineCard>
          <Text style={[styles.cardHeading, { color: surface.headingInk }]}>
            Sign In to View Progress
          </Text>
          <Text style={[styles.bodyText, { color: surface.mutedInk }]}>
            Longitudinal mastery records and diagnostic evidence are private to your student
            account.
          </Text>
          <ActionButton
            label="Open Student Sign In"
            icon="log-in-outline"
            onPress={() => router.push('/(auth)/sign-in')}
          />
        </HairlineCard>
      ) : null}

      {actor && progressQuery.isError ? (
        <StateNoticeCard
          title="Unable to Load Progress"
          tone="error"
          message={(progressQuery.error as Error).message}
          actionLabel="Retry"
          onAction={() => void progressQuery.refetch()}
        />
      ) : null}

      {actor && data ? (
        <>
          {/* Unified Navigation & Filter Toolbar */}
          <View
            style={[
              styles.toolbarRow,
              isMobile && styles.toolbarRowMobile,
              { borderBottomColor: surface.hairlineSep },
            ]}
          >
            <View style={[styles.toolbarTabs, isMobile && styles.toolbarTabsMobile]}>
              {(
                [
                  {
                    id: 'overview' as const,
                    label: 'Overview',
                    icon: 'compass-outline' as const,
                    accent: surface.tones.info,
                    count: metrics?.totalPublishedObjectives ?? 0,
                  },
                  {
                    id: 'insights' as const,
                    label: 'Insights & Gaps',
                    icon: 'bulb-outline' as const,
                    accent: surface.tones.warning,
                    count: insightsData.totalCount,
                  },
                  {
                    id: 'history' as const,
                    label: 'History',
                    icon: 'time-outline' as const,
                    accent: surface.tones.success,
                    count: historyTotalCount,
                  },
                ]
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => setActiveTab(tab.id)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={tab.label}
                    style={({ pressed }) => [
                      styles.tabPill,
                      isMobile && styles.tabPillMobile,
                      {
                        backgroundColor: active ? tab.accent.bg : surface.cardBg,
                        borderColor: active ? tab.accent.border : surface.subtleBorder,
                      },
                      surface.pointerCursor,
                      pressed && styles.pressedFade,
                    ]}
                  >
                    <Ionicons
                      name={tab.icon}
                      size={15}
                      color={active ? tab.accent.text : surface.mutedInk}
                    />
                    <Text
                      style={[
                        styles.tabLabel,
                        { color: active ? tab.accent.text : surface.headingInk },
                      ]}
                    >
                      {tab.label}
                    </Text>
                    <View
                      style={[
                        styles.tabCountBadge,
                        {
                          backgroundColor: active
                            ? surface.isDark
                              ? 'rgba(255,255,255,0.12)'
                              : 'rgba(0,0,0,0.06)'
                            : surface.nestedBg,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.tabCountText,
                          {
                            color: active ? tab.accent.text : surface.monoMute,
                            fontFamily: surface.monoFont,
                          },
                        ]}
                      >
                        {tab.count}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <View style={[styles.toolbarRight, isMobile && styles.toolbarRightMobile]}>
              {activeTab === 'overview' && hierarchy.length > 1 ? (
                <View style={styles.chipRow}>
                  <Pressable
                    onPress={() => setSelectedCourseId('all')}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor:
                          selectedCourseId === 'all' ? colors.primary : surface.cardBg,
                        borderColor:
                          selectedCourseId === 'all'
                            ? colors.primary
                            : surface.subtleBorder,
                      },
                      surface.pointerCursor,
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        {
                          color:
                            selectedCourseId === 'all'
                              ? colors.onPrimary
                              : surface.headingInk,
                        },
                      ]}
                    >
                      All
                    </Text>
                  </Pressable>
                  {hierarchy.map((cNode) => {
                    const active = selectedCourseId === cNode.course.id;
                    return (
                      <Pressable
                        key={cNode.course.id}
                        onPress={() => setSelectedCourseId(cNode.course.id)}
                        style={[
                          styles.filterChip,
                          {
                            backgroundColor: active ? colors.primary : surface.cardBg,
                            borderColor: active ? colors.primary : surface.subtleBorder,
                          },
                          surface.pointerCursor,
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            { color: active ? colors.onPrimary : surface.headingInk },
                          ]}
                        >
                          {cNode.course.code}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              {activeTab === 'history' ? (
                <View style={styles.chipRow}>
                  {(
                    [
                      { id: 'all' as const, label: 'All Activity' },
                      { id: 'changes' as const, label: `State Changes (${stateHistory.length})` },
                      { id: 'sessions' as const, label: `Sessions & Reports (${sessions.length})` },
                    ]
                  ).map((f) => {
                    const active = historyFilter === f.id;
                    return (
                      <Pressable
                        key={f.id}
                        onPress={() => setHistoryFilter(f.id)}
                        style={[
                          styles.filterChip,
                          {
                            backgroundColor: active ? colors.primary : surface.cardBg,
                            borderColor: active ? colors.primary : surface.subtleBorder,
                          },
                          surface.pointerCursor,
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            { color: active ? colors.onPrimary : surface.headingInk },
                          ]}
                        >
                          {f.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              {!isMobile &&
              ((activeTab === 'overview' && hierarchy.length > 1) ||
                activeTab === 'history') ? (
                <View
                  style={[
                    styles.toolbarDivider,
                    { backgroundColor: surface.hairlineSep },
                  ]}
                />
              ) : null}

              <StatusPill
                label="Verified Only"
                icon="shield-checkmark-outline"
                tone="success"
              />
            </View>
          </View>

          {/* ==================== TAB 1: OVERVIEW + CURRICULUM MAP ==================== */}
          {activeTab === 'overview' ? (
            <View style={styles.overviewVerticalStack}>
              {/* A. Learning Position Summary — Full-width Horizontal Band */}
              <View
                style={[
                  styles.positionBand,
                  {
                    backgroundColor: surface.cardBg,
                    borderColor: surface.subtleBorder,
                  },
                ]}
              >
                <View style={styles.positionHeaderRow}>
                  <View style={styles.titleWithBadge}>
                    <View
                      style={[
                        styles.sectionIconBox,
                        {
                          backgroundColor: surface.tones.info.bg,
                          borderColor: surface.tones.info.border,
                        },
                      ]}
                    >
                      <Ionicons
                        name="analytics-outline"
                        size={16}
                        color={surface.tones.info.text}
                      />
                    </View>
                    <Text style={[styles.cardHeading, { color: surface.headingInk }]}>
                      Learning Position
                    </Text>
                    <Pressable
                      onPress={() => setShowCoverageTooltip((v) => !v)}
                      accessibilityRole="button"
                      accessibilityLabel="How coverage and mastery are calculated"
                      accessibilityState={{ expanded: showCoverageTooltip }}
                      style={[
                        styles.infoBtn,
                        {
                          backgroundColor: surface.nestedBg,
                          borderColor: surface.subtleBorder,
                        },
                        surface.pointerCursor,
                      ]}
                    >
                      <Ionicons
                        name="information-circle-outline"
                        size={15}
                        color={surface.monoMute}
                      />
                    </Pressable>
                  </View>

                  <View style={styles.positionRightMeta}>
                    {metrics ? (
                      <Text
                        style={[
                          styles.coverageRatio,
                          { color: surface.mutedInk, fontFamily: surface.monoFont },
                        ]}
                      >
                        <Text style={[styles.coverageHighlight, { color: surface.headingInk }]}>
                          {metrics.assessedObjectives}/{metrics.totalPublishedObjectives}
                        </Text>{' '}
                        checked ·{' '}
                        <Text style={[styles.coverageHighlight, { color: surface.headingInk }]}>
                          {metrics.coveragePercentage}%
                        </Text>
                      </Text>
                    ) : null}

                    {metrics ? (
                      <View
                        style={[
                          styles.clearRatePill,
                          {
                            backgroundColor:
                              clearRate !== null && clearRate >= 70
                                ? surface.tones.success.bg
                                : clearRate !== null
                                ? surface.tones.warning.bg
                                : surface.tones.neutral.bg,
                            borderColor:
                              clearRate !== null && clearRate >= 70
                                ? surface.tones.success.border
                                : clearRate !== null
                                ? surface.tones.warning.border
                                : surface.tones.neutral.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.clearRateText,
                            {
                              color:
                                clearRate !== null && clearRate >= 70
                                  ? surface.tones.success.text
                                  : clearRate !== null
                                  ? surface.tones.warning.text
                                  : surface.mutedInk,
                              fontFamily: surface.monoFont,
                            },
                          ]}
                        >
                          {clearRate !== null ? (
                            <>
                              <Text style={styles.clearRateNum}>{clearRate}%</Text> verified clear
                            </>
                          ) : (
                            'Unassessed so far'
                          )}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                {showCoverageTooltip && metrics ? (
                  <View
                    style={[
                      styles.tooltipBox,
                      {
                        backgroundColor: surface.nestedBg,
                        borderColor: surface.subtleBorder,
                      },
                    ]}
                  >
                    <Text style={[styles.tooltipText, { color: surface.mutedInk }]}>
                      {metrics.explanation}
                    </Text>
                  </View>
                ) : null}

                {/* Single Honest Coverage & Mastery Bar */}
                <UnderstandingBar
                  demonstrated={data.masteryCounts.demonstrated}
                  emerging={data.masteryCounts.emerging}
                  uncertain={data.masteryCounts.uncertain}
                  notYetAssessed={data.masteryCounts.notYetAssessed}
                />

                {/* Grouped Status Counts — Simple horizontal statistics without boxed cards */}
                <View
                  style={[
                    styles.groupedStatsRow,
                    isMobile && styles.groupedStatsRowMobile,
                  ]}
                >
                  {[
                    {
                      label: 'Clear',
                      count: data.masteryCounts.demonstrated,
                      icon: 'checkmark-circle' as const,
                      tone: surface.tones.info,
                    },
                    {
                      label: 'Developing',
                      count: data.masteryCounts.emerging,
                      icon: 'trending-up' as const,
                      tone: surface.tones.warning,
                    },
                    {
                      label: 'Needs Check',
                      count: data.masteryCounts.uncertain,
                      icon: 'alert-circle' as const,
                      tone: surface.tones.danger,
                    },
                    {
                      label: 'Not Assessed',
                      count: data.masteryCounts.notYetAssessed,
                      icon: 'ellipse-outline' as const,
                      tone: surface.tones.neutral,
                    },
                  ].map((stat, idx) => (
                    <React.Fragment key={stat.label}>
                      {!isMobile && idx > 0 ? (
                        <View
                          style={[
                            styles.statDivider,
                            { backgroundColor: surface.hairlineSep },
                          ]}
                        />
                      ) : null}
                      <View style={styles.groupedStatItem}>
                        <Ionicons name={stat.icon} size={15} color={stat.tone.text} />
                        <Text
                          style={[
                            styles.statChipCount,
                            { color: surface.headingInk, fontFamily: surface.monoFont },
                          ]}
                        >
                          {stat.count}
                        </Text>
                        <Text style={[styles.statChipLabel, { color: surface.mutedInk }]}>
                          {stat.label}
                        </Text>
                      </View>
                    </React.Fragment>
                  ))}
                </View>

                {/* Next Action Strip (Hairline-separated footer inside summary band) */}
                {topRecommendation ? (
                  <View
                    style={[
                      styles.nextActionStrip,
                      { borderTopColor: surface.hairlineSep },
                    ]}
                  >
                    <View style={styles.nextActionLeft}>
                      <View
                        style={[
                          styles.sectionIconBox,
                          {
                            backgroundColor: surface.tones.warning.bg,
                            borderColor: surface.tones.warning.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name="flash"
                          size={14}
                          color={surface.tones.warning.text}
                        />
                      </View>
                      <View style={styles.flex1}>
                        <Text style={[styles.nextActionTitle, { color: surface.headingInk }]}>
                          Next: {topRecommendation.title}
                        </Text>
                        <Text
                          numberOfLines={2}
                          style={[styles.nextActionSub, { color: surface.mutedInk }]}
                        >
                          {topRecommendation.rationale}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.nextActionBtns}>
                      <ActionButton
                        label={
                          topRecommendation.recommendationType === 'reassessment'
                            ? 'Reassess'
                            : 'Practice'
                        }
                        icon="mic-outline"
                        loading={busyRecId === topRecommendation.id}
                        onPress={() => void handleLaunchPractice(topRecommendation)}
                      />
                      {insightsData.totalCount > 1 ? (
                        <Pressable
                          onPress={() => setActiveTab('insights')}
                          style={[styles.inlineLinkBtn, surface.pointerCursor]}
                        >
                          <Text style={[styles.linkText, { color: surface.tones.info.text }]}>
                            Insights
                          </Text>
                          <Ionicons
                            name="arrow-forward"
                            size={13}
                            color={surface.tones.info.text}
                          />
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                ) : topRevisionSuggestion ? (
                  <Pressable
                    onPress={() =>
                      router.push(
                        `/courses/${topRevisionSuggestion.course.id}/topics/${topRevisionSuggestion.topic.id}`
                      )
                    }
                    style={({ pressed }) => [
                      styles.nextActionStrip,
                      { borderTopColor: surface.hairlineSep },
                      surface.pointerCursor,
                      pressed && styles.pressedFade,
                    ]}
                  >
                    <View style={styles.nextActionLeft}>
                      <View
                        style={[
                          styles.sectionIconBox,
                          {
                            backgroundColor: surface.tones.info.bg,
                            borderColor: surface.tones.info.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name="compass-outline"
                          size={15}
                          color={surface.tones.info.text}
                        />
                      </View>
                      <View style={styles.flex1}>
                        <Text style={[styles.nextActionTitle, { color: surface.headingInk }]}>
                          Suggested next: {topRevisionSuggestion.topic.title}
                        </Text>
                        <Text style={[styles.nextActionSub, { color: surface.mutedInk }]}>
                          {topRevisionSuggestion.course.code} · {topRevisionSuggestion.reason}
                        </Text>
                      </View>
                    </View>
                    <Ionicons
                      name="arrow-forward"
                      size={16}
                      color={surface.tones.info.text}
                    />
                  </Pressable>
                ) : null}
              </View>

              {/* B. Curriculum Map — Primary Content Section (Open, full-width report hierarchy) */}
              {hierarchy.length > 0 ? (
                <View style={styles.curriculumSection}>
                  <View style={styles.curriculumSectionHeader}>
                    <View style={styles.titleWithBadge}>
                      <View
                        style={[
                          styles.sectionIconBox,
                          {
                            backgroundColor: surface.tones.success.bg,
                            borderColor: surface.tones.success.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name="git-network-outline"
                          size={15}
                          color={surface.tones.success.text}
                        />
                      </View>
                      <Text style={[styles.curriculumHeading, { color: surface.headingInk }]}>
                        Curriculum Map
                      </Text>
                    </View>
                  </View>

                  <View style={styles.courseList}>
                    {filteredHierarchy.map((courseNode) => (
                      <View key={courseNode.course.id} style={styles.courseSection}>
                        <View
                          style={[
                            styles.courseHeader,
                            { borderBottomColor: surface.hairlineSep },
                          ]}
                        >
                          <View style={isMobile ? styles.flex1 : styles.courseHeaderMain}>
                            <Text style={[styles.courseTitleLine, { color: surface.headingInk }]}>
                              <Text
                                style={[
                                  styles.courseCodeMono,
                                  {
                                    color: surface.tones.info.text,
                                    fontFamily: surface.monoFont,
                                  },
                                ]}
                              >
                                {courseNode.course.code}
                              </Text>
                              {' · '}
                              {courseNode.course.title}
                            </Text>
                            {courseNode.institutionName ? (
                              <Text style={[styles.subMutedText, { color: surface.monoMute }]}>
                                {isMobile ? courseNode.institutionName : `· ${courseNode.institutionName}`}
                              </Text>
                            ) : null}
                          </View>

                          <StatusPill
                            label={`${courseNode.metrics.assessedObjectives}/${courseNode.metrics.totalPublishedObjectives} assessed`}
                            tone="neutral"
                          />
                        </View>

                        {/* Subject -> Chapter -> Topic -> Objective Hierarchy */}
                        {courseNode.subjects.map((subjNode) => (
                          <View key={subjNode.subject.id} style={styles.subjectSection}>
                            {subjNode.chapters.every((c) => !c.chapter) &&
                            (courseNode.subjects.length > 1 ||
                              subjNode.subject.title !== courseNode.course.title) ? (
                              <Text style={[styles.subjectHeading, { color: surface.mutedInk }]}>
                                {subjNode.subject.title}
                              </Text>
                            ) : null}

                            {subjNode.chapters.map((chNode, cIdx) => {
                              const chapterHeadingText = chNode.chapter
                                ? subjNode.subject.title !== courseNode.course.title
                                  ? `${subjNode.subject.title} · ${chNode.chapter.title}`
                                  : chNode.chapter.title
                                : null;
                              return (
                              <View
                                key={`${subjNode.subject.id}-${chNode.chapter?.id ?? cIdx}`}
                                style={styles.chapterSection}
                              >
                                {chapterHeadingText ? (
                                  <Text
                                    style={[
                                      styles.chapterLabel,
                                      { color: surface.monoMute, fontFamily: surface.monoFont },
                                    ]}
                                  >
                                    {chapterHeadingText}
                                  </Text>
                                ) : null}

                                {chNode.topics.map((tNode) => {
                                  const isCollapsed = Boolean(collapsedTopics[tNode.topic.id]);
                                  return (
                                    <View key={tNode.topic.id} style={styles.topicGroup}>
                                      <View
                                        style={[
                                          styles.topicHeader,
                                          { borderBottomColor: surface.hairlineSep },
                                        ]}
                                      >
                                        <Pressable
                                          onPress={() => toggleTopic(tNode.topic.id)}
                                          accessibilityRole="button"
                                          accessibilityState={{ expanded: !isCollapsed }}
                                          style={[styles.topicToggleLeft, surface.pointerCursor]}
                                        >
                                          <Ionicons
                                            name={isCollapsed ? 'chevron-forward' : 'chevron-down'}
                                            size={15}
                                            color={surface.monoMute}
                                          />
                                          <Text
                                            style={[
                                              styles.topicTitle,
                                              { color: surface.headingInk },
                                            ]}
                                          >
                                            {tNode.topic.title}
                                          </Text>
                                        </Pressable>

                                        <View style={styles.topicRightCluster}>
                                          {/* Compact visual dot indicators for topic mastery */}
                                          <View style={styles.dotSummary}>
                                            {tNode.counts.demonstrated > 0 ? (
                                              <View style={styles.dotCount}>
                                                <View
                                                  style={[
                                                    styles.miniDot,
                                                    { backgroundColor: surface.tones.info.text },
                                                  ]}
                                                />
                                                <Text
                                                  style={[
                                                    styles.dotText,
                                                    {
                                                      color: surface.tones.info.text,
                                                      fontFamily: surface.monoFont,
                                                    },
                                                  ]}
                                                >
                                                  {tNode.counts.demonstrated}
                                                </Text>
                                              </View>
                                            ) : null}
                                            {tNode.counts.emerging > 0 ? (
                                              <View style={styles.dotCount}>
                                                <View
                                                  style={[
                                                    styles.miniDot,
                                                    { backgroundColor: surface.tones.warning.text },
                                                  ]}
                                                />
                                                <Text
                                                  style={[
                                                    styles.dotText,
                                                    {
                                                      color: surface.tones.warning.text,
                                                      fontFamily: surface.monoFont,
                                                    },
                                                  ]}
                                                >
                                                  {tNode.counts.emerging}
                                                </Text>
                                              </View>
                                            ) : null}
                                            {tNode.counts.uncertain > 0 ? (
                                              <View style={styles.dotCount}>
                                                <View
                                                  style={[
                                                    styles.miniDot,
                                                    { backgroundColor: surface.tones.danger.text },
                                                  ]}
                                                />
                                                <Text
                                                  style={[
                                                    styles.dotText,
                                                    {
                                                      color: surface.tones.danger.text,
                                                      fontFamily: surface.monoFont,
                                                    },
                                                  ]}
                                                >
                                                  {tNode.counts.uncertain}
                                                </Text>
                                              </View>
                                            ) : null}
                                          </View>

                                          <Pressable
                                            onPress={() =>
                                              router.push(
                                                `/courses/${courseNode.course.id}/topics/${tNode.topic.id}`
                                              )
                                            }
                                            style={[styles.inlineLinkBtn, surface.pointerCursor]}
                                          >
                                            <Text
                                              style={[
                                                styles.linkText,
                                                { color: surface.tones.info.text },
                                              ]}
                                            >
                                              Guide
                                            </Text>
                                            <Ionicons
                                              name="arrow-forward"
                                              size={12}
                                              color={surface.tones.info.text}
                                            />
                                          </Pressable>
                                        </View>
                                      </View>

                                      {/* Clean hairline-divided Objective rows (CSS Grid on web tablet/desktop) */}
                                      {!isCollapsed ? (
                                        <View style={styles.objectiveRowsWrap}>
                                          {tNode.objectives.map((oEntry, oIdx) => {
                                            const vis = getObjectiveVisual(oEntry.effectiveState);
                                            const isLastObj = oIdx === tNode.objectives.length - 1;

                                            const metadataNodes = (
                                              <View style={styles.objMetaIcons}>
                                                {oEntry.attemptCount > 0 ? (
                                                  <View style={styles.metaIconItem}>
                                                    <Ionicons
                                                      name="repeat-outline"
                                                      size={12}
                                                      color={surface.monoMute}
                                                    />
                                                    <Text
                                                      style={[
                                                        styles.metaIconText,
                                                        {
                                                          color: surface.monoMute,
                                                          fontFamily: surface.monoFont,
                                                        },
                                                      ]}
                                                    >
                                                      {oEntry.attemptCount}
                                                    </Text>
                                                  </View>
                                                ) : null}
                                                {oEntry.reassessmentCount > 0 ? (
                                                  <View style={styles.metaIconItem}>
                                                    <Ionicons
                                                      name="refresh-outline"
                                                      size={12}
                                                      color={surface.tones.info.text}
                                                    />
                                                    <Text
                                                      style={[
                                                        styles.metaIconText,
                                                        {
                                                          color: surface.tones.info.text,
                                                          fontFamily: surface.monoFont,
                                                        },
                                                      ]}
                                                    >
                                                      {oEntry.reassessmentCount}
                                                    </Text>
                                                  </View>
                                                ) : null}
                                                {oEntry.hasConflictingEvidence ? (
                                                  <View style={styles.metaIconItem}>
                                                    <Ionicons
                                                      name="warning-outline"
                                                      size={12}
                                                      color={surface.tones.warning.text}
                                                    />
                                                    <Text
                                                      style={[
                                                        styles.metaIconText,
                                                        { color: surface.tones.warning.text },
                                                      ]}
                                                    >
                                                      Conflict
                                                    </Text>
                                                  </View>
                                                ) : null}
                                                {oEntry.lastAssessedAt ? (
                                                  <Text
                                                    style={[
                                                      styles.metaIconText,
                                                      { color: surface.monoMute },
                                                    ]}
                                                  >
                                                    {formatCompactDate(oEntry.lastAssessedAt)}
                                                  </Text>
                                                ) : null}
                                              </View>
                                            );

                                            const hasMetadata =
                                              oEntry.attemptCount > 0 ||
                                              oEntry.reassessmentCount > 0 ||
                                              oEntry.hasConflictingEvidence ||
                                              Boolean(oEntry.lastAssessedAt);

                                            return (
                                              <Pressable
                                                key={oEntry.objective.id}
                                                onPress={() =>
                                                  setInspectedObjectiveId(oEntry.objective.id)
                                                }
                                                accessibilityRole="button"
                                                accessibilityLabel={`${
                                                  oEntry.objective.code ?? 'Objective'
                                                }: ${oEntry.objective.statement}, ${
                                                  STATE_LABEL[oEntry.effectiveState]
                                                }`}
                                                style={({
                                                  pressed,
                                                  hovered,
                                                }: {
                                                  pressed: boolean;
                                                  hovered?: boolean;
                                                }) => [
                                                  useWebGridObjectiveRow
                                                    ? ({
                                                        display: 'grid',
                                                        gridTemplateColumns: isDesktop
                                                          ? '28px 68px minmax(0, 1fr) 172px'
                                                          : '28px 60px minmax(0, 1fr) 156px',
                                                        columnGap: 14,
                                                        alignItems: 'start',
                                                        paddingHorizontal: 8,
                                                        paddingVertical: 14,
                                                      } as unknown as ViewStyle)
                                                    : styles.objectiveRow,
                                                  !isLastObj && {
                                                    borderBottomWidth: 1,
                                                    borderBottomColor: surface.hairlineSep,
                                                  },
                                                  hovered && {
                                                    backgroundColor: surface.isDark
                                                      ? 'rgba(255,255,255,0.025)'
                                                      : 'rgba(0,0,0,0.02)',
                                                  },
                                                  surface.pointerCursor,
                                                  pressed && { opacity: 0.78 },
                                                ]}
                                              >
                                                <View
                                                  style={[
                                                    styles.objIconBox,
                                                    {
                                                      backgroundColor: vis.palette.bg,
                                                      borderColor: vis.palette.border,
                                                    },
                                                  ]}
                                                >
                                                  <Ionicons
                                                    name={vis.icon}
                                                    size={14}
                                                    color={vis.palette.text}
                                                  />
                                                </View>

                                                {useWebGridObjectiveRow ? (
                                                  <>
                                                    <Text
                                                      style={[
                                                        styles.objCode,
                                                        styles.objCodeGridCell,
                                                        {
                                                          color: surface.mutedInk,
                                                          fontFamily: surface.monoFont,
                                                        },
                                                      ]}
                                                    >
                                                      {oEntry.objective.code ?? 'LO'}
                                                    </Text>

                                                    <View style={styles.objGridDescCol}>
                                                      <Text
                                                        style={[
                                                          styles.objStatementGrid,
                                                          { color: surface.headingInk },
                                                        ]}
                                                      >
                                                        {oEntry.objective.statement}
                                                      </Text>
                                                      {hasMetadata ? metadataNodes : null}
                                                    </View>

                                                    <View style={styles.objRightGrid}>
                                                      <MasteryBadge state={oEntry.effectiveState} />
                                                      <Ionicons
                                                        name="chevron-forward"
                                                        size={15}
                                                        color={surface.monoMute}
                                                      />
                                                    </View>
                                                  </>
                                                ) : (
                                                  <View style={styles.objMain}>
                                                    <View style={styles.objMobileTopRow}>
                                                      <Text
                                                        style={[
                                                          styles.objCode,
                                                          {
                                                            color: surface.mutedInk,
                                                            fontFamily: surface.monoFont,
                                                          },
                                                        ]}
                                                      >
                                                        {oEntry.objective.code ?? 'LO'}
                                                      </Text>
                                                      <View style={styles.objRight}>
                                                        <MasteryBadge state={oEntry.effectiveState} />
                                                        <Ionicons
                                                          name="chevron-forward"
                                                          size={15}
                                                          color={surface.monoMute}
                                                        />
                                                      </View>
                                                    </View>
                                                    <Text
                                                      style={[
                                                        styles.objStatement,
                                                        { color: surface.headingInk },
                                                      ]}
                                                    >
                                                      {oEntry.objective.statement}
                                                    </Text>
                                                    {hasMetadata ? metadataNodes : null}
                                                  </View>
                                                )}
                                              </Pressable>
                                            );
                                          })}
                                        </View>
                                      ) : null}
                                    </View>
                                  );
                                })}
                              </View>
                              );
                            })}
                          </View>
                        ))}
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* ==================== TAB 2: INSIGHTS & ANALYSIS ==================== */}
          {activeTab === 'insights' ? (
            <View style={styles.sectionStack}>
              {insightsData.totalCount === 0 && revisionSuggestions.length === 0 ? (
                <View style={isWide ? styles.constrainedColumn : styles.fullWidthCol}>
                <HairlineCard>
                  <View style={styles.titleWithBadge}>
                    <View
                      style={[
                        styles.sectionIconBox,
                        {
                          backgroundColor: surface.tones.neutral.bg,
                          borderColor: surface.tones.neutral.border,
                        },
                      ]}
                    >
                      <Ionicons name="bulb-outline" size={16} color={surface.mutedInk} />
                    </View>
                    <Text style={[styles.cardHeading, { color: surface.headingInk }]}>
                      No Evidence-Based Insights Yet
                    </Text>
                  </View>
                  <Text style={[styles.bodyText, { color: surface.mutedInk }]}>
                    Complete a diagnostic voice or text conversation to generate conceptual
                    strengths, gaps, and misconception analysis grounded in your answers.
                  </Text>
                </HairlineCard>
                </View>
              ) : (
                <View
                  style={
                    useTwoColInsights
                      ? styles.insightsGrid
                      : isWide
                      ? styles.constrainedColumn
                      : styles.sectionStack
                  }
                >
                  {hasInsightsLeft ? (
                  <View style={useTwoColInsights ? styles.insightsLeft : styles.fullWidthCol}>
                    {/* Identified Misconceptions & Conflicting Evidence */}
                    {insightsData.misconceptions.length > 0 ? (
                      <HairlineCard>
                        <View style={styles.rowBetween}>
                          <View style={styles.titleWithBadge}>
                            <View
                              style={[
                                styles.sectionIconBox,
                                {
                                  backgroundColor: surface.tones.danger.bg,
                                  borderColor: surface.tones.danger.border,
                                },
                              ]}
                            >
                              <Ionicons
                                name="alert-circle-outline"
                                size={15}
                                color={surface.tones.danger.text}
                              />
                            </View>
                            <Text style={[styles.sectionTitle, { color: surface.headingInk }]}>
                              Misconceptions &amp; Conflicting Signals
                            </Text>
                          </View>
                          <StatusPill
                            label={`${insightsData.misconceptions.length}`}
                            tone="error"
                          />
                        </View>

                        <View style={styles.list}>
                          {insightsData.misconceptions.map((item) => (
                            <Pressable
                              key={item.id}
                              onPress={() =>
                                item.objectiveId
                                  ? setInspectedObjectiveId(item.objectiveId)
                                  : undefined
                              }
                              disabled={!item.objectiveId}
                              style={[
                                styles.insightItem,
                                {
                                  backgroundColor: surface.nestedBg,
                                  borderColor: surface.subtleBorder,
                                },
                                item.objectiveId && surface.pointerCursor,
                              ]}
                            >
                              <View style={styles.rowBetween}>
                                <Text style={[styles.insightTitle, { color: surface.headingInk }]}>
                                  {item.courseCode ? `${item.courseCode} · ` : ''}
                                  {item.label}
                                </Text>
                                {item.objectiveId ? (
                                  <Ionicons
                                    name="chevron-forward"
                                    size={14}
                                    color={surface.monoMute}
                                  />
                                ) : null}
                              </View>
                              {item.quoteExcerpt ? (
                                <Text style={[styles.quoteExcerpt, { color: surface.mutedInk }]}>
                                  “{item.quoteExcerpt}”
                                </Text>
                              ) : null}
                              {item.rationale ? (
                                <Text style={[styles.subMutedText, { color: surface.mutedInk }]}>
                                  {item.rationale}
                                </Text>
                              ) : null}
                            </Pressable>
                          ))}
                        </View>
                      </HairlineCard>
                    ) : null}

                    {/* Knowledge Gaps & Developing Reasoning */}
                    {insightsData.gaps.length > 0 ? (
                      <HairlineCard>
                        <View style={styles.rowBetween}>
                          <View style={styles.titleWithBadge}>
                            <View
                              style={[
                                styles.sectionIconBox,
                                {
                                  backgroundColor: surface.tones.warning.bg,
                                  borderColor: surface.tones.warning.border,
                                },
                              ]}
                            >
                              <Ionicons
                                name="trending-up"
                                size={15}
                                color={surface.tones.warning.text}
                              />
                            </View>
                            <Text style={[styles.sectionTitle, { color: surface.headingInk }]}>
                              Knowledge Gaps &amp; Developing Topics
                            </Text>
                          </View>
                          <StatusPill label={`${insightsData.gaps.length}`} tone="warn" />
                        </View>

                        <View style={styles.list}>
                          {insightsData.gaps.map((g) => (
                            <Pressable
                              key={g.id}
                              onPress={() =>
                                g.objectiveId ? setInspectedObjectiveId(g.objectiveId) : undefined
                              }
                              disabled={!g.objectiveId}
                              style={[
                                styles.insightItem,
                                {
                                  backgroundColor: surface.nestedBg,
                                  borderColor: surface.subtleBorder,
                                },
                                g.objectiveId && surface.pointerCursor,
                              ]}
                            >
                              <View style={styles.rowBetween}>
                                <Text
                                  style={[
                                    styles.insightTitle,
                                    { color: surface.headingInk, flex: 1 },
                                  ]}
                                >
                                  {g.courseCode ? `${g.courseCode} · ` : ''}
                                  {g.title}
                                </Text>
                                <MasteryBadge state={g.state} />
                              </View>
                              <Text style={[styles.subMutedText, { color: surface.mutedInk }]}>
                                {g.detail}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                      </HairlineCard>
                    ) : null}

                    {/* Conceptual Strengths */}
                    {insightsData.strengths.length > 0 ? (
                      <HairlineCard>
                        <View style={styles.rowBetween}>
                          <View style={styles.titleWithBadge}>
                            <View
                              style={[
                                styles.sectionIconBox,
                                {
                                  backgroundColor: surface.tones.success.bg,
                                  borderColor: surface.tones.success.border,
                                },
                              ]}
                            >
                              <Ionicons
                                name="checkmark-circle-outline"
                                size={15}
                                color={surface.tones.success.text}
                              />
                            </View>
                            <Text style={[styles.sectionTitle, { color: surface.headingInk }]}>
                              Verified Strengths
                            </Text>
                          </View>
                          <StatusPill label={`${insightsData.strengths.length}`} tone="success" />
                        </View>

                        <View style={styles.list}>
                          {insightsData.strengths.map((s) => (
                            <Pressable
                              key={s.id}
                              onPress={() =>
                                s.objectiveId ? setInspectedObjectiveId(s.objectiveId) : undefined
                              }
                              disabled={!s.objectiveId}
                              style={[
                                styles.insightItem,
                                {
                                  backgroundColor: surface.nestedBg,
                                  borderColor: surface.subtleBorder,
                                },
                                s.objectiveId && surface.pointerCursor,
                              ]}
                            >
                              <Text style={[styles.insightTitle, { color: surface.headingInk }]}>
                                {s.courseCode ? `${s.courseCode} · ` : ''}
                                {s.title}
                              </Text>
                              <Text style={[styles.subMutedText, { color: surface.mutedInk }]}>
                                {s.detail}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                      </HairlineCard>
                    ) : null}
                  </View>
                  ) : null}

                  {/* Right Column: Actionable Recommendations & Prerequisites */}
                  {hasInsightsRight ? (
                    <View style={useTwoColInsights ? styles.insightsRight : styles.fullWidthCol}>
                      <HairlineCard>
                        <View style={styles.rowBetween}>
                          <View style={styles.titleWithBadge}>
                            <View
                              style={[
                                styles.sectionIconBox,
                                {
                                  backgroundColor: surface.tones.info.bg,
                                  borderColor: surface.tones.info.border,
                                },
                              ]}
                            >
                              <Ionicons
                                name="flash-outline"
                                size={15}
                                color={surface.tones.info.text}
                              />
                            </View>
                            <Text style={[styles.sectionTitle, { color: surface.headingInk }]}>
                              Recommended Actions
                            </Text>
                          </View>
                          <StatusPill
                            label={`${activeRecs.length || revisionSuggestions.length} active`}
                            tone="ok"
                          />
                        </View>

                        <View style={styles.list}>
                          {activeRecs.map((rec) => (
                            <View
                              key={rec.id}
                              style={[
                                styles.insightItem,
                                {
                                  backgroundColor: surface.nestedBg,
                                  borderColor: surface.subtleBorder,
                                },
                              ]}
                            >
                              <View style={styles.rowBetween}>
                                <Text
                                  style={[
                                    styles.metaIconText,
                                    { color: surface.monoMute, fontFamily: surface.monoFont },
                                  ]}
                                >
                                  {rec.courseCode ?? 'COURSE'} ·{' '}
                                  {rec.recommendationType.replace('_', ' ')}
                                </Text>
                                <StatusPill
                                  label={rec.priority}
                                  tone={rec.priority === 'high' ? 'warn' : 'neutral'}
                                />
                              </View>
                              <Text style={[styles.insightTitle, { color: surface.headingInk }]}>
                                {rec.title}
                              </Text>
                              <Text style={[styles.subMutedText, { color: surface.mutedInk }]}>
                                {rec.rationale}
                              </Text>

                              {rec.sourcePages.length > 0 && rec.sourceDocumentId ? (
                                <Pressable
                                  onPress={() =>
                                    router.push(
                                      `/materials/${rec.sourceDocumentId}?page=${rec.sourcePages[0]}`
                                    )
                                  }
                                  style={[styles.inlineLinkBtn, surface.pointerCursor]}
                                >
                                  <Ionicons
                                    name="book-outline"
                                    size={13}
                                    color={surface.tones.info.text}
                                  />
                                  <Text
                                    style={[styles.linkText, { color: surface.tones.info.text }]}
                                  >
                                    Source p.{rec.sourcePages.join(', ')}
                                  </Text>
                                </Pressable>
                              ) : null}

                              <View style={styles.inlineBtns}>
                                <ActionButton
                                  label={
                                    rec.recommendationType === 'reassessment'
                                      ? 'Reassess'
                                      : rec.recommendationType === 'prerequisite_review'
                                      ? 'Review Prerequisite'
                                      : 'Practice'
                                  }
                                  icon="mic-outline"
                                  loading={busyRecId === rec.id}
                                  onPress={() => void handleLaunchPractice(rec)}
                                />
                                <ActionButton
                                  label="Dismiss"
                                  variant="secondary"
                                  disabled={busyRecId === rec.id}
                                  onPress={() => void handleDismissRec(rec.id)}
                                />
                              </View>
                            </View>
                          ))}

                          {activeRecs.length === 0 &&
                            revisionSuggestions.map((item) => (
                              <Pressable
                                key={item.topic.id}
                                onPress={() =>
                                  router.push(
                                    `/courses/${item.course.id}/topics/${item.topic.id}`
                                  )
                                }
                                style={[
                                  styles.insightItem,
                                  {
                                    backgroundColor: surface.nestedBg,
                                    borderColor: surface.subtleBorder,
                                  },
                                  surface.pointerCursor,
                                ]}
                              >
                                <Text style={[styles.insightTitle, { color: surface.headingInk }]}>
                                  {item.course.code} · {item.topic.title}
                                </Text>
                                <Text style={[styles.subMutedText, { color: surface.mutedInk }]}>
                                  {item.reason}
                                </Text>
                              </Pressable>
                            ))}
                        </View>
                      </HairlineCard>
                    </View>
                  ) : null}
                </View>
              )}
            </View>
          ) : null}

          {/* ==================== TAB 3: LEARNING HISTORY ==================== */}
          {activeTab === 'history' ? (
            <View style={styles.sectionStack}>
              {/* History Desktop 2-Column Split on All Activity, Constrained Single Column when Filtered */}
              <View
                style={
                  useTwoColHistory
                    ? styles.historyDesktopGrid
                    : isWide
                    ? styles.constrainedWideColumn
                    : styles.sectionStack
                }
              >
              {/* State Transition Timeline */}
              {(historyFilter === 'all' || historyFilter === 'changes') &&
              stateHistory.length > 0 ? (
                <View style={useTwoColHistory ? styles.historyMainCol : styles.fullWidthCol}>
                <HairlineCard>
                  <View style={styles.rowBetween}>
                    <View style={styles.titleWithBadge}>
                      <View
                        style={[
                          styles.sectionIconBox,
                          {
                            backgroundColor: surface.tones.warning.bg,
                            borderColor: surface.tones.warning.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name="git-compare-outline"
                          size={15}
                          color={surface.tones.warning.text}
                        />
                      </View>
                      <Text style={[styles.sectionTitle, { color: surface.headingInk }]}>
                        Understanding State Changes
                      </Text>
                    </View>
                    <StatusPill label={`${stateHistory.length} recorded`} tone="neutral" />
                  </View>

                  <View style={styles.timelineWrap}>
                    {stateHistory.map((item, idx) => {
                      const expanded = Boolean(expandedHistoryIds[item.history.id]);
                      const improved = item.history.newState === 'demonstrated';
                      const isLast = idx === stateHistory.length - 1;
                      return (
                        <View
                          key={item.history.id}
                          style={[
                            styles.timelineRow,
                            !isLast && {
                              borderBottomWidth: 1,
                              borderBottomColor: surface.hairlineSep,
                            },
                          ]}
                        >
                          <Pressable
                            onPress={() => toggleHistoryItem(item.history.id)}
                            accessibilityRole="button"
                            accessibilityState={{ expanded }}
                            style={[styles.timelineTrigger, surface.pointerCursor]}
                          >
                            <View style={styles.timelineMain}>
                              <View style={styles.timelineTopLine}>
                                <Text
                                  style={[
                                    styles.metaIconText,
                                    { color: surface.tones.info.text, fontFamily: surface.monoFont },
                                  ]}
                                >
                                  {item.courseCode} · {item.objectiveCode ?? 'LO'}
                                </Text>
                                <Text
                                  style={[
                                    styles.transitionText,
                                    {
                                      color: improved
                                        ? surface.tones.success.text
                                        : surface.headingInk,
                                    },
                                  ]}
                                >
                                  {STATE_LABEL[item.history.previousState]} →{' '}
                                  {STATE_LABEL[item.history.newState]}
                                </Text>
                                {item.history.isReassessment ? (
                                  <StatusPill label="Reassessment" tone="ok" />
                                ) : item.history.conflictingSignal ? (
                                  <StatusPill label="Conflict" tone="warn" />
                                ) : null}
                              </View>
                              <Text style={[styles.subMutedText, { color: surface.mutedInk }]}>
                                {item.topicTitle} · {formatCompactDateTime(item.history.createdAt)}
                              </Text>
                            </View>

                            <Ionicons
                              name={expanded ? 'chevron-up' : 'chevron-down'}
                              size={15}
                              color={surface.monoMute}
                            />
                          </Pressable>

                          {expanded ? (
                            <View
                              style={[
                                styles.timelineDetails,
                                {
                                  backgroundColor: surface.nestedBg,
                                  borderColor: surface.subtleBorder,
                                },
                              ]}
                            >
                              <Text style={[styles.subMutedText, { color: surface.headingInk }]}>
                                {item.history.reason}
                              </Text>
                              <Pressable
                                onPress={() => setInspectedObjectiveId(item.history.objectiveId)}
                                style={[styles.inlineLinkBtn, surface.pointerCursor]}
                              >
                                <Text
                                  style={[styles.linkText, { color: surface.tones.info.text }]}
                                >
                                  Inspect Objective Evidence
                                </Text>
                                <Ionicons
                                  name="arrow-forward"
                                  size={13}
                                  color={surface.tones.info.text}
                                />
                              </Pressable>
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                </HairlineCard>
                </View>
              ) : null}

              {/* Sessions & Diagnostic Reports */}
              {historyFilter === 'all' || historyFilter === 'sessions' ? (
                <View
                  style={
                    useTwoColHistory
                      ? [
                          styles.historySideCol,
                          { width: isLargeDesktop ? 420 : 372 },
                        ]
                      : styles.fullWidthCol
                  }
                >
                <HairlineCard>
                  <View style={styles.rowBetween}>
                    <View style={styles.titleWithBadge}>
                      <View
                        style={[
                          styles.sectionIconBox,
                          {
                            backgroundColor: surface.tones.success.bg,
                            borderColor: surface.tones.success.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name="mic-outline"
                          size={15}
                          color={surface.tones.success.text}
                        />
                      </View>
                      <Text style={[styles.sectionTitle, { color: surface.headingInk }]}>
                        Sessions &amp; Diagnostic Reports
                      </Text>
                    </View>
                    <StatusPill label={`${sessions.length} sessions`} tone="neutral" />
                  </View>

                  {sessions.length === 0 && reports.length === 0 ? (
                    <Text style={[styles.bodyText, { color: surface.mutedInk }]}>
                      No learning sessions recorded yet. Start a conversation on the Voice tab to
                      log sessions and diagnostic reports.
                    </Text>
                  ) : (
                    <View style={styles.list}>
                      {reports.map((item) => (
                        <Pressable
                          key={item.report.id}
                          onPress={() => router.push(`/voice/${item.report.sessionId}`)}
                          style={[
                            styles.insightItem,
                            {
                              backgroundColor: surface.nestedBg,
                              borderColor: surface.subtleBorder,
                            },
                            surface.pointerCursor,
                          ]}
                        >
                          <View style={styles.rowBetween}>
                            <Text style={[styles.insightTitle, { color: surface.headingInk }]}>
                              {item.topic?.title ?? 'Learning Topic'}
                            </Text>
                            <StatusPill
                              label={
                                item.report.insufficientEvidenceFlag
                                  ? 'Insufficient Evidence'
                                  : 'Diagnostic Report'
                              }
                              tone={item.report.insufficientEvidenceFlag ? 'warn' : 'ok'}
                            />
                          </View>
                          <Text
                            numberOfLines={2}
                            style={[styles.subMutedText, { color: surface.mutedInk }]}
                          >
                            {item.report.overallSummary}
                          </Text>
                          <Text
                            style={[
                              styles.metaIconText,
                              { color: surface.monoMute, fontFamily: surface.monoFont },
                            ]}
                          >
                            {item.course?.code ?? ''} · {formatCompactDate(item.report.createdAt)} ·
                            Open report →
                          </Text>
                        </Pressable>
                      ))}

                      {sessions
                        .filter((s) => !reports.some((r) => r.report.sessionId === s.session.id))
                        .map((item) => (
                          <Pressable
                            key={item.session.id}
                            onPress={() => router.push(`/voice/${item.session.id}`)}
                            style={[
                              styles.insightItem,
                              {
                                backgroundColor: surface.nestedBg,
                                borderColor: surface.subtleBorder,
                              },
                              surface.pointerCursor,
                            ]}
                          >
                            <View style={styles.rowBetween}>
                              <Text style={[styles.insightTitle, { color: surface.headingInk }]}>
                                {item.topic?.title ?? 'Voice Session'}
                              </Text>
                              <StatusPill
                                label={item.session.status}
                                tone={item.session.status === 'active' ? 'success' : 'neutral'}
                              />
                            </View>
                            <View style={styles.objMetaIcons}>
                              <Text
                                style={[
                                  styles.metaIconText,
                                  { color: surface.monoMute, fontFamily: surface.monoFont },
                                ]}
                              >
                                {item.course?.code ?? ''}
                              </Text>
                              <Ionicons name="mic-outline" size={12} color={surface.monoMute} />
                              <Text style={[styles.metaIconText, { color: surface.monoMute }]}>
                                {item.session.modality} ({item.session.languageMode}) ·{' '}
                                {item.session.turnCount} turns
                              </Text>
                              <Text style={[styles.linkText, { color: surface.tones.info.text }]}>
                                Open →
                              </Text>
                            </View>
                          </Pressable>
                        ))}
                    </View>
                  )}
                </HairlineCard>
                </View>
              ) : null}
              </View>
            </View>
          ) : null}
        </>
      ) : null}

      {/* Progressive Objective-Level Exploration Modal */}
      <ObjectiveInspectorModal
        objectiveId={inspectedObjectiveId}
        onClose={() => setInspectedObjectiveId(null)}
      />
    </ShellScreen>
  );
}

const styles = StyleSheet.create({
  sectionStack: {
    gap: 18,
  },
  overviewVerticalStack: {
    gap: 28,
  },
  historyDesktopGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 24,
  },
  historyMainCol: {
    flex: 1,
    minWidth: 0,
  },
  historySideCol: {
    flexShrink: 0,
  },
  constrainedColumn: {
    width: '100%',
    maxWidth: 840,
    gap: 18,
  },
  constrainedWideColumn: {
    width: '100%',
    maxWidth: 960,
    gap: 18,
  },
  toolbarRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  toolbarRowMobile: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 10,
  },
  toolbarTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    flexShrink: 1,
    minWidth: 0,
    maxWidth: '100%',
  },
  toolbarTabsMobile: {
    width: '100%',
    gap: 6,
  },
  toolbarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
    maxWidth: '100%',
  },
  toolbarRightMobile: {
    width: '100%',
    justifyContent: 'space-between',
  },
  toolbarDivider: {
    width: 1,
    height: 18,
  },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  tabPillMobile: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    gap: 6,
  },
  tabLabel: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  tabCountBadge: {
    borderRadius: 9999,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  tabCountText: {
    fontSize: 11,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  positionBand: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 18,
    gap: 14,
  },
  positionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
  },
  positionRightMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    flexWrap: 'wrap',
  },
  titleWithBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  sectionIconBox: {
    width: 28,
    height: 28,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardHeading: {
    fontSize: 17,
    fontWeight: '600',
    lineHeight: 24,
    letterSpacing: -0.25,
  },
  curriculumHeading: {
    fontSize: 17.5,
    fontWeight: '600',
    lineHeight: 24,
    letterSpacing: -0.25,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 22,
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  coverageRatio: {
    fontSize: 12.5,
    fontWeight: '400',
    fontVariant: ['tabular-nums'],
  },
  coverageHighlight: {
    fontWeight: '700',
  },
  infoBtn: {
    width: 24,
    height: 24,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tooltipBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  tooltipText: {
    fontSize: 12.5,
    fontWeight: '400',
    lineHeight: 20,
  },
  groupedStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 18,
    paddingTop: 2,
  },
  groupedStatsRowMobile: {
    gap: 14,
    rowGap: 10,
  },
  groupedStatItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  statDivider: {
    width: 1,
    height: 14,
  },
  statChipCount: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  statChipLabel: {
    fontSize: 13,
    fontWeight: '400',
  },
  clearRatePill: {
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  clearRateText: {
    fontSize: 12,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  clearRateNum: {
    fontWeight: '700',
  },
  nextActionStrip: {
    borderTopWidth: 1,
    paddingTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
  },
  nextActionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 220,
  },
  flex1: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  nextActionTitle: {
    fontSize: 13.5,
    fontWeight: '500',
    lineHeight: 20,
  },
  nextActionSub: {
    fontSize: 12.5,
    fontWeight: '400',
    lineHeight: 19,
  },
  nextActionBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  filterChip: {
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  filterChipText: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  curriculumSection: {
    gap: 18,
  },
  curriculumSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  courseList: {
    gap: 28,
  },
  courseSection: {
    gap: 16,
  },
  courseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderBottomWidth: 1,
    paddingBottom: 12,
    flexWrap: 'wrap',
  },
  courseHeaderMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
    flexWrap: 'wrap',
  },
  courseTitleLine: {
    fontSize: 15.5,
    fontWeight: '500',
    lineHeight: 22,
  },
  courseCodeMono: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  subMutedText: {
    fontSize: 12.5,
    fontWeight: '400',
    lineHeight: 20,
  },
  subjectSection: {
    gap: 12,
  },
  subjectHeading: {
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 19,
  },
  chapterSection: {
    gap: 10,
  },
  chapterLabel: {
    fontSize: 11.5,
    fontWeight: '400',
    lineHeight: 17,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  topicGroup: {
    gap: 0,
    marginBottom: 8,
  },
  topicHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  topicHeaderDesktop: {
    paddingHorizontal: 8,
  },
  topicToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  topicTitle: {
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 21,
    flexShrink: 1,
  },
  topicRightCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  dotSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dotCount: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  miniDot: {
    width: 7,
    height: 7,
    borderRadius: 9999,
  },
  dotText: {
    fontSize: 11.5,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  objectiveRowsWrap: {
    paddingLeft: 0,
  },
  objectiveRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 6,
    paddingVertical: 14,
  },
  objIconBox: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginTop: 1,
  },
  objMain: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  objTopLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  objMobileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  objCode: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 21,
  },
  objCodeGridCell: {
    paddingTop: 1,
  },
  objGridDescCol: {
    minWidth: 0,
    gap: 6,
  },
  objStatement: {
    fontSize: 13.5,
    lineHeight: 21,
    fontWeight: '400',
  },
  objStatementGrid: {
    fontSize: 14,
    lineHeight: 21.5,
    fontWeight: '400',
    maxWidth: 740,
  },
  objMetaIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
  },
  metaIconItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaIconText: {
    fontSize: 11.5,
    fontWeight: '400',
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  objRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
    marginTop: 2,
  },
  objRightGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    paddingTop: 1,
  },
  insightsGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 20,
  },
  insightsLeft: {
    flex: 7,
    minWidth: 0,
    gap: 18,
  },
  insightsRight: {
    flex: 5,
    minWidth: 280,
    gap: 18,
  },
  fullWidthCol: {
    width: '100%',
    gap: 18,
  },
  list: {
    gap: 10,
  },
  insightItem: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 14,
    gap: 8,
  },
  insightTitle: {
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 20,
  },
  quoteExcerpt: {
    fontSize: 13,
    fontWeight: '400',
    fontStyle: 'italic',
    lineHeight: 20,
  },
  inlineBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
    flexWrap: 'wrap',
  },
  inlineLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  linkText: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  timelineWrap: {
    gap: 0,
  },
  timelineRow: {
    paddingVertical: 6,
  },
  timelineTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 8,
  },
  timelineMain: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  timelineTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  transitionText: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  timelineDetails: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 8,
    marginBottom: 8,
  },
  bodyText: {
    fontSize: 14,
    fontWeight: '400',
    lineHeight: 22,
  },
  pressedFade: {
    opacity: 0.78,
  },
});
