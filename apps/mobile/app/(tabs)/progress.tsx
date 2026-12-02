import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, router } from 'expo-router';
import {
  DESIGN_TOKENS,
  type LearnerRecommendation,
  type ObjectiveMasteryStateValue,
  type ThemeColors,
} from '@arete/shared';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';
import { useStudentSurface } from '@/src/lib/studentSurface';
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
  description: string;
}> = [
  {
    key: 'demonstrated',
    state: 'demonstrated',
    description: 'Clear answers across checks.',
  },
  {
    key: 'emerging',
    state: 'emerging',
    description: 'Partial grasp. Practice helps.',
  },
  {
    key: 'uncertain',
    state: 'uncertain',
    description: 'Mixed answers. Check again.',
  },
  {
    key: 'notYetAssessed',
    state: 'not_yet_assessed',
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
  const surface = useStudentSurface();
  const styles = useThemedStyles(createStyles);
  const { width } = useWindowDimensions();
  const isWide = width >= 900;
  const isGridTwoUp = width >= 540;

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
      section="PROGRESS"
      title="Progress & History"
      subtitle="See your skill level and next study steps."
      headerRight={
        actor && data ? (
          <StatusPill label="Verified Only" icon="shield-checkmark-outline" tone="success" />
        ) : undefined
      }
      refreshing={progressQuery.isRefetching}
      onRefresh={() => {
        if (actor) void progressQuery.refetch();
      }}
    >
      {!actor ? (
        <HairlineCard>
          <Text style={[styles.cardTitle, { color: surface.headingInk }]}>
            Sign In to View Progress
          </Text>
          <Text style={[styles.bodyText, { color: surface.mutedInk }]}>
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
        <View style={isWide ? styles.bentoGrid : styles.bentoStack}>
          {/* Left Column (7 cols): Skill Overview, Next Steps, Curriculum Map */}
          <View style={isWide ? styles.leftCol : styles.fullWidthCol}>
            {/* Skill Overview Card */}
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
                      name="analytics-outline"
                      size={15}
                      color={surface.tones.info.text}
                    />
                  </View>
                  <Text style={[styles.sectionHeading, { color: surface.headingInk }]}>
                    Skill Overview
                  </Text>
                </View>

                {data.honestMetrics ? (
                  <Text
                    style={[
                      styles.monoTabular,
                      { color: surface.monoMute, fontFamily: surface.monoFont },
                    ]}
                  >
                    {data.honestMetrics.assessedObjectives} /{' '}
                    {data.honestMetrics.totalPublishedObjectives} checked
                  </Text>
                ) : null}
              </View>

              <UnderstandingBar
                demonstrated={data.masteryCounts.demonstrated}
                emerging={data.masteryCounts.emerging}
                uncertain={data.masteryCounts.uncertain}
                notYetAssessed={data.masteryCounts.notYetAssessed}
              />

              {data.honestMetrics ? (
                <View
                  style={[
                    styles.kpiStrip,
                    {
                      backgroundColor: surface.nestedBg,
                      borderColor: surface.subtleBorder,
                    },
                  ]}
                >
                  <View style={styles.kpiCell}>
                    <Text
                      style={[
                        styles.kpiLabel,
                        { color: surface.monoMute, fontFamily: surface.monoFont },
                      ]}
                    >
                      CHECKED
                    </Text>
                    <Text
                      style={[
                        styles.kpiValue,
                        { color: surface.headingInk, fontFamily: surface.monoFont },
                      ]}
                    >
                      {data.honestMetrics.assessedObjectives} /{' '}
                      {data.honestMetrics.totalPublishedObjectives}
                    </Text>
                  </View>

                  <View style={styles.kpiCell}>
                    <Text
                      style={[
                        styles.kpiLabel,
                        { color: surface.monoMute, fontFamily: surface.monoFont },
                      ]}
                    >
                      CLEAR RATE
                    </Text>
                    <Text
                      style={[
                        styles.kpiValue,
                        {
                          color:
                            data.honestMetrics.demonstratedAmongAssessedPercentage !== null
                              ? surface.tones.success.text
                              : surface.headingInk,
                          fontFamily: surface.monoFont,
                        },
                      ]}
                    >
                      {data.honestMetrics.demonstratedAmongAssessedPercentage !== null
                        ? `${data.honestMetrics.demonstratedAmongAssessedPercentage}%`
                        : '—'}
                    </Text>
                  </View>

                  <View style={styles.kpiCell}>
                    <Text
                      style={[
                        styles.kpiLabel,
                        { color: surface.monoMute, fontFamily: surface.monoFont },
                      ]}
                    >
                      NOT CHECKED
                    </Text>
                    <Text
                      style={[
                        styles.kpiValue,
                        { color: surface.headingInk, fontFamily: surface.monoFont },
                      ]}
                    >
                      {data.honestMetrics.unassessedObjectives}
                    </Text>
                  </View>
                </View>
              ) : null}

              <View style={isGridTwoUp ? styles.breakdownGrid : styles.list}>
                {MASTERY_ROWS.map((row) => (
                  <View
                    key={row.key}
                    style={[
                      styles.breakdownCard,
                      isGridTwoUp && styles.breakdownCardHalf,
                      {
                        backgroundColor: surface.itemBg,
                        borderColor: surface.subtleBorder,
                      },
                    ]}
                  >
                    <View style={styles.breakdownLeft}>
                      <MasteryBadge state={row.state} />
                      <Text style={[styles.stateDesc, { color: surface.mutedInk }]}>
                        {row.description}
                      </Text>
                    </View>
                    <Text style={[styles.countText, { color: surface.headingInk }]}>
                      {data.masteryCounts[row.key]}
                    </Text>
                  </View>
                ))}
              </View>
            </HairlineCard>

            {/* Evidence & Prerequisite-Grounded Recommendations */}
            {activeRecs.length > 0 || data.revisionSuggestions.length > 0 ? (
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
                        name="flash-outline"
                        size={15}
                        color={surface.tones.warning.text}
                      />
                    </View>
                    <Text style={[styles.sectionHeading, { color: surface.headingInk }]}>
                      Personalised Next Steps
                    </Text>
                  </View>
                  <StatusPill
                    label={`${activeRecs.length || data.revisionSuggestions.length} active`}
                    tone="warn"
                  />
                </View>

                <View style={styles.list}>
                  {activeRecs.map((rec) => (
                    <View
                      key={rec.id}
                      style={[
                        styles.nestedCard,
                        {
                          backgroundColor: surface.nestedBg,
                          borderColor: surface.subtleBorder,
                        },
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <Text
                          style={[
                            styles.monoSmall,
                            { color: surface.monoMute, fontFamily: surface.monoFont },
                          ]}
                        >
                          {rec.courseCode ?? 'COURSE'} ·{' '}
                          {rec.recommendationType.replace('_', ' ').toUpperCase()}
                        </Text>
                        <StatusPill
                          label={rec.priority.toUpperCase()}
                          tone={rec.priority === 'high' ? 'warn' : 'neutral'}
                        />
                      </View>
                      <Text style={[styles.itemTitle, { color: surface.headingInk }]}>
                        {rec.title}
                      </Text>
                      <Text style={[styles.stateDesc, { color: surface.mutedInk }]}>
                        {rec.rationale}
                      </Text>
                      {rec.sourcePages.length > 0 && rec.sourceDocumentId ? (
                        <Pressable
                          onPress={() =>
                            router.push(
                              `/materials/${rec.sourceDocumentId}?page=${rec.sourcePages[0]}`
                            )
                          }
                          style={surface.pointerCursor}
                        >
                          <Text style={[styles.linkText, { color: surface.tones.info.text }]}>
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
                        style={({ pressed }) => [
                          styles.nestedCard,
                          {
                            backgroundColor: surface.nestedBg,
                            borderColor: surface.subtleBorder,
                          },
                          surface.pointerCursor,
                          pressed && { opacity: 0.85 },
                        ]}
                      >
                        <Text style={[styles.itemTitle, { color: surface.headingInk }]}>
                          {item.course.code} · {item.topic.title}
                        </Text>
                        <Text style={[styles.stateDesc, { color: surface.mutedInk }]}>
                          {item.reason}
                        </Text>
                      </Pressable>
                    ))}
                </View>
              </HairlineCard>
            ) : null}

            {/* Curriculum Understanding Map */}
            {hierarchy.length > 0 ? (
              <HairlineCard>
                <View style={styles.rowBetween}>
                  <Text style={[styles.sectionHeading, { color: surface.headingInk }]}>
                    Curriculum Understanding Map
                  </Text>
                  <StatusPill label="Tap Objective to Inspect" tone="neutral" />
                </View>

                {hierarchy.length > 1 ? (
                  <View style={styles.inlineBtns}>
                    <Pressable
                      onPress={() => setSelectedCourseId('all')}
                      style={[
                        styles.chip,
                        {
                          backgroundColor:
                            selectedCourseId === 'all' ? colors.primary : surface.itemBg,
                          borderColor:
                            selectedCourseId === 'all' ? colors.primary : surface.subtleBorder,
                        },
                        surface.pointerCursor,
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          {
                            color:
                              selectedCourseId === 'all'
                                ? colors.onPrimary
                                : surface.headingInk,
                          },
                        ]}
                      >
                        All Courses
                      </Text>
                    </Pressable>
                    {hierarchy.map((cNode) => {
                      const active = selectedCourseId === cNode.course.id;
                      return (
                        <Pressable
                          key={cNode.course.id}
                          onPress={() => setSelectedCourseId(cNode.course.id)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? colors.primary : surface.itemBg,
                              borderColor: active ? colors.primary : surface.subtleBorder,
                            },
                            surface.pointerCursor,
                          ]}
                        >
                          <Text
                            style={[
                              styles.chipText,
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

                <View style={styles.list}>
                  {filteredHierarchy.map((courseNode) => {
                    const contextBreadcrumbs = [
                      courseNode.institutionName,
                      courseNode.subjects[0]?.subject.title,
                      courseNode.subjects[0]?.chapters[0]?.chapter?.title,
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    return (
                      <View key={courseNode.course.id} style={styles.courseSection}>
                        <View
                          style={[
                            styles.courseContextHeader,
                            { borderBottomColor: surface.hairlineSep },
                          ]}
                        >
                          <View style={styles.courseContextLeft}>
                            <Text style={[styles.courseHeaderLine, { color: surface.headingInk }]}>
                              <Text
                                style={[
                                  styles.courseCodeHighlight,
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
                            {contextBreadcrumbs ? (
                              <Text
                                style={[
                                  styles.monoSmall,
                                  { color: surface.monoMute, fontFamily: surface.monoFont },
                                ]}
                              >
                                {contextBreadcrumbs}
                              </Text>
                            ) : null}
                          </View>

                          <StatusPill
                            label={`${courseNode.metrics.assessedObjectives}/${courseNode.metrics.totalPublishedObjectives} assessed`}
                            tone="neutral"
                          />
                        </View>

                        {courseNode.subjects.map((subjNode) =>
                          subjNode.chapters.map((chNode, cIdx) => (
                            <View
                              key={`${subjNode.subject.id}-${chNode.chapter?.id ?? cIdx}`}
                              style={styles.list}
                            >
                              {chNode.topics.map((tNode) => (
                                <View
                                  key={tNode.topic.id}
                                  style={[
                                    styles.topicContainer,
                                    {
                                      backgroundColor: surface.nestedBg,
                                      borderColor: surface.subtleBorder,
                                    },
                                  ]}
                                >
                                  <View style={styles.rowBetween}>
                                    <Text
                                      style={[
                                        styles.topicTitle,
                                        { color: surface.headingInk },
                                      ]}
                                    >
                                      {tNode.topic.title}
                                    </Text>
                                    <Pressable
                                      onPress={() =>
                                        router.push(
                                          `/courses/${courseNode.course.id}/topics/${tNode.topic.id}`
                                        )
                                      }
                                      style={[styles.topicGuideLink, surface.pointerCursor]}
                                    >
                                      <Text
                                        style={[
                                          styles.linkText,
                                          { color: surface.tones.info.text },
                                        ]}
                                      >
                                        Topic Guide
                                      </Text>
                                      <Ionicons
                                        name="arrow-forward"
                                        size={13}
                                        color={surface.tones.info.text}
                                      />
                                    </Pressable>
                                  </View>

                                  <View style={styles.objList}>
                                    {tNode.objectives.map((oEntry) => (
                                      <Pressable
                                        key={oEntry.objective.id}
                                        onPress={() =>
                                          router.push({
                                            pathname: '/objectives/[objectiveId]',
                                            params: { objectiveId: oEntry.objective.id },
                                          })
                                        }
                                        style={({ pressed }) => [
                                          styles.objBox,
                                          {
                                            backgroundColor: surface.itemBg,
                                            borderColor: surface.subtleBorder,
                                          },
                                          surface.pointerCursor,
                                          pressed && { opacity: 0.85 },
                                        ]}
                                      >
                                        <View style={styles.rowBetween}>
                                          <Text
                                            style={[
                                              styles.objCode,
                                              {
                                                color: surface.headingInk,
                                                fontFamily: surface.monoFont,
                                              },
                                            ]}
                                          >
                                            {oEntry.objective.code ?? 'LO'}
                                          </Text>
                                          <View style={styles.badgeCluster}>
                                            {oEntry.hasConflictingEvidence ? (
                                              <StatusPill label="Conflict" tone="warn" />
                                            ) : null}
                                            <MasteryBadge state={oEntry.effectiveState} />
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
                                        <Text
                                          style={[
                                            styles.monoSmall,
                                            {
                                              color: surface.monoMute,
                                              fontFamily: surface.monoFont,
                                            },
                                          ]}
                                        >
                                          Attempts: {oEntry.attemptCount} · Reassessments:{' '}
                                          {oEntry.reassessmentCount} · Tap for evidence &amp; history →
                                        </Text>
                                      </Pressable>
                                    ))}
                                  </View>
                                </View>
                              ))}
                            </View>
                          ))
                        )}
                      </View>
                    );
                  })}
                </View>
              </HairlineCard>
            ) : null}
          </View>

          {/* Right Column (5 cols): Understanding State Changes + Session History & Reports */}
          <View style={isWide ? styles.rightCol : styles.fullWidthCol}>
            {/* Understanding State Changes */}
            {stateHistory.length > 0 ? (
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
                        name="pulse-outline"
                        size={15}
                        color={surface.tones.warning.text}
                      />
                    </View>
                    <Text style={[styles.sectionHeadingSm, { color: surface.headingInk }]}>
                      Understanding State Changes
                    </Text>
                  </View>
                  <StatusPill label={`${stateHistory.length} recorded`} tone="neutral" />
                </View>

                <View style={styles.list}>
                  {stateHistory.slice(0, 8).map((item) => {
                    const improvedToDemonstrated = item.history.newState === 'demonstrated';
                    return (
                      <Pressable
                        key={item.history.id}
                        onPress={() =>
                          router.push({
                            pathname: '/objectives/[objectiveId]',
                            params: { objectiveId: item.history.objectiveId },
                          })
                        }
                        style={({ pressed }) => [
                          styles.nestedCard,
                          {
                            backgroundColor: surface.nestedBg,
                            borderColor: surface.subtleBorder,
                          },
                          surface.pointerCursor,
                          pressed && { opacity: 0.85 },
                        ]}
                      >
                        <View style={styles.rowBetweenTop}>
                          <Text
                            style={[
                              styles.changeMonoTitle,
                              {
                                color: improvedToDemonstrated
                                  ? surface.tones.success.text
                                  : surface.monoMute,
                                fontFamily: surface.monoFont,
                              },
                            ]}
                          >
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
                        <Text style={[styles.changeReason, { color: surface.headingInk }]}>
                          {item.history.reason}
                        </Text>
                        <Text
                          style={[
                            styles.monoSmall,
                            { color: surface.monoMute, fontFamily: surface.monoFont },
                          ]}
                        >
                          {item.topicTitle} ·{' '}
                          {new Date(item.history.createdAt).toLocaleString()}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </HairlineCard>
            ) : null}

            {/* Session History & Diagnostic Reports */}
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
                  <Text style={[styles.sectionHeadingSm, { color: surface.headingInk }]}>
                    Session History &amp; Reports
                  </Text>
                </View>
                <StatusPill label={`${data.sessions.length} sessions`} tone="neutral" />
              </View>

              {data.sessions.length === 0 && data.reports.length === 0 ? (
                <Text style={[styles.bodyText, { color: surface.mutedInk }]}>
                  No learning sessions or diagnostic reports yet. Completed voice tutoring
                  sessions appear here chronologically.
                </Text>
              ) : (
                <View style={styles.list}>
                  {data.reports.map((item) => (
                    <Pressable
                      key={item.report.id}
                      onPress={() => router.push(`/voice/${item.report.sessionId}`)}
                      style={({ pressed }) => [
                        styles.nestedCard,
                        {
                          backgroundColor: surface.nestedBg,
                          borderColor: surface.subtleBorder,
                        },
                        surface.pointerCursor,
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={[styles.itemTitle, { color: surface.headingInk }]}>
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
                      <Text style={[styles.stateDesc, { color: surface.mutedInk }]}>
                        {item.report.overallSummary}
                      </Text>
                      <Text
                        style={[
                          styles.monoSmall,
                          { color: surface.monoMute, fontFamily: surface.monoFont },
                        ]}
                      >
                        {item.course?.code ?? ''} ·{' '}
                        {new Date(item.report.createdAt).toLocaleDateString()} · Tap to view report
                        →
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
                        style={({ pressed }) => [
                          styles.nestedCard,
                          {
                            backgroundColor: surface.nestedBg,
                            borderColor: surface.subtleBorder,
                          },
                          surface.pointerCursor,
                          pressed && { opacity: 0.85 },
                        ]}
                      >
                        <View style={styles.rowBetween}>
                          <Text style={[styles.itemTitle, { color: surface.headingInk }]}>
                            {item.topic?.title ?? 'Voice Session'}
                          </Text>
                          <StatusPill
                            label={item.session.status}
                            tone={item.session.status === 'active' ? 'success' : 'neutral'}
                          />
                        </View>
                        <Text
                          style={[
                            styles.monoSmall,
                            { color: surface.monoMute, fontFamily: surface.monoFont },
                          ]}
                        >
                          {item.course?.code ?? ''} · {item.session.modality} (
                          {item.session.languageMode}) · {item.session.turnCount} turns · Open →
                        </Text>
                      </Pressable>
                    ))}
                </View>
              )}
            </HairlineCard>
          </View>
        </View>
      ) : null}
    </ShellScreen>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    bentoGrid: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 20,
    },
    bentoStack: {
      flexDirection: 'column',
      gap: 20,
    },
    leftCol: {
      flex: 7,
      minWidth: 0,
      gap: 20,
    },
    rightCol: {
      flex: 5,
      minWidth: 280,
      gap: 20,
    },
    fullWidthCol: {
      width: '100%',
      gap: 20,
    },
    rowBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      flexWrap: 'wrap',
    },
    rowBetweenTop: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 8,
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
      borderRadius: 6,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sectionHeading: {
      fontSize: 18,
      fontWeight: '700',
      letterSpacing: -0.3,
    },
    sectionHeadingSm: {
      fontSize: 16,
      fontWeight: '600',
      letterSpacing: -0.2,
      flexShrink: 1,
    },
    monoTabular: {
      fontSize: 12,
      fontWeight: '500',
      fontVariant: ['tabular-nums'],
    },
    kpiStrip: {
      flexDirection: 'row',
      borderWidth: 1,
      borderRadius: 12,
      padding: 16,
      gap: 12,
    },
    kpiCell: {
      flex: 1,
      gap: 4,
    },
    kpiLabel: {
      fontSize: 10.5,
      fontWeight: '500',
      letterSpacing: 0.6,
    },
    kpiValue: {
      fontSize: 19,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    breakdownGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    breakdownCard: {
      borderWidth: 1,
      borderRadius: 12,
      padding: 14,
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 10,
    },
    breakdownCardHalf: {
      flexBasis: '48%',
      flexGrow: 1,
    },
    breakdownLeft: {
      flex: 1,
      gap: 8,
    },
    countText: {
      fontSize: 17,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    stateDesc: {
      fontSize: 13,
      lineHeight: 19,
    },
    list: {
      gap: 10,
    },
    nestedCard: {
      borderWidth: 1,
      borderRadius: 12,
      padding: 14,
      gap: 6,
    },
    inlineBtns: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',
      marginTop: 4,
    },
    courseSection: {
      gap: 14,
    },
    courseContextHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      flexWrap: 'wrap',
      borderBottomWidth: 1,
      paddingBottom: 12,
    },
    courseContextLeft: {
      flex: 1,
      minWidth: 200,
      gap: 4,
    },
    courseHeaderLine: {
      fontSize: 15,
      fontWeight: '600',
    },
    courseCodeHighlight: {
      fontSize: 13,
      fontWeight: '600',
    },
    topicContainer: {
      borderWidth: 1,
      borderRadius: 12,
      padding: 16,
      gap: 12,
    },
    topicTitle: {
      fontSize: 15.5,
      fontWeight: '600',
      flex: 1,
    },
    topicGuideLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    objList: {
      gap: 10,
    },
    objBox: {
      borderWidth: 1,
      borderRadius: 10,
      padding: 14,
      gap: 6,
    },
    objCode: {
      fontSize: 12,
      fontWeight: '600',
    },
    badgeCluster: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    objStatement: {
      fontSize: 13.5,
      lineHeight: 20,
    },
    monoSmall: {
      fontSize: 11.5,
      lineHeight: 17,
      fontVariant: ['tabular-nums'],
    },
    changeMonoTitle: {
      flex: 1,
      fontSize: 11.5,
      fontWeight: '500',
      lineHeight: 17,
    },
    changeReason: {
      fontSize: 13.5,
      lineHeight: 19,
    },
    itemTitle: {
      fontSize: 14.5,
      fontWeight: '600',
      flexShrink: 1,
    },
    cardTitle: {
      fontSize: 18,
      fontWeight: '700',
    },
    bodyText: {
      fontSize: 14,
      lineHeight: 20,
    },
    linkText: {
      fontSize: 12.5,
      fontWeight: '500',
    },
    chip: {
      borderWidth: 1,
      borderRadius: 9999,
      paddingHorizontal: 14,
      paddingVertical: 6,
    },
    chipText: {
      fontSize: 12,
      fontWeight: '600',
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
