import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { type ObjectiveMasteryStateValue } from '@arete/shared';
import { StatusPill } from '@/src/components/StatusPill';
import { ActionButton, MasteryBadge } from '@/src/components/ui';
import { fetchStudentObjectiveInsight, startVoiceSession } from '@/src/lib/api';
import { useAuth } from '@/src/lib/authContext';
import { useStudentSurface } from '@/src/lib/studentSurface';
import { useStudyPrefsStore } from '@/src/lib/stores/studyPrefsStore';

const STATE_LABEL: Record<ObjectiveMasteryStateValue, string> = {
  not_yet_assessed: 'Not Assessed',
  uncertain: 'Uncertain',
  emerging: 'Emerging',
  demonstrated: 'Demonstrated',
};

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function ObjectiveInspectorModal({
  objectiveId,
  onClose,
}: {
  objectiveId: string | null;
  onClose: () => void;
}) {
  const surface = useStudentSurface();
  const { preferredLanguage } = useAuth();
  const queryClient = useQueryClient();
  const setActiveLearningContext = useStudyPrefsStore((s) => s.setActiveLearningContext);

  const [launching, setLaunching] = useState(false);
  const [showEvidence, setShowEvidence] = useState(true);
  const [showTransitions, setShowTransitions] = useState(false);

  const insightQuery = useQuery({
    queryKey: ['student-objective-insight', objectiveId],
    queryFn: () => fetchStudentObjectiveInsight(String(objectiveId)),
    enabled: Boolean(objectiveId),
  });

  const data = insightQuery.data;

  // Reset progressive sections when switching inspected objective
  useEffect(() => {
    setShowEvidence(true);
    setShowTransitions(false);
  }, [objectiveId]);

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
      onClose();
      router.push(`/voice/${created.session.id}`);
    } finally {
      setLaunching(false);
    }
  }

  const flaggedMisconceptions = (data?.evidence ?? []).filter(
    (ev) => Boolean(ev.misconceptionLabel?.trim())
  );

  return (
    <Modal
      visible={Boolean(objectiveId)}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          onPress={() => {}}
          style={[
            styles.dialog,
            {
              backgroundColor: surface.cardBg,
              borderColor: surface.subtleBorder,
            },
          ]}
        >
          {/* Modal Header */}
          <View
            style={[
              styles.header,
              { borderBottomColor: surface.hairlineSep },
            ]}
          >
            <View style={styles.headerMain}>
              <Text
                numberOfLines={1}
                style={[
                  styles.eyebrow,
                  { color: surface.tones.info.text, fontFamily: surface.monoFont },
                ]}
              >
                {data
                  ? `${data.course.code} · ${data.objective.code ?? 'LO'}`
                  : 'OBJECTIVE DIAGNOSIS'}
              </Text>
              <Text style={[styles.title, { color: surface.headingInk }]}>
                {data ? data.topic.title : 'Objective Inspection'}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close objective details"
              style={[
                styles.closeBtn,
                { backgroundColor: surface.itemBg, borderColor: surface.subtleBorder },
                surface.pointerCursor,
              ]}
            >
              <Ionicons name="close" size={17} color={surface.mutedInk} />
            </Pressable>
          </View>

          <ScrollView style={styles.scrollBody} contentContainerStyle={styles.scrollContent}>
            {insightQuery.isLoading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color={surface.tones.info.text} />
                <Text style={[styles.mutedText, { color: surface.mutedInk }]}>
                  Loading objective diagnosis and supporting evidence...
                </Text>
              </View>
            ) : null}

            {insightQuery.isError ? (
              <View
                style={[
                  styles.noticeBox,
                  {
                    backgroundColor: surface.tones.danger.bg,
                    borderColor: surface.tones.danger.border,
                  },
                ]}
              >
                <Ionicons name="alert-circle-outline" size={16} color={surface.tones.danger.text} />
                <Text style={[styles.mutedText, { color: surface.tones.danger.text, flex: 1 }]}>
                  {(insightQuery.error as Error).message}
                </Text>
              </View>
            ) : null}

            {data ? (
              <>
                {/* 1. Objective Statement & Current Diagnosis */}
                <View style={styles.diagBlock}>
                  <View style={styles.rowBetween}>
                    <MasteryBadge state={data.effectiveState} />
                    <View style={styles.statChipsRow}>
                      <View
                        style={[
                          styles.miniChip,
                          {
                            backgroundColor: surface.nestedBg,
                            borderColor: surface.subtleBorder,
                          },
                        ]}
                      >
                        <Ionicons name="repeat-outline" size={12} color={surface.tones.info.text} />
                        <Text
                          style={[
                            styles.miniChipText,
                            { color: surface.headingInk, fontFamily: surface.monoFont },
                          ]}
                        >
                          {data.masteryState?.attemptCount ?? data.evidence.length} attempts
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.miniChip,
                          {
                            backgroundColor: surface.nestedBg,
                            borderColor: surface.subtleBorder,
                          },
                        ]}
                      >
                        <Ionicons
                          name="refresh-outline"
                          size={12}
                          color={surface.tones.warning.text}
                        />
                        <Text
                          style={[
                            styles.miniChipText,
                            { color: surface.headingInk, fontFamily: surface.monoFont },
                          ]}
                        >
                          {data.masteryState?.reassessmentCount ?? 0} rechecks
                        </Text>
                      </View>
                      {data.masteryState ? (
                        <View
                          style={[
                            styles.miniChip,
                            {
                              backgroundColor: surface.nestedBg,
                              borderColor: surface.subtleBorder,
                            },
                          ]}
                        >
                          <Ionicons
                            name="pulse-outline"
                            size={12}
                            color={surface.tones.success.text}
                          />
                          <Text
                            style={[
                              styles.miniChipText,
                              { color: surface.headingInk, fontFamily: surface.monoFont },
                            ]}
                          >
                            {Math.round(data.masteryState.confidenceScore * 100)}%
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>

                  <Text style={[styles.statement, { color: surface.headingInk }]}>
                    {data.objective.statement}
                  </Text>

                  <View
                    style={[
                      styles.diagnosisCard,
                      {
                        backgroundColor: surface.nestedBg,
                        borderColor: surface.subtleBorder,
                      },
                    ]}
                  >
                    <View style={styles.rowStart}>
                      <Ionicons
                        name="analytics-outline"
                        size={15}
                        color={surface.tones.info.text}
                        style={{ marginTop: 2 }}
                      />
                      <Text style={[styles.diagReason, { color: surface.mutedInk }]}>
                        {data.masteryState?.lastStateChangeReason ??
                          'This objective has not been substantively assessed yet.'}
                      </Text>
                    </View>
                  </View>

                  {data.masteryState?.hasConflictingEvidence ? (
                    <View
                      style={[
                        styles.noticeBox,
                        {
                          backgroundColor: surface.tones.warning.bg,
                          borderColor: surface.tones.warning.border,
                        },
                      ]}
                    >
                      <Ionicons
                        name="warning-outline"
                        size={16}
                        color={surface.tones.warning.text}
                      />
                      <Text style={[styles.mutedText, { color: surface.tones.warning.text, flex: 1 }]}>
                        Mixed strong and uncertain evidence recorded. A quick reassessment will
                        confirm your mastery state.
                      </Text>
                    </View>
                  ) : null}
                </View>

                {/* Flagged Misconceptions (only when real evidence flagged one) */}
                {flaggedMisconceptions.length > 0 ? (
                  <View
                    style={[
                      styles.sectionDividerTop,
                      { borderTopColor: surface.hairlineSep },
                    ]}
                  >
                    <View style={styles.sectionHeader}>
                      <View
                        style={[
                          styles.iconBadge,
                          {
                            backgroundColor: surface.tones.danger.bg,
                            borderColor: surface.tones.danger.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name="alert-circle-outline"
                          size={14}
                          color={surface.tones.danger.text}
                        />
                      </View>
                      <Text style={[styles.sectionTitle, { color: surface.headingInk }]}>
                        Identified Misconceptions ({flaggedMisconceptions.length})
                      </Text>
                    </View>
                    {flaggedMisconceptions.map((ev) => (
                      <View
                        key={`misc-${ev.id}`}
                        style={[
                          styles.nestedItem,
                          {
                            backgroundColor: surface.nestedBg,
                            borderColor: surface.tones.danger.border,
                          },
                        ]}
                      >
                        <Text style={[styles.miscLabel, { color: surface.tones.danger.text }]}>
                          {ev.misconceptionLabel}
                        </Text>
                        <Text style={[styles.mutedText, { color: surface.mutedInk }]}>
                          {ev.reasoningSummary}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                {/* 2. Supporting Evidence (Progressive Accordion) */}
                <View
                  style={[
                    styles.sectionDividerTop,
                    { borderTopColor: surface.hairlineSep },
                  ]}
                >
                  <Pressable
                    onPress={() => setShowEvidence((prev) => !prev)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showEvidence }}
                    style={[styles.accordionHeader, surface.pointerCursor]}
                  >
                    <View style={styles.sectionHeader}>
                      <View
                        style={[
                          styles.iconBadge,
                          {
                            backgroundColor: surface.tones.info.bg,
                            borderColor: surface.tones.info.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name="chatbox-ellipses-outline"
                          size={14}
                          color={surface.tones.info.text}
                        />
                      </View>
                      <Text style={[styles.sectionTitle, { color: surface.headingInk }]}>
                        Supporting Evidence ({data.evidence.length})
                      </Text>
                    </View>
                    <Ionicons
                      name={showEvidence ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color={surface.monoMute}
                    />
                  </Pressable>

                  {showEvidence ? (
                    data.evidence.length === 0 ? (
                      <Text style={[styles.mutedText, { color: surface.mutedInk }]}>
                        No explanation excerpts recorded yet. Complete a voice or text check to
                        build traceable evidence.
                      </Text>
                    ) : (
                      <View style={styles.list}>
                        {data.evidence.map((ev) => (
                          <View
                            key={ev.id}
                            style={[
                              styles.nestedItem,
                              {
                                backgroundColor: surface.nestedBg,
                                borderColor: surface.subtleBorder,
                              },
                            ]}
                          >
                            <View style={styles.rowBetween}>
                              <StatusPill
                                label={ev.classification.replace(/_/g, ' ')}
                                tone={
                                  ev.classification === 'demonstrated'
                                    ? 'ok'
                                    : ev.classification === 'possible_misconception'
                                    ? 'error'
                                    : 'warn'
                                }
                              />
                              <Text
                                style={[
                                  styles.metaMono,
                                  { color: surface.monoMute, fontFamily: surface.monoFont },
                                ]}
                              >
                                {Math.round(ev.confidenceScore * 100)}% ·{' '}
                                {formatShortDate(ev.createdAt)}
                              </Text>
                            </View>
                            {ev.quoteExcerpt ? (
                              <Text style={[styles.quoteText, { color: surface.headingInk }]}>
                                “{ev.quoteExcerpt}”
                              </Text>
                            ) : null}
                            <Text style={[styles.mutedText, { color: surface.mutedInk }]}>
                              {ev.reasoningSummary}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )
                  ) : null}
                </View>

                {/* 3. Previous State Transitions (Progressive Accordion) */}
                <View
                  style={[
                    styles.sectionDividerTop,
                    { borderTopColor: surface.hairlineSep },
                  ]}
                >
                  <Pressable
                    onPress={() => setShowTransitions((prev) => !prev)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showTransitions }}
                    style={[styles.accordionHeader, surface.pointerCursor]}
                  >
                    <View style={styles.sectionHeader}>
                      <View
                        style={[
                          styles.iconBadge,
                          {
                            backgroundColor: surface.tones.warning.bg,
                            borderColor: surface.tones.warning.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name="git-compare-outline"
                          size={14}
                          color={surface.tones.warning.text}
                        />
                      </View>
                      <Text style={[styles.sectionTitle, { color: surface.headingInk }]}>
                        Understanding State History ({data.stateHistory.length})
                      </Text>
                    </View>
                    <Ionicons
                      name={showTransitions ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color={surface.monoMute}
                    />
                  </Pressable>

                  {showTransitions ? (
                    data.stateHistory.length === 0 ? (
                      <Text style={[styles.mutedText, { color: surface.mutedInk }]}>
                        No state transitions recorded yet.
                      </Text>
                    ) : (
                      <View style={styles.list}>
                        {data.stateHistory.map((h) => (
                          <View
                            key={h.id}
                            style={[
                              styles.nestedItem,
                              {
                                backgroundColor: surface.nestedBg,
                                borderColor: surface.subtleBorder,
                              },
                            ]}
                          >
                            <View style={styles.rowBetween}>
                              <Text
                                style={[
                                  styles.metaMono,
                                  {
                                    color:
                                      h.newState === 'demonstrated'
                                        ? surface.tones.success.text
                                        : surface.headingInk,
                                    fontFamily: surface.monoFont,
                                  },
                                ]}
                              >
                                {STATE_LABEL[h.previousState]} → {STATE_LABEL[h.newState]}
                              </Text>
                              <Text
                                style={[
                                  styles.metaMono,
                                  { color: surface.monoMute, fontFamily: surface.monoFont },
                                ]}
                              >
                                {formatShortDate(h.createdAt)}
                              </Text>
                            </View>
                            <Text style={[styles.mutedText, { color: surface.mutedInk }]}>
                              {h.reason}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )
                  ) : null}
                </View>

                {/* Prerequisite Dependencies (if present) */}
                {data.prerequisites.length > 0 ? (
                  <View
                    style={[
                      styles.sectionDividerTop,
                      { borderTopColor: surface.hairlineSep },
                    ]}
                  >
                    <View style={styles.sectionHeader}>
                      <View
                        style={[
                          styles.iconBadge,
                          {
                            backgroundColor: surface.tones.success.bg,
                            borderColor: surface.tones.success.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name="layers-outline"
                          size={14}
                          color={surface.tones.success.text}
                        />
                      </View>
                      <Text style={[styles.sectionTitle, { color: surface.headingInk }]}>
                        Prerequisites ({data.prerequisites.length})
                      </Text>
                    </View>
                    {data.prerequisites.map((pr) => (
                      <Pressable
                        key={pr.topicId}
                        onPress={() => {
                          onClose();
                          router.push(`/courses/${data.course.id}/topics/${pr.topicId}`);
                        }}
                        style={[
                          styles.nestedItem,
                          {
                            backgroundColor: surface.nestedBg,
                            borderColor: surface.subtleBorder,
                          },
                          surface.pointerCursor,
                        ]}
                      >
                        <View style={styles.rowBetween}>
                          <Text style={[styles.prereqTitle, { color: surface.headingInk }]}>
                            {pr.topicTitle}
                          </Text>
                          <Ionicons
                            name="arrow-forward"
                            size={14}
                            color={surface.tones.info.text}
                          />
                        </View>
                        {pr.rationale ? (
                          <Text style={[styles.mutedText, { color: surface.mutedInk }]}>
                            {pr.rationale}
                          </Text>
                        ) : null}
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </>
            ) : null}
          </ScrollView>

          {/* Sticky Action Footer */}
          {data ? (
            <View
              style={[
                styles.footer,
                { borderTopColor: surface.hairlineSep },
              ]}
            >
              <Pressable
                onPress={() => {
                  onClose();
                  router.push({
                    pathname: '/objectives/[objectiveId]',
                    params: { objectiveId: data.objective.id },
                  });
                }}
                accessibilityRole="button"
                style={[styles.fullPageLink, surface.pointerCursor]}
              >
                <Text style={[styles.fullPageLinkText, { color: surface.tones.info.text }]}>
                  Full Insight Page
                </Text>
                <Ionicons name="open-outline" size={14} color={surface.tones.info.text} />
              </Pressable>

              <ActionButton
                label={
                  data.effectiveState === 'uncertain' || data.masteryState?.hasConflictingEvidence
                    ? 'Reassess in Voice Tutor'
                    : 'Practice Objective'
                }
                icon="mic-outline"
                loading={launching}
                onPress={() => void handlePracticeObjective()}
              />
            </View>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  dialog: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '88%',
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
  },
  headerMain: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eyebrow: {
    fontSize: 11.5,
    fontWeight: '500',
    letterSpacing: 0.6,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.25,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollBody: {
    flexShrink: 1,
  },
  scrollContent: {
    padding: 20,
    gap: 16,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
  },
  diagBlock: {
    gap: 12,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  rowStart: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  statChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  miniChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  miniChipText: {
    fontSize: 11.5,
    fontWeight: '400',
    fontVariant: ['tabular-nums'],
  },
  statement: {
    fontSize: 15.5,
    fontWeight: '400',
    lineHeight: 23,
  },
  diagnosisCard: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  diagReason: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '400',
    lineHeight: 21,
  },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  sectionDividerTop: {
    borderTopWidth: 1,
    paddingTop: 14,
    gap: 10,
  },
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  iconBadge: {
    width: 26,
    height: 26,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 14.5,
    fontWeight: '600',
  },
  list: {
    gap: 8,
  },
  nestedItem: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 6,
  },
  metaMono: {
    fontSize: 11.5,
    fontWeight: '400',
    fontVariant: ['tabular-nums'],
  },
  quoteText: {
    fontSize: 13.5,
    fontWeight: '400',
    fontStyle: 'italic',
    lineHeight: 21,
  },
  miscLabel: {
    fontSize: 13.5,
    fontWeight: '500',
    lineHeight: 20,
  },
  prereqTitle: {
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 20,
  },
  mutedText: {
    fontSize: 13,
    fontWeight: '400',
    lineHeight: 20,
  },
  footer: {
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
  },
  fullPageLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
  },
  fullPageLinkText: {
    fontSize: 13.5,
    fontWeight: '500',
  },
});
