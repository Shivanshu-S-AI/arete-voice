import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { DESIGN_TOKENS, type ThemeColors } from '@arete/shared';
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
import {
  fetchStudentTopicDetail,
  recordStudentTopicActivity,
  startVoiceSession,
} from '@/src/lib/api';
import { useAuth } from '@/src/lib/authContext';
import { useStudyPrefsStore } from '@/src/lib/stores/studyPrefsStore';

export default function StudentTopicDetailScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { courseId, topicId } = useLocalSearchParams<{ courseId: string; topicId: string }>();
  const queryClient = useQueryClient();
  const { preferredLanguage } = useAuth();
  const { setActiveLearningContext, setSelectedVoiceTopicId } = useStudyPrefsStore();
  const [startingVoice, setStartingVoice] = useState(false);
  const [voiceLaunchError, setVoiceLaunchError] = useState<string | null>(null);

  const topicQuery = useQuery({
    queryKey: ['student-topic', topicId],
    queryFn: () => fetchStudentTopicDetail(String(topicId)),
    enabled: Boolean(topicId),
  });

  const data = topicQuery.data;

  useEffect(() => {
    if (!data?.course.id || !data?.topic.id) return;
    setActiveLearningContext({
      source: 'opened_topic',
      courseId: data.course.id,
      courseCode: data.course.code,
      courseTitle: data.course.title,
      topicId: data.topic.id,
      topicTitle: data.topic.title,
      documentId: data.sourceDocument?.id ?? null,
      documentTitle: data.sourceDocument?.title ?? null,
      updatedAt: Date.now(),
    });
    void recordStudentTopicActivity({
      courseId: data.course.id,
      topicId: data.topic.id,
      documentId: data.sourceDocument?.id ?? null,
    }).then(() => {
      void queryClient.invalidateQueries({ queryKey: ['student-dashboard'] });
    });
  }, [
    data?.course.id,
    data?.course.code,
    data?.course.title,
    data?.topic.id,
    data?.topic.title,
    data?.sourceDocument?.id,
    data?.sourceDocument?.title,
    queryClient,
    setActiveLearningContext,
  ]);

  return (
    <ShellScreen
      eyebrow={
        data
          ? `${data.course.code}${data.subject ? ` · ${data.subject.title}` : ''}`
          : 'TOPIC STUDY GUIDE'
      }
      title={data?.topic.title ?? 'Topic Details'}
      subtitle={
        data?.chapter
          ? `Chapter: ${data.chapter.title}${
              data.topic.estimatedMinutes ? ` · ~${data.topic.estimatedMinutes} min` : ''
            }`
          : undefined
      }
      refreshing={topicQuery.isRefetching}
      onRefresh={() => void topicQuery.refetch()}
    >
      {topicQuery.isLoading ? <LoadingCard label="Loading learning objectives & sources..." /> : null}

      {topicQuery.isError ? (
        <StateNoticeCard
          title="Unable to Load Topic"
          tone="error"
          message={(topicQuery.error as Error).message}
          actionLabel="Retry"
          onAction={() => void topicQuery.refetch()}
        />
      ) : null}

      {data ? (
        <>
          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Topic Overview</Text>
              {data.topic.sourcePages.length > 0 ? (
                <StatusPill label={`Source p.${data.topic.sourcePages.join(', ')}`} tone="ok" />
              ) : null}
            </View>
            <Text style={styles.bodyText}>
              {data.topic.summary || 'No detailed summary authored for this published topic yet.'}
            </Text>
            {voiceLaunchError ? <Text style={styles.misconception}>{voiceLaunchError}</Text> : null}
            <ActionButton
              label="Start Voice Practice"
              icon="mic"
              loading={startingVoice}
              onPress={async () => {
                setVoiceLaunchError(null);
                setStartingVoice(true);
                setSelectedVoiceTopicId(data.topic.id);
                try {
                  const created = await startVoiceSession({
                    courseId: data.course.id,
                    topicId: data.topic.id,
                    languageMode: preferredLanguage,
                    learningMode: 'diagnostic',
                    modality: 'voice',
                  });
                  await queryClient.invalidateQueries({ queryKey: ['voice-sessions'] });
                  router.push(`/voice/${created.session.id}`);
                } catch (err) {
                  setVoiceLaunchError(
                    err instanceof Error ? err.message : 'Unable to start voice session.'
                  );
                } finally {
                  setStartingVoice(false);
                }
              }}
            />
            <ActionButton
              label="Customize Mode & Language"
              variant="secondary"
              onPress={() => {
                setSelectedVoiceTopicId(data.topic.id);
                router.push('/(tabs)/voice');
              }}
            />
          </HairlineCard>

          {/* Prerequisites */}
          {data.prerequisites.length > 0 ? (
            <HairlineCard>
              <Text style={styles.cardTitle}>Prerequisites</Text>
              {data.prerequisites.map((item) => (
                <Pressable
                  key={item.prerequisite.id}
                  onPress={() => {
                    if (item.topic) {
                      router.push(`/courses/${data.course.id}/topics/${item.topic.id}`);
                    }
                  }}
                  style={styles.subCard}
                >
                  <Text style={styles.subTitle}>
                    {item.topic?.title ?? item.prerequisite.prerequisiteTopicId}
                  </Text>
                  {item.prerequisite.rationale ? (
                    <Text style={styles.bodyText}>{item.prerequisite.rationale}</Text>
                  ) : null}
                </Pressable>
              ))}
            </HairlineCard>
          ) : null}

          {/* Learning Objectives & Recorded Mastery State */}
          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>
                Learning Objectives ({data.learningObjectives.length})
              </Text>
            </View>
            {data.learningObjectives.length === 0 ? (
              <Text style={styles.bodyText}>No learning objectives attached to this topic.</Text>
            ) : (
              data.learningObjectives.map((obj, idx) => {
                const mastery = data.masteryStates.find((m) => m.objectiveId === obj.id);
                return (
                  <View key={obj.id} style={styles.subCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.mono}>
                        {obj.code ?? `LO-${idx + 1}`}
                        {obj.bloomLevel ? ` · ${obj.bloomLevel}` : ''}
                      </Text>
                      <MasteryBadge state={mastery?.state ?? 'not_yet_assessed'} />
                    </View>
                    <Text style={styles.subTitle}>{obj.statement}</Text>
                    {obj.keyConcepts.length > 0 ? (
                      <Text style={styles.meta}>
                        Key Concepts: {obj.keyConcepts.join(', ')}
                      </Text>
                    ) : null}
                    {obj.commonMisconceptions.length > 0 ? (
                      <Text style={styles.misconception}>
                        Watch out: {obj.commonMisconceptions.join(' · ')}
                      </Text>
                    ) : null}
                    {obj.sourcePages.length > 0 && data.sourceDocument ? (
                      <Pressable
                        onPress={() =>
                          router.push(
                            `/materials/${data.sourceDocument!.id}?page=${obj.sourcePages[0]}`
                          )
                        }
                      >
                        <Text style={styles.linkText}>
                          View source pages ({obj.sourcePages.join(', ')}) →
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                );
              })
            )}
          </HairlineCard>

          {/* Source References & Institutional Document Preview */}
          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Source Materials &amp; Citations</Text>
              <StatusPill label="Institutional" tone="ok" />
            </View>
            {data.sourceDocument ? (
              <View style={styles.subCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.subTitle}>{data.sourceDocument.title}</Text>
                  <StatusPill
                    label={data.sourceDocument.ocrUsed ? 'OCR Text' : 'Extracted'}
                    tone="neutral"
                  />
                </View>
                <Text style={styles.meta}>{data.sourceDocument.originalFilename}</Text>
                {data.sourcePages.slice(0, 2).map((pg) => (
                  <View key={pg.id} style={styles.excerptBox}>
                    <Text style={styles.mono}>
                      {pg.unitLabel} {pg.pageNumber}
                      {pg.heading ? ` · ${pg.heading}` : ''}
                    </Text>
                    <Text numberOfLines={4} style={styles.bodyText}>
                      {pg.extractedText || 'No extracted text for this unit.'}
                    </Text>
                  </View>
                ))}
                <ActionButton
                  label="Open Full Material Viewer"
                  variant="secondary"
                  onPress={() => {
                    const firstPage = data.topic.sourcePages[0] ?? 1;
                    router.push(`/materials/${data.sourceDocument!.id}?page=${firstPage}`);
                  }}
                />
              </View>
            ) : data.institutionalDocuments.length > 0 ? (
              data.institutionalDocuments.map((doc) => (
                <Pressable
                  key={doc.id}
                  onPress={() => router.push(`/materials/${doc.id}`)}
                  style={styles.subCard}
                >
                  <Text style={styles.subTitle}>{doc.title}</Text>
                  <Text style={styles.linkText}>Open Material Viewer →</Text>
                </Pressable>
              ))
            ) : (
              <Text style={styles.bodyText}>
                No institutional source document linked directly to this topic.
              </Text>
            )}
          </HairlineCard>

          {/* Personal Supplementary Study Notes */}
          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>My Supplementary Study Notes</Text>
              <StatusPill label="Personal Only" tone="neutral" />
            </View>
            {data.supplementaryDocuments.length === 0 ? (
              <Text style={styles.bodyText}>
                Upload your personal PDFs or handwritten note photos for this topic without altering
                the institutional syllabus.
              </Text>
            ) : (
              data.supplementaryDocuments.slice(0, 3).map((doc) => (
                <Pressable
                  key={doc.id}
                  onPress={() => router.push(`/materials/${doc.id}`)}
                  style={styles.subCard}
                >
                  <Text style={styles.subTitle}>{doc.title}</Text>
                  <Text style={styles.linkText}>Open Note →</Text>
                </Pressable>
              ))
            )}
            <ActionButton
              label="Upload / Manage Supplementary Notes"
              variant="secondary"
              onPress={() =>
                router.push(`/courses/${String(courseId)}/supplementary?topicId=${data.topic.id}`)
              }
            />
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
  meta: {
    fontSize: 12,
    color: colors.body,
  },
  misconception: {
    fontSize: 12,
    color: colors.warningDeep,
    backgroundColor: colors.warningSoft,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: DESIGN_TOKENS.rounded.sm,
  },
  subCard: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.sm,
    gap: 5,
  },
  subTitle: {
    fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
    fontWeight: '600',
    color: colors.ink,
    flexShrink: 1,
  },
  excerptBox: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvasElevated,
    padding: DESIGN_TOKENS.spacing.xs,
    gap: 4,
  },
  linkText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.linkDeep,
  },
});
