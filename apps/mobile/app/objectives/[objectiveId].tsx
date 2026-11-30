import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { DESIGN_TOKENS, type ObjectiveMasteryStateValue, type ThemeColors } from '@arete/shared';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';
import { ShellScreen } from '@/src/components/ShellScreen';
import { StatusPill } from '@/src/components/StatusPill';
import {
  ActionButton,
  HairlineCard,
  LoadingCard,
  MasteryBadge,
  StateNoticeCard,
} from '@/src/components/ui';
import { fetchStudentObjectiveInsight, startVoiceSession } from '@/src/lib/api';
import { useAuth } from '@/src/lib/authContext';
import { useStudyPrefsStore } from '@/src/lib/stores/studyPrefsStore';

const STATE_LABEL: Record<ObjectiveMasteryStateValue, string> = {
  not_yet_assessed: 'Not Assessed',
  uncertain: 'Uncertain',
  emerging: 'Emerging',
  demonstrated: 'Demonstrated',
};

export default function StudentObjectiveInsightScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { objectiveId } = useLocalSearchParams<{ objectiveId: string }>();
  const { preferredLanguage } = useAuth();
  const queryClient = useQueryClient();
  const [launching, setLaunching] = useState(false);
  const setActiveLearningContext = useStudyPrefsStore((s) => s.setActiveLearningContext);

  const insightQuery = useQuery({
    queryKey: ['student-objective-insight', objectiveId],
    queryFn: () => fetchStudentObjectiveInsight(String(objectiveId)),
    enabled: Boolean(objectiveId),
  });

  const data = insightQuery.data;

  useEffect(() => {
    if (!data?.course.id || !data?.topic.id) return;
    setActiveLearningContext({
      source: 'opened_topic',
      courseId: data.course.id,
      courseCode: data.course.code,
      courseTitle: data.course.title,
      topicId: data.topic.id,
      topicTitle: data.topic.title,
      updatedAt: Date.now(),
    });
  }, [
    data?.course.id,
    data?.course.code,
    data?.course.title,
    data?.topic.id,
    data?.topic.title,
    setActiveLearningContext,
  ]);

  async function handlePracticeObjective() {
    if (!data) return;
    setLaunching(true);
    try {
      const created = await startVoiceSession({
        courseId: data.course.id,
        topicId: data.topic.id,
        languageMode: preferredLanguage,
        learningMode: data.effectiveState === 'demonstrated' ? 'diagnostic' : 'teaching',
        modality: 'voice',
        selectedObjectiveIds: [data.objective.id],
      });
      await queryClient.invalidateQueries({ queryKey: ['voice-sessions'] });
      router.push(`/voice/${created.session.id}`);
    } finally {
      setLaunching(false);
    }
  }

  return (
    <ShellScreen
      eyebrow={
        data
          ? `${data.course.code}${data.subject ? ` · ${data.subject.title}` : ''}`
          : 'OBJECTIVE INSIGHT'
      }
      title={data ? `${data.objective.code ?? 'LO'} Understanding Profile` : 'Objective Profile'}
      subtitle={data?.objective.statement}
      refreshing={insightQuery.isRefetching}
      onRefresh={() => void insightQuery.refetch()}
    >
      {insightQuery.isLoading ? (
        <LoadingCard label="Loading assessment evidence and transition timeline..." />
      ) : null}

      {insightQuery.isError ? (
        <StateNoticeCard
          title="Unable to Load Objective"
          tone="error"
          message={(insightQuery.error as Error).message}
          actionLabel="Back to Progress"
          onAction={() => router.back()}
        />
      ) : null}

      {data ? (
        <>
          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Why Arete Assigned This State</Text>
              <MasteryBadge state={data.effectiveState} />
            </View>
            <View style={styles.metricsRow}>
              <View style={styles.metricCell}>
                <Text style={styles.metricLabel}>MEANINGFUL ATTEMPTS</Text>
                <Text style={styles.metricValue}>
                  {data.masteryState?.attemptCount ?? data.evidence.length}
                </Text>
              </View>
              <View style={styles.metricCell}>
                <Text style={styles.metricLabel}>REASSESSMENTS</Text>
                <Text style={styles.metricValue}>
                  {data.masteryState?.reassessmentCount ?? 0}
                </Text>
              </View>
              <View style={styles.metricCell}>
                <Text style={styles.metricLabel}>CONFIDENCE</Text>
                <Text style={styles.metricValue}>
                  {data.masteryState
                    ? `${Math.round(data.masteryState.confidenceScore * 100)}%`
                    : '—'}
                </Text>
              </View>
            </View>

            {data.masteryState?.hasConflictingEvidence ? (
              <StateNoticeCard
                title="Conflicting Evidence Preserved"
                tone="warn"
                message="Both strong explanations and uncertain or misconception signals were observed. A quick reassessment resolves this reliably."
              />
            ) : null}

            <Text style={styles.bodyText}>
              {data.masteryState?.lastStateChangeReason ??
                'This learning objective has not been substantively assessed yet.'}
            </Text>

            <ActionButton
              label={
                data.effectiveState === 'uncertain' || data.masteryState?.hasConflictingEvidence
                  ? 'Reassess Objective in Voice Tutor'
                  : 'Practice This Objective in Voice Tutor'
              }
              loading={launching}
              onPress={() => void handlePracticeObjective()}
            />
          </HairlineCard>

          {/* State Transition Timeline */}
          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>State Transition History</Text>
              <StatusPill label={`${data.stateHistory.length} events`} tone="neutral" />
            </View>
            {data.stateHistory.length === 0 ? (
              <Text style={styles.bodyText}>
                No longitudinal state evaluations recorded yet for this objective.
              </Text>
            ) : (
              <View style={styles.list}>
                {data.stateHistory.map((h) => (
                  <View key={h.id} style={styles.itemBox}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.mono}>
                        {STATE_LABEL[h.previousState]} → {STATE_LABEL[h.newState]}
                      </Text>
                      {h.isReassessment ? (
                        <StatusPill label="Recheck" tone="ok" />
                      ) : h.conflictingSignal ? (
                        <StatusPill label="Mixed" tone="warn" />
                      ) : (
                        <StatusPill
                          label={
                            h.triggerClassification === 'demonstrated'
                              ? 'Clear'
                              : h.triggerClassification === 'incomplete_reasoning'
                              ? 'Partial'
                              : h.triggerClassification === 'possible_misconception'
                              ? 'Gap'
                              : 'Unsure'
                          }
                          tone="neutral"
                        />
                      )}
                    </View>
                    <Text style={styles.bodyText}>{h.reason}</Text>
                    <Text style={styles.meta}>
                      {new Date(h.createdAt).toLocaleDateString()}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </HairlineCard>

          {/* Supporting Student Evidence */}
          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Your Explanation Evidence</Text>
              <StatusPill label={`${data.evidence.length} excerpts`} tone="neutral" />
            </View>
            {data.evidence.length === 0 ? (
              <Text style={styles.bodyText}>
                Complete a voice or text diagnostic turn on this topic to record supporting
                excerpts.
              </Text>
            ) : (
              <View style={styles.list}>
                {data.evidence.map((ev) => (
                  <View key={ev.id} style={styles.itemBox}>
                    <View style={styles.rowBetween}>
                      <StatusPill
                        label={ev.classification.replace('_', ' ')}
                        tone={
                          ev.classification === 'demonstrated'
                            ? 'ok'
                            : ev.classification === 'possible_misconception'
                            ? 'error'
                            : 'warn'
                        }
                      />
                      <Text style={styles.meta}>
                        {Math.round(ev.confidenceScore * 100)}% confidence
                      </Text>
                    </View>
                    {ev.quoteExcerpt ? (
                      <Text style={styles.quote}>“{ev.quoteExcerpt}”</Text>
                    ) : null}
                    <Text style={styles.bodyText}>{ev.reasoningSummary}</Text>
                    {ev.misconceptionLabel ? (
                      <Text style={styles.warnText}>
                        Pattern flagged: {ev.misconceptionLabel}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
            )}
          </HairlineCard>

          {/* Prerequisite Context */}
          {data.prerequisites.length > 0 ? (
            <HairlineCard>
              <Text style={styles.cardTitle}>Prerequisite Dependencies</Text>
              <View style={styles.list}>
                {data.prerequisites.map((pr) => (
                  <Pressable
                    key={pr.topicId}
                    onPress={() => router.push(`/courses/${data.course.id}/topics/${pr.topicId}`)}
                    style={styles.itemBox}
                  >
                    <Text style={styles.subTitle}>{pr.topicTitle}</Text>
                    {pr.rationale ? <Text style={styles.meta}>{pr.rationale}</Text> : null}
                    <View style={styles.list}>
                      {pr.objectiveStates.map((po) => (
                        <View key={po.objectiveId} style={styles.rowBetween}>
                          <Text numberOfLines={1} style={styles.prereqObj}>
                            {po.statement}
                          </Text>
                          <MasteryBadge state={po.state} />
                        </View>
                      ))}
                    </View>
                  </Pressable>
                ))}
              </View>
            </HairlineCard>
          ) : null}

          {/* Academic Source Material */}
          {data.sourceDocument ? (
            <HairlineCard>
              <Text style={styles.cardTitle}>Academic Source Material</Text>
              <Text style={styles.subTitle}>{data.sourceDocument.title}</Text>
              {data.sourcePages.slice(0, 2).map((pg) => (
                <View key={pg.id} style={styles.itemBox}>
                  <Text style={styles.mono}>
                    {pg.unitLabel} {pg.pageNumber}
                    {pg.heading ? ` · ${pg.heading}` : ''}
                  </Text>
                  <Text numberOfLines={4} style={styles.bodyText}>
                    {pg.extractedText}
                  </Text>
                </View>
              ))}
              <ActionButton
                label="Open Full Material Viewer"
                variant="secondary"
                onPress={() =>
                  router.push(
                    `/materials/${data.sourceDocument!.id}?page=${
                      data.objective.sourcePages[0] ?? data.topic.sourcePages[0] ?? 1
                    }`
                  )
                }
              />
            </HairlineCard>
          ) : null}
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
  cardTitle: {
    fontSize: DESIGN_TOKENS.typography.headingMd.fontSize,
    fontWeight: DESIGN_TOKENS.typography.headingMd.fontWeight,
    color: colors.ink,
  },
  subTitle: {
    fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
    fontWeight: '600',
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
    color: colors.ink,
  },
  meta: {
    fontSize: 12,
    color: colors.mute,
  },
  quote: {
    fontSize: 13,
    fontStyle: 'italic',
    color: colors.ink,
    backgroundColor: colors.canvasElevated,
    borderLeftWidth: 2,
    borderLeftColor: colors.ink,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  warnText: {
    fontSize: 12,
    color: colors.warningDeep,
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
  list: {
    gap: DESIGN_TOKENS.spacing.xs,
  },
  itemBox: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.sm,
    gap: 5,
  },
  prereqObj: {
    flex: 1,
    fontSize: 12,
    color: colors.body,
  },
});
