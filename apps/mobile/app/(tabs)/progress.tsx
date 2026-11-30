import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, router } from 'expo-router';
import { DESIGN_TOKENS,
  type LearnerRecommendation,
  type ObjectiveMasteryStateValue, type ThemeColors } from '@arete/shared';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';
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

const MASTERY_ROWS: Array<{
  key: 'demonstrated' | 'emerging' | 'uncertain' | 'notYetAssessed';
  state: ObjectiveMasteryStateValue;
  label: string;
  description: string;
}> = [
  {
    key: 'demonstrated',
    state: 'demonstrated',
    label: 'Clear',
    description: 'Clear answers across checks.',
  },
  {
    key: 'emerging',
    state: 'emerging',
    label: 'Growing',
    description: 'Partial grasp. Practice helps.',
  },
  {
    key: 'uncertain',
    state: 'uncertain',
    label: 'Needs Check',
    description: 'Mixed answers. Check again.',
  },
  {
    key: 'notYetAssessed',
    state: 'not_yet_assessed',
    label: 'Not Checked',
    description: 'Not checked yet (outside score %).',
  },
];

const STATE_LABEL: Record<ObjectiveMasteryStateValue, string> = {
  not_yet_assessed: 'Not Assessed',
  uncertain: 'Uncertain',
  emerging: 'Emerging',
  demonstrated: 'Demonstrated',
};

