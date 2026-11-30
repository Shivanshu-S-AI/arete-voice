import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { DESIGN_TOKENS, type ThemeColors } from '@arete/shared';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';
import { ShellScreen } from '@/src/components/ShellScreen';
import { StatusPill } from '@/src/components/StatusPill';
import {
  ActionButton,
  DocumentStatusPill,
  HairlineCard,
  LoadingCard,
  StateNoticeCard,
  formatBytes,
} from '@/src/components/ui';
import { fetchStudentCourseDetail } from '@/src/lib/api';
import { useStudyPrefsStore } from '@/src/lib/stores/studyPrefsStore';

export default function StudentCourseDetailScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { courseId } = useLocalSearchParams<{ courseId: string }>();
  const setActiveLearningContext = useStudyPrefsStore((s) => s.setActiveLearningContext);

  const courseQuery = useQuery({
    queryKey: ['student-course', courseId],
    queryFn: () => fetchStudentCourseDetail(String(courseId)),
    enabled: Boolean(courseId),
  });

  const data = courseQuery.data;

  useEffect(() => {
    if (!data?.course.id) return;
    setActiveLearningContext({
      source: 'opened_course',
      courseId: data.course.id,
      courseCode: data.course.code,
      courseTitle: data.course.title,
      topicId: null,
      updatedAt: Date.now(),
    });
  }, [data?.course.id, data?.course.code, data?.course.title, setActiveLearningContext]);
  const subjects = data?.subjects ?? [];
  const chapters = data?.chapters ?? [];
  const topics = data?.topics ?? [];
  const objectives = data?.learningObjectives ?? [];
  const instDocs = data?.institutionalDocuments ?? [];
  const suppDocs = data?.supplementaryDocuments ?? [];

  return (
    <ShellScreen
      eyebrow={data?.course.code ? `COURSE · ${data.course.code}` : 'COURSE'}
      title={data?.course.title ?? 'Course Syllabus'}
      subtitle={
        data
          ? `${data.institution?.name ?? 'Institution'}${
              data.programme ? ` · ${data.programme.title}` : ''
            }`
          : 'Published subjects, chapters, topics, and academic materials.'
      }
      refreshing={courseQuery.isRefetching}
      onRefresh={() => void courseQuery.refetch()}
    >
      {courseQuery.isLoading ? <LoadingCard label="Loading published course curriculum..." /> : null}

      {courseQuery.isError ? (
        <StateNoticeCard
          title="Unable to Open Course"
          tone="error"
          message={(courseQuery.error as Error).message}
          actionLabel="Retry"
          onAction={() => void courseQuery.refetch()}
        />
      ) : null}

      {data ? (
        <>
          {data.course.description ? (
            <HairlineCard>
              <Text style={styles.bodyText}>{data.course.description}</Text>
            </HairlineCard>
          ) : null}

          {/* Course Hierarchy: Subjects -> Chapters -> Topics */}
          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Curriculum Hierarchy</Text>
              <StatusPill label={`${topics.length} published topics`} tone="ok" />
            </View>

            {subjects.length === 0 ? (
              <StateNoticeCard
                title="Curriculum Not Yet Published"
                message="Your instructor has not published subjects or topics for this course yet. Check back after faculty review."
              />
            ) : (
              <View style={styles.list}>
                {subjects.map((subj) => {
                  const subjChapters = chapters.filter((c) => c.subjectId === subj.id);
                  const ungroupedTopics = topics.filter(
                    (t) => t.subjectId === subj.id && !t.chapterId
                  );
                  return (
                    <View key={subj.id} style={styles.subjectBox}>
                      <Text style={styles.subjectTitle}>{subj.title}</Text>
                      {subj.description ? (
                        <Text style={styles.bodyText}>{subj.description}</Text>
                      ) : null}

                      {subjChapters.map((chap) => {
                        const chapTopics = topics.filter((t) => t.chapterId === chap.id);
                        return (
                          <View key={chap.id} style={styles.chapterBox}>
                            <Text style={styles.chapterTitle}>{chap.title}</Text>
                            {chapTopics.length === 0 ? (
                              <Text style={styles.meta}>No published topics in this chapter yet.</Text>
                            ) : (
                              chapTopics.map((topic) => {
                                const objCount = objectives.filter(
                                  (o) => o.topicId === topic.id
                                ).length;
                                return (
                                  <Pressable
                                    key={topic.id}
                                    onPress={() =>
                                      router.push(
                                        `/courses/${data.course.id}/topics/${topic.id}`
                                      )
                                    }
                                    style={({ pressed }) => [
                                      styles.topicRow,
                                      pressed && styles.pressed,
                                    ]}
                                  >
                                    <View style={styles.rowBetween}>
                                      <Text style={styles.topicTitle}>{topic.title}</Text>
                                      <Text style={styles.linkText}>Open →</Text>
                                    </View>
                                    <Text style={styles.meta}>
                                      {objCount} objective{objCount === 1 ? '' : 's'}
                                      {topic.sourcePages.length > 0
                                        ? ` · Source p.${topic.sourcePages.join(', ')}`
                                        : ''}
                                    </Text>
                                  </Pressable>
                                );
                              })
                            )}
                          </View>
                        );
                      })}

                      {ungroupedTopics.map((topic) => {
                        const objCount = objectives.filter((o) => o.topicId === topic.id).length;
                        return (
                          <Pressable
                            key={topic.id}
                            onPress={() =>
                              router.push(`/courses/${data.course.id}/topics/${topic.id}`)
                            }
                            style={({ pressed }) => [styles.topicRow, pressed && styles.pressed]}
                          >
                            <View style={styles.rowBetween}>
                              <Text style={styles.topicTitle}>{topic.title}</Text>
                              <Text style={styles.linkText}>Open →</Text>
                            </View>
                            <Text style={styles.meta}>{objCount} objectives</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  );
                })}
              </View>
            )}
          </HairlineCard>

          {/* Institutional Materials */}
          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Institutional Materials</Text>
              <StatusPill label="Published Library" tone="ok" />
            </View>
            {instDocs.length === 0 ? (
              <Text style={styles.bodyText}>
                No published institutional textbooks, notes, or slides are attached yet.
              </Text>
            ) : (
              <View style={styles.list}>
                {instDocs.map((doc) => (
                  <Pressable
                    key={doc.id}
                    onPress={() => router.push(`/materials/${doc.id}`)}
                    style={({ pressed }) => [styles.docRow, pressed && styles.pressed]}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={styles.topicTitle}>{doc.title}</Text>
                      <DocumentStatusPill status={doc.status} scope={doc.scope} />
                    </View>
                    <Text style={styles.meta}>
                      {doc.originalFilename} · {formatBytes(doc.fileSizeBytes)}
                      {doc.pageCount ? ` · ${doc.pageCount} units` : ''}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          </HairlineCard>

          {/* Personal Supplementary Materials Separation */}
          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>My Supplementary Notes</Text>
              <StatusPill label={`${suppDocs.length} private`} tone="neutral" />
            </View>
            <Text style={styles.bodyText}>
              Upload your own PDFs, markdown summaries, or note photos for personal study. Personal
              uploads stay private and never alter institutional curriculum.
            </Text>
            <ActionButton
              label="Manage Personal Supplementary Uploads"
              variant="secondary"
              onPress={() => router.push(`/courses/${data.course.id}/supplementary`)}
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
  meta: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: colors.mute,
  },
  list: {
    gap: DESIGN_TOKENS.spacing.sm,
  },
  subjectBox: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.sm,
    gap: DESIGN_TOKENS.spacing.xs,
  },
  subjectTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.ink,
  },
  chapterBox: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvasElevated,
    padding: DESIGN_TOKENS.spacing.sm,
    gap: DESIGN_TOKENS.spacing.xs,
  },
  chapterTitle: {
    fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
    fontWeight: '600',
    color: colors.ink,
  },
  topicRow: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.xs,
    gap: 3,
  },
  docRow: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.sm,
    gap: 4,
  },
  pressed: {
    backgroundColor: colors.hairlineSoft,
  },
  topicTitle: {
    fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
    fontWeight: '600',
    color: colors.ink,
    flexShrink: 1,
  },
  linkText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.linkDeep,
  },
});
