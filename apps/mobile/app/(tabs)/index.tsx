import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, router } from 'expo-router';
import { DESIGN_TOKENS, type ThemeColors } from '@arete/shared';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';
import { ShellScreen } from '@/src/components/ShellScreen';
import { StatusPill } from '@/src/components/StatusPill';
import { ActionButton, HairlineCard, LoadingCard, StateNoticeCard } from '@/src/components/ui';
import {
  fetchAiServiceHealth,
  fetchStudentDashboard,
  MobileApiError,
  redeemEnrollmentCode,
} from '@/src/lib/api';
import { useAuth } from '@/src/lib/authContext';

export default function StudentDashboardScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { actor, loading: authLoading, supabaseConfigured, refreshSessionActor } = useAuth();
  const queryClient = useQueryClient();

  const [showJoinForm, setShowJoinForm] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinFeedback, setJoinFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(
    null
  );

  const healthQuery = useQuery({
    queryKey: ['ai-health'],
    queryFn: fetchAiServiceHealth,
  });

  const dashboardQuery = useQuery({
    queryKey: ['student-dashboard', actor?.userId],
    queryFn: fetchStudentDashboard,
    enabled: Boolean(actor),
    retry: (count, err) => !(err instanceof MobileApiError && err.status === 401) && count < 2,
  });

  async function handleJoinCourse() {
    setJoinFeedback(null);
    if (joinCode.trim().length < 4) {
      setJoinFeedback({ tone: 'error', text: 'Enter a valid course enrolment code.' });
      return;
    }
    setJoining(true);
    try {
      const res = await redeemEnrollmentCode(joinCode);
      setJoinCode('');
      setShowJoinForm(false);
      setJoinFeedback({
        tone: 'ok',
        text: `Enrolled in ${res.courseCode}: ${res.courseTitle}.`,
      });
      await refreshSessionActor();
      await queryClient.invalidateQueries({ queryKey: ['student-dashboard'] });
      await queryClient.invalidateQueries({ queryKey: ['student-profile'] });
    } catch (err) {
      setJoinFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to redeem enrolment code.',
      });
    } finally {
      setJoining(false);
    }
  }

  const dash = dashboardQuery.data;
  const activeInstitution =
    dash?.memberships.find((m) => m.institution)?.institution?.name ?? null;

  return (
    <ShellScreen
      eyebrow="ARETE · COURSES"
      title={actor ? `Hi, ${actor.fullName ? actor.fullName.split(' ')[0] : 'Student'}` : 'Arete'}
      subtitle={
        actor
          ? activeInstitution
            ? `${activeInstitution} · Courses and study files`
            : 'Use a course code to join your class.'
          : 'Sign in to open your courses and voice tutor.'
      }
      refreshing={dashboardQuery.isRefetching}
      onRefresh={() => {
        void healthQuery.refetch();
        if (actor) void dashboardQuery.refetch();
      }}
      headerRight={
        <StatusPill
          label={healthQuery.isSuccess ? 'Online' : healthQuery.isLoading ? 'Checking...' : 'Offline'}
          icon={healthQuery.isSuccess ? 'checkmark-circle' : 'cloud-offline-outline'}
          tone={healthQuery.isSuccess ? 'ok' : healthQuery.isLoading ? 'neutral' : 'warn'}
        />
      }
    >
      {authLoading ? <LoadingCard label="Restoring session..." /> : null}

      {!authLoading && !actor ? (
        <HairlineCard>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>Student Sign In</Text>
            <StatusPill
              label={supabaseConfigured ? 'Ready' : 'Offline'}
              icon={supabaseConfigured ? 'shield-checkmark-outline' : 'warning-outline'}
              tone={supabaseConfigured ? 'ok' : 'warn'}
            />
          </View>
          <Text style={styles.bodyText}>
            Sign in to read course notes and practice by voice.
          </Text>
          <Link href="/(auth)/sign-in" asChild>
            <Pressable style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Sign In</Text>
            </Pressable>
          </Link>
        </HairlineCard>
      ) : null}

      {actor && dashboardQuery.isLoading ? (
        <LoadingCard label="Loading your courses and recent learning activity..." />
      ) : null}

      {actor && dashboardQuery.isError ? (
        <StateNoticeCard
          title="Unable to Load Dashboard"
          tone="error"
          message={(dashboardQuery.error as Error).message}
          actionLabel={
            dashboardQuery.error instanceof MobileApiError && dashboardQuery.error.status === 401
              ? 'Sign In Again'
              : 'Retry'
          }
          onAction={() => {
            if (
              dashboardQuery.error instanceof MobileApiError &&
              dashboardQuery.error.status === 401
            ) {
              router.push('/(auth)/sign-in');
            } else {
              void dashboardQuery.refetch();
            }
          }}
        />
      ) : null}

      {joinFeedback ? (
        <StateNoticeCard
          title={joinFeedback.tone === 'ok' ? 'Enrolment Updated' : 'Enrolment Error'}
          message={joinFeedback.text}
          tone={joinFeedback.tone === 'error' ? 'error' : 'neutral'}
        />
      ) : null}

      {actor && dash ? (
        <>
          {/* Quick Join / Onboarding Bar */}
          <HairlineCard>
            <View style={styles.rowBetween}>
              <View style={styles.flex1}>
                <Text style={styles.cardTitle}>Overview</Text>
                <Text style={styles.meta}>
                  {dash.enrolledCourses.length} course{dash.enrolledCourses.length === 1 ? '' : 's'} ·{' '}
                  {dash.supplementaryDocumentCount} note
                  {dash.supplementaryDocumentCount === 1 ? '' : 's'} · {dash.sessionCount} talk
                  {dash.sessionCount === 1 ? '' : 's'}
                </Text>
              </View>
              <Pressable
                onPress={() => setShowJoinForm((prev) => !prev)}
                style={styles.smallOutlineBtn}
              >
                <Text style={styles.smallOutlineText}>
                  {showJoinForm ? 'Close' : '+ Join'}
                </Text>
              </Pressable>
            </View>

            {showJoinForm ? (
              <View style={styles.joinBox}>
                <Text style={styles.bodyText}>
                  Enter course code:
                </Text>
                <TextInput
                  value={joinCode}
                  onChangeText={setJoinCode}
                  placeholder="e.g. DEMO-2026"
                  placeholderTextColor={colors.faint}
                  autoCapitalize="characters"
                  style={styles.input}
                />
                <ActionButton
                  label="Join Course"
                  icon="key-outline"
                  onPress={() => void handleJoinCourse()}
                  loading={joining}
                />
              </View>
            ) : null}
          </HairlineCard>

          {/* Continue Learning */}
          {dash.continueLearning ? (
            <HairlineCard>
              <View style={styles.rowBetween}>
                <Text style={styles.eyebrowSmall}>CONTINUE LEARNING</Text>
                <StatusPill label={dash.continueLearning.course.code} tone="ok" />
              </View>
              <Text style={styles.cardTitle}>{dash.continueLearning.topic.title}</Text>
              <Text style={styles.bodyText}>
                {dash.continueLearning.subject?.title ?? dash.continueLearning.course.title}
                {dash.continueLearning.lastDocument
                  ? ` · Last viewed: ${dash.continueLearning.lastDocument.title}`
                  : ''}
              </Text>
              <ActionButton
                label="Resume Topic"
                onPress={() =>
                  router.push(
                    `/courses/${dash.continueLearning!.course.id}/topics/${dash.continueLearning!.topic.id}`
                  )
                }
              />
            </HairlineCard>
          ) : null}

          {/* Enrolled Published Courses */}
          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Enrolled Courses</Text>
              <StatusPill
                label={`${dash.enrolledCourses.length} Active`}
                tone={dash.enrolledCourses.length > 0 ? 'ok' : 'neutral'}
              />
            </View>

            {dash.enrolledCourses.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>No enrolled published courses yet</Text>
                <Text style={styles.bodyText}>
                  Complete student onboarding or enter an institution-issued enrolment code to unlock
                  your published courses and notes.
                </Text>
                <ActionButton
                  label="Open Student Onboarding"
                  onPress={() => router.push('/(auth)/onboarding')}
                />
              </View>
            ) : (
              <View style={styles.list}>
                {dash.enrolledCourses.map((item) => (
                  <Pressable
                    key={item.course.id}
                    onPress={() => router.push(`/courses/${item.course.id}`)}
                    style={({ pressed }) => [styles.itemCard, pressed && styles.itemPressed]}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={styles.monoCode}>{item.course.code}</Text>
                      <StatusPill
                        label={`${item.publishedTopicCount} topic${item.publishedTopicCount === 1 ? '' : 's'}`}
                        icon="book-outline"
                        tone={item.publishedTopicCount > 0 ? 'ok' : 'neutral'}
                      />
                    </View>
                    <Text style={styles.itemTitle}>{item.course.title}</Text>
                    <Text style={styles.itemMeta}>
                      {item.publishedSubjectCount} subject{item.publishedSubjectCount === 1 ? '' : 's'} ·{' '}
                      {item.publishedMaterialCount} file{item.publishedMaterialCount === 1 ? '' : 's'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          </HairlineCard>

          {/* Recommended Next Topics (only when backed by enrolled curriculum / mastery data) */}
          {dash.recommendations.length > 0 ? (
            <HairlineCard>
              <Text style={styles.eyebrowSmall}>RECOMMENDED NEXT</Text>
              <Text style={styles.cardTitle}>Suggested Study Topics</Text>
              <View style={styles.list}>
                {dash.recommendations.map((rec) => (
                  <Pressable
                    key={rec.topic.id}
                    onPress={() => router.push(`/courses/${rec.course.id}/topics/${rec.topic.id}`)}
                    style={({ pressed }) => [styles.itemCard, pressed && styles.itemPressed]}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={styles.monoCode}>{rec.course.code}</Text>
                      <Text style={styles.meta}>{rec.objectiveCount} objectives</Text>
                    </View>
                    <Text style={styles.itemTitle}>{rec.topic.title}</Text>
                    <Text style={styles.bodyText}>{rec.reason}</Text>
                  </Pressable>
                ))}
              </View>
            </HairlineCard>
          ) : null}

          {/* Recent Learning Activity */}
          <HairlineCard>
            <Text style={styles.eyebrowSmall}>RECENT ACTIVITY</Text>
            <Text style={styles.cardTitle}>Recently Accessed Topics</Text>
            {dash.recentActivity.length === 0 ? (
              <Text style={styles.bodyText}>
                Open any topic from an enrolled course to record your learning activity here.
              </Text>
            ) : (
              <View style={styles.list}>
                {dash.recentActivity.slice(0, 5).map((item) => (
                  <Pressable
                    key={item.activity.id}
                    onPress={() => router.push(`/courses/${item.course.id}/topics/${item.topic.id}`)}
                    style={({ pressed }) => [styles.itemCard, pressed && styles.itemPressed]}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={styles.itemTitle}>{item.topic.title}</Text>
                      <Text style={styles.meta}>Opened {item.activity.openCount}×</Text>
                    </View>
                    <Text style={styles.itemMeta}>
                      {item.course.code} · {new Date(item.activity.lastOpenedAt).toLocaleDateString()}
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
  flex1: {
    flex: 1,
    gap: 2,
  },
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
  eyebrowSmall: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: colors.mute,
  },
  bodyText: {
    fontSize: DESIGN_TOKENS.typography.bodyMd.fontSize,
    color: colors.body,
    lineHeight: DESIGN_TOKENS.typography.bodyMd.lineHeight,
  },
  meta: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: colors.mute,
  },
  monoCode: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    fontWeight: '600',
    color: colors.linkDeep,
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
  smallOutlineBtn: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.canvas,
  },
  smallOutlineText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.ink,
  },
  joinBox: {
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    paddingTop: DESIGN_TOKENS.spacing.sm,
    gap: DESIGN_TOKENS.spacing.xs,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    paddingHorizontal: DESIGN_TOKENS.spacing.sm,
    paddingVertical: 10,
    fontFamily: 'SpaceMono',
    fontSize: 14,
    color: colors.ink,
  },
  emptyBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    padding: DESIGN_TOKENS.spacing.md,
    gap: DESIGN_TOKENS.spacing.xs,
  },
  emptyTitle: {
    fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
    fontWeight: '600',
    color: colors.ink,
  },
  list: {
    gap: DESIGN_TOKENS.spacing.xs,
  },
  itemCard: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.sm,
    gap: 4,
  },
  itemPressed: {
    backgroundColor: colors.hairlineSoft,
  },
  itemTitle: {
    fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
    fontWeight: '600',
    color: colors.ink,
  },
  itemMeta: {
    fontSize: 12,
    color: colors.body,
  },
});