export default function ProgressScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { actor, preferredLanguage } = useAuth();
  const queryClient = useQueryClient();
  const [selectedCourseId, setSelectedCourseId] = useState<string>('all');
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

  const activeRecs = (data?.recommendations ?? []).filter((r) => r.status === 'active');
  const stateHistory = data?.stateHistory ?? [];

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

  return (
    <ShellScreen
      eyebrow="YOUR PROGRESS"
      title="Progress & History"
      subtitle="See your skill level and next study steps."
      refreshing={progressQuery.isRefetching}
      onRefresh={() => {
        if (actor) void progressQuery.refetch();
      }}
    >
      {!actor ? (
        <HairlineCard>
          <Text style={styles.cardTitle}>Sign In to View Progress</Text>
          <Text style={styles.bodyText}>
            Longitudinal mastery records and diagnostic history are strictly private to your
            student account.
          </Text>
          <Link href="/(auth)/sign-in" asChild>
            <Pressable style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Open Student Sign In</Text>
            </Pressable>
          </Link>
        </HairlineCard>
      ) : null}

      {actor && progressQuery.isLoading ? (
        <LoadingCard label="Loading longitudinal objective history and mastery states..." />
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
          {/* Honest Coverage & Understanding Summary */}
          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Skill Overview</Text>
              <StatusPill label="Verified Only" icon="shield-checkmark-outline" tone="neutral" />
            </View>
            <UnderstandingBar
              demonstrated={data.masteryCounts.demonstrated}
              emerging={data.masteryCounts.emerging}
              uncertain={data.masteryCounts.uncertain}
              notYetAssessed={data.masteryCounts.notYetAssessed}
            />
            {data.honestMetrics ? (
              <View style={styles.metricsBanner}>
                <View style={styles.metricsRow}>
                  <View style={styles.metricCell}>
                    <Text style={styles.metricLabel}>CHECKED</Text>
                    <Text style={styles.metricValue}>
                      {data.honestMetrics.assessedObjectives} / {data.honestMetrics.totalPublishedObjectives}
                    </Text>
                  </View>
                  <View style={styles.metricCell}>
                    <Text style={styles.metricLabel}>CLEAR RATE</Text>
                    <Text style={styles.metricValue}>
                      {data.honestMetrics.demonstratedAmongAssessedPercentage !== null
                        ? `${data.honestMetrics.demonstratedAmongAssessedPercentage}%`
                        : '—'}
                    </Text>
                  </View>
                  <View style={styles.metricCell}>
                    <Text style={styles.metricLabel}>NOT CHECKED</Text>
                    <Text style={styles.metricValue}>{data.honestMetrics.unassessedObjectives}</Text>
                  </View>
                </View>
              </View>
            ) : null}

            <View style={styles.list}>
              {MASTERY_ROWS.map((row) => (
                <View key={row.key} style={styles.stateBox}>
                  <View style={styles.rowBetween}>
                    <MasteryBadge state={row.state} />
                    <Text style={styles.countText}>{data.masteryCounts[row.key]}</Text>
                  </View>
                  <Text style={styles.stateDesc}>{row.description}</Text>
                </View>
              ))}
            </View>
          </HairlineCard>

          {/* Evidence & Prerequisite-Grounded Recommendations */}
          {activeRecs.length > 0 || data.revisionSuggestions.length > 0 ? (
            <HairlineCard>
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>Personalised Next Steps</Text>
                <StatusPill label={`${activeRecs.length || data.revisionSuggestions.length} active`} tone="warn" />
              </View>
              <View style={styles.list}>
                {activeRecs.map((rec) => (
                  <View key={rec.id} style={styles.stateBox}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.mono}>
                        {rec.courseCode ?? 'COURSE'} · {rec.recommendationType.replace('_', ' ').toUpperCase()}
                      </Text>
                      <StatusPill
                        label={rec.priority.toUpperCase()}
                        tone={rec.priority === 'high' ? 'warn' : 'neutral'}
                      />
                    </View>
                    <Text style={styles.itemTitle}>{rec.title}</Text>
                    <Text style={styles.stateDesc}>{rec.rationale}</Text>
                    {rec.sourcePages.length > 0 && rec.sourceDocumentId ? (
                      <Pressable
                        onPress={() =>
                          router.push(`/materials/${rec.sourceDocumentId}?page=${rec.sourcePages[0]}`)
                        }
                      >
                        <Text style={styles.linkText}>
                          Open Source Pages ({rec.sourcePages.join(', ')}) →
                        </Text>
                      </Pressable>
                    ) : null}
                    <View style={styles.inlineBtns}>
                      <ActionButton
                        label={
                          rec.recommendationType === 'reassessment'
                            ? 'Reassess in Voice Tutor'
                            : rec.recommendationType === 'prerequisite_review'
                            ? 'Review Prerequisite'
                            : 'Practice Topic'
                        }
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
                  data.revisionSuggestions.map((item) => (
                    <Pressable
                      key={item.topic.id}
                      onPress={() =>
                        router.push(`/courses/${item.course.id}/topics/${item.topic.id}`)
                      }
                      style={styles.stateBox}
                    >
                      <Text style={styles.itemTitle}>
                        {item.course.code} · {item.topic.title}
                      </Text>
                      <Text style={styles.stateDesc}>{item.reason}</Text>
                    </Pressable>
                  ))}
              </View>
            </HairlineCard>
          ) : null}

          {/* Curriculum Understanding Map (Institution -> Course -> Subject -> Topic -> Objective) */}
          {hierarchy.length > 0 ? (
            <HairlineCard>
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>Curriculum Understanding Map</Text>
                <StatusPill label="Tap Objective to Inspect" tone="neutral" />
              </View>
              {hierarchy.length > 1 ? (
                <View style={styles.inlineBtns}>
                  <Pressable
                    onPress={() => setSelectedCourseId('all')}
                    style={[styles.chip, selectedCourseId === 'all' && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, selectedCourseId === 'all' && styles.chipTextActive]}>
                      All Courses
                    </Text>
                  </Pressable>
                  {hierarchy.map((cNode) => (
                    <Pressable
                      key={cNode.course.id}
                      onPress={() => setSelectedCourseId(cNode.course.id)}
                      style={[
                        styles.chip,
                        selectedCourseId === cNode.course.id && styles.chipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          selectedCourseId === cNode.course.id && styles.chipTextActive,
                        ]}
                      >
                        {cNode.course.code}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}

              <View style={styles.list}>
                {filteredHierarchy.map((courseNode) => (
                  <View key={courseNode.course.id} style={styles.courseBlock}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.itemTitle}>
                        {courseNode.course.code} · {courseNode.course.title}
                      </Text>
                      <StatusPill
                        label={`${courseNode.metrics.assessedObjectives}/${courseNode.metrics.totalPublishedObjectives} assessed`}
                        tone="neutral"
                      />
                    </View>
                    {courseNode.institutionName ? (
                      <Text style={styles.mono}>{courseNode.institutionName}</Text>
                    ) : null}

                    {courseNode.subjects.map((subjNode) => (
                      <View key={subjNode.subject.id} style={styles.subjectBlock}>
                        <Text style={styles.subjectTitle}>{subjNode.subject.title}</Text>
                        {subjNode.chapters.map((chNode, cIdx) => (
                          <View key={chNode.chapter?.id ?? `ch-${cIdx}`} style={styles.list}>
                            {chNode.chapter ? (
                              <Text style={styles.mono}>{chNode.chapter.title}</Text>
                            ) : null}
                            {chNode.topics.map((tNode) => (
                              <View key={tNode.topic.id} style={styles.topicBlock}>
                                <Pressable
                                  onPress={() =>
                                    router.push(
                                      `/courses/${courseNode.course.id}/topics/${tNode.topic.id}`
                                    )
                                  }
                                  style={styles.rowBetween}
                                >
                                  <Text style={styles.topicTitle}>{tNode.topic.title}</Text>
                                  <Text style={styles.linkText}>Topic Guide →</Text>
                                </Pressable>
                                {tNode.objectives.map((oEntry) => (
                                  <Pressable
                                    key={oEntry.objective.id}
                                    onPress={() =>
                                      router.push({
                                        pathname: '/objectives/[objectiveId]',
                                        params: { objectiveId: oEntry.objective.id },
                                      })
                                    }
                                    style={styles.objBox}
                                  >
                                    <View style={styles.rowBetween}>
                                      <Text style={styles.mono}>
                                        {oEntry.objective.code ?? 'LO'}
                                      </Text>
                                      <View style={styles.inlineBtns}>
                                        {oEntry.hasConflictingEvidence ? (
                                          <StatusPill label="Conflict" tone="warn" />
                                        ) : null}
                                        <MasteryBadge state={oEntry.effectiveState} />
                                      </View>
                                    </View>
                                    <Text style={styles.bodyText}>
                                      {oEntry.objective.statement}
                                    </Text>
                                    <Text style={styles.mono}>
                                      Attempts: {oEntry.attemptCount} · Reassessments:{' '}
                                      {oEntry.reassessmentCount} · Tap for evidence &amp; history →
                                    </Text>
                                  </Pressable>
                                ))}
                              </View>
                            ))}
                          </View>
                        ))}
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            </HairlineCard>
          ) : null}

          {/* Longitudinal Understanding Transitions */}
          {stateHistory.length > 0 ? (
            <HairlineCard>
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>Understanding State Changes</Text>
                <StatusPill label={`${stateHistory.length} recorded`} tone="neutral" />
              </View>
              <View style={styles.list}>
                {stateHistory.slice(0, 8).map((item) => (
                  <Pressable
                    key={item.history.id}
                    onPress={() =>
                      router.push({
                        pathname: '/objectives/[objectiveId]',
                        params: { objectiveId: item.history.objectiveId },
                      })
                    }
                    style={styles.stateBox}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={styles.mono}>
                        {item.courseCode} · {item.objectiveCode ?? 'LO'} ·{' '}
                        {STATE_LABEL[item.history.previousState]} →{' '}
                        {STATE_LABEL[item.history.newState]}
                      </Text>
                      {item.history.isReassessment ? (
                        <StatusPill label="Reassessment" tone="ok" />
                      ) : item.history.conflictingSignal ? (
                        <StatusPill label="Conflict" tone="warn" />
                      ) : null}
                    </View>
                    <Text style={styles.stateDesc}>{item.history.reason}</Text>
                    <Text style={styles.mono}>
                      {item.topicTitle} · {new Date(item.history.createdAt).toLocaleString()}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </HairlineCard>
          ) : null}

          {/* Session History & Diagnostic Reports */}
          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Session History &amp; Reports</Text>
              <StatusPill label={`${data.sessions.length} sessions`} tone="neutral" />
            </View>
            {data.sessions.length === 0 && data.reports.length === 0 ? (
              <Text style={styles.bodyText}>
                No learning sessions or diagnostic reports yet. Completed voice tutoring sessions
                appear here chronologically.
              </Text>
            ) : (
              <View style={styles.list}>
                {data.reports.map((item) => (
                  <Pressable
                    key={item.report.id}
                    onPress={() => router.push(`/voice/${item.report.sessionId}`)}
                    style={styles.stateBox}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={styles.itemTitle}>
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
                    <Text style={styles.bodyText}>{item.report.overallSummary}</Text>
                    <Text style={styles.mono}>
                      {item.course?.code ?? ''} ·{' '}
                      {new Date(item.report.createdAt).toLocaleDateString()} · Tap to view report →
                    </Text>
                  </Pressable>
                ))}
                {data.sessions
                  .filter(
                    (s) => !data.reports.some((r) => r.report.sessionId === s.session.id)
                  )
                  .map((item) => (
                    <Pressable
                      key={item.session.id}
                      onPress={() => router.push(`/voice/${item.session.id}`)}
                      style={styles.stateBox}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={styles.itemTitle}>
                          {item.topic?.title ?? 'Voice Session'}
                        </Text>
                        <StatusPill label={item.session.status} tone="neutral" />
                      </View>
                      <Text style={styles.mono}>
                        {item.course?.code ?? ''} · {item.session.modality} ({item.session.languageMode}) ·{' '}
                        {item.session.turnCount} turns · Open →
                      </Text>
                    </Pressable>
                  ))}
              </View>
            )}
          </HairlineCard>
        </>
      ) : null}
    </ShellScreen>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: DESIGN_TOKENS.spacing.xs,
    flexWrap: 'wrap',
  },
  inlineBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: DESIGN_TOKENS.spacing.xs,
    flexWrap: 'wrap',
    marginTop: 4,
  },
  cardTitle: {
    fontSize: DESIGN_TOKENS.typography.headingMd.fontSize,
    fontWeight: DESIGN_TOKENS.typography.headingMd.fontWeight,
    letterSpacing: DESIGN_TOKENS.typography.headingMd.letterSpacing,
    color: colors.ink,
  },
  bodyText: {
    fontSize: DESIGN_TOKENS.typography.bodyMd.fontSize,
    color: colors.body,
    lineHeight: DESIGN_TOKENS.typography.bodyMd.lineHeight,
  },
  mono: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: colors.mute,
  },
  list: {
    gap: DESIGN_TOKENS.spacing.xs,
  },
  metricsBanner: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.sm,
    gap: 8,
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: DESIGN_TOKENS.spacing.xs,
    flexWrap: 'wrap',
  },
  metricCell: {
    gap: 2,
  },
  metricLabel: {
    fontFamily: 'SpaceMono',
    fontSize: 10,
    color: colors.mute,
  },
  metricValue: {
    fontFamily: 'SpaceMono',
    fontSize: 15,
    fontWeight: '600',
    color: colors.ink,
  },
  stateBox: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.sm,
    gap: 4,
  },
  courseBlock: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.md,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.sm,
    gap: 8,
  },
  subjectBlock: {
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    paddingTop: 8,
    gap: 6,
  },
  subjectTitle: {
    fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
    fontWeight: '600',
    color: colors.ink,
  },
  topicBlock: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvasElevated,
    padding: DESIGN_TOKENS.spacing.xs,
    gap: 6,
  },
  topicTitle: {
    fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
    fontWeight: '600',
    color: colors.ink,
    flexShrink: 1,
  },
  objBox: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.xs,
    gap: 3,
  },
  countText: {
    fontFamily: 'SpaceMono',
    fontSize: 16,
    fontWeight: '600',
    color: colors.ink,
  },
  itemTitle: {
    fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
    fontWeight: '600',
    color: colors.ink,
  },
  stateDesc: {
    fontSize: 12,
    color: colors.body,
    lineHeight: 17,
  },
  linkText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.linkDeep,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.pillCategory,
    paddingHorizontal: DESIGN_TOKENS.spacing.sm,
    paddingVertical: 6,
    backgroundColor: colors.canvasElevated,
    maxWidth: '100%',
    flexShrink: 1,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.ink,
  },
  chipTextActive: {
    color: colors.onPrimary,
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    paddingVertical: 11,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: colors.onPrimary,
    fontSize: DESIGN_TOKENS.typography.buttonMd.fontSize,
    fontWeight: DESIGN_TOKENS.typography.buttonMd.fontWeight,
  },
});
