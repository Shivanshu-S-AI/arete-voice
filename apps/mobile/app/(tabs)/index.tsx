import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, router } from 'expo-router';
import { DESIGN_TOKENS, type ThemeColors } from '@arete/shared';
import { ThemeToggleButton, useTheme, useThemedStyles } from '@/src/lib/themeContext';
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
  const { colors, isDark } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { width } = useWindowDimensions();
  const isWide = width >= 760;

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

  const pageBg = isDark ? '#0B0D11' : colors.canvas;
  const cardBg = isDark ? '#121419' : colors.canvasElevated;
  const subSurfaceBg = isDark ? '#161920' : colors.canvas;
  const subtleBorder = isDark ? 'rgba(255,255,255,0.08)' : colors.hairline;
  const hairlineSep = isDark ? 'rgba(255,255,255,0.07)' : colors.hairline;
  const headingInk = isDark ? '#F3F4F6' : colors.ink;
  const mutedInk = isDark ? '#8E96A4' : colors.body;
  const monoMute = isDark ? '#7D8594' : colors.mute;

  const featuredTopic = dash?.continueLearning
    ? {
        eyebrow: 'CONTINUE LEARNING',
        courseId: dash.continueLearning.course.id,
        courseCode: dash.continueLearning.course.code,
        topicId: dash.continueLearning.topic.id,
        topicTitle: dash.continueLearning.topic.title,
        description:
          dash.continueLearning.lastDocument?.title
            ? `${dash.continueLearning.subject?.title ?? dash.continueLearning.course.title} · Last viewed: ${dash.continueLearning.lastDocument.title}`
            : dash.continueLearning.subject?.title ?? dash.continueLearning.course.title,
        metaLabel: dash.continueLearning.course.title,
        ctaLabel: 'Resume Topic',
      }
    : dash && dash.recommendations.length > 0
    ? {
        eyebrow: 'RECOMMENDED NEXT',
        courseId: dash.recommendations[0].course.id,
        courseCode: dash.recommendations[0].course.code,
        topicId: dash.recommendations[0].topic.id,
        topicTitle: dash.recommendations[0].topic.title,
        description: dash.recommendations[0].reason,
        metaLabel: `${dash.recommendations[0].objectiveCount} objective${
          dash.recommendations[0].objectiveCount === 1 ? '' : 's'
        }`,
        ctaLabel: 'Start Topic',
      }
    : null;

  const extraRecommendations = dash
    ? dash.continueLearning
      ? dash.recommendations
      : dash.recommendations.slice(1)
    : [];

  const firstCourse = dash?.enrolledCourses[0]?.course ?? null;

  const pointerCursorStyle = Platform.select<ViewStyle>({
    web: { cursor: 'pointer' } as unknown as ViewStyle,
    default: {},
  });

  const monoFont = Platform.select({
    ios: 'Menlo',
    android: 'monospace',
    web: 'JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace',
    default: 'SpaceMono',
  });

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: pageBg }]} edges={['left', 'right', 'top']}>
      {/* Clean Top Navigation Header */}
      <View
        style={[
          styles.topHeader,
          {
            backgroundColor: pageBg,
            borderBottomColor: subtleBorder,
          },
        ]}
      >
        <View style={[styles.topHeaderInner, { paddingHorizontal: isWide ? 28 : 16 }]}>
          <View style={styles.brandRow}>
            <View
              style={[
                styles.brandBadge,
                { backgroundColor: isDark ? '#FFFFFF' : '#171717' },
              ]}
            >
              <Ionicons name="school" size={14} color={isDark ? '#0B0D11' : '#FFFFFF'} />
            </View>
            <Text style={[styles.brandName, { color: headingInk }]}>Arete</Text>
            <Text style={[styles.brandSlash, { color: monoMute }]}>/</Text>
            <Text style={[styles.brandSection, { color: monoMute, fontFamily: monoFont }]}>
              COURSES
            </Text>
          </View>

          <View style={styles.headerRight}>
            <View
              style={[
                styles.healthPill,
                healthQuery.isSuccess
                  ? {
                      borderColor: isDark ? 'rgba(16,185,129,0.35)' : 'rgba(5,150,105,0.28)',
                      backgroundColor: isDark ? 'rgba(16,185,129,0.10)' : 'rgba(16,185,129,0.08)',
                    }
                  : {
                      borderColor: subtleBorder,
                      backgroundColor: subSurfaceBg,
                    },
              ]}
            >
              <Ionicons
                name={healthQuery.isSuccess ? 'checkmark-circle-outline' : 'cloud-offline-outline'}
                size={13}
                color={
                  healthQuery.isSuccess
                    ? isDark
                      ? '#34D399'
                      : '#059669'
                    : mutedInk
                }
              />
              <Text
                style={[
                  styles.healthPillText,
                  {
                    color: healthQuery.isSuccess
                      ? isDark
                        ? '#34D399'
                        : '#059669'
                      : mutedInk,
                  },
                ]}
              >
                {healthQuery.isSuccess ? 'Online' : healthQuery.isLoading ? 'Checking...' : 'Offline'}
              </Text>
            </View>
            <ThemeToggleButton />
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: isWide ? 28 : 16, paddingTop: isWide ? 28 : 20 },
        ]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={dashboardQuery.isRefetching}
            onRefresh={() => {
              void healthQuery.refetch();
              if (actor) void dashboardQuery.refetch();
            }}
            tintColor={headingInk}
          />
        }
      >
        <View style={styles.container}>
          {/* Hero Greeting + Compact Stats Pill + Join Course Action */}
          <View style={[styles.heroRow, !isWide && styles.heroRowCompact]}>
            <View style={styles.heroTextCol}>
              <Text style={[styles.heroTitle, { color: headingInk }]}>
                {actor
                  ? `Hi, ${actor.fullName ? actor.fullName.split(' ')[0] : 'Student'}`
                  : 'Welcome to Arete'}
              </Text>
              <Text style={[styles.heroSubtitle, { color: mutedInk }]}>
                {actor
                  ? activeInstitution
                    ? `${activeInstitution} · Courses and study files`
                    : 'Use a course code to join your class.'
                  : 'Sign in to open your courses and voice tutor.'}
              </Text>
            </View>

            {actor && dash ? (
              <View style={styles.heroActions}>
                <View
                  style={[
                    styles.statsGroup,
                    { backgroundColor: subSurfaceBg, borderColor: subtleBorder },
                  ]}
                >
                  <View style={styles.statSeg}>
                    <Ionicons name="book-outline" size={13} color="#3B82F6" />
                    <Text style={[styles.statText, { color: mutedInk }]}>
                      <Text style={[styles.statNum, { color: headingInk }]}>
                        {dash.enrolledCourses.length}
                      </Text>{' '}
                      course{dash.enrolledCourses.length === 1 ? '' : 's'}
                    </Text>
                  </View>
                  <View style={[styles.statDivider, { backgroundColor: subtleBorder }]} />
                  <View style={styles.statSeg}>
                    <Ionicons name="document-text-outline" size={13} color="#F59E0B" />
                    <Text style={[styles.statText, { color: mutedInk }]}>
                      <Text style={[styles.statNum, { color: headingInk }]}>
                        {dash.supplementaryDocumentCount}
                      </Text>{' '}
                      note{dash.supplementaryDocumentCount === 1 ? '' : 's'}
                    </Text>
                  </View>
                  <View style={[styles.statDivider, { backgroundColor: subtleBorder }]} />
                  <View style={styles.statSeg}>
                    <Ionicons name="chatbubble-outline" size={13} color="#10B981" />
                    <Text style={[styles.statText, { color: mutedInk }]}>
                      <Text style={[styles.statNum, { color: headingInk }]}>
                        {dash.sessionCount}
                      </Text>{' '}
                      talk{dash.sessionCount === 1 ? '' : 's'}
                    </Text>
                  </View>
                </View>

                <Pressable
                  onPress={() => setShowJoinForm((prev) => !prev)}
                  style={({ pressed }) => [
                    styles.joinHeaderBtn,
                    {
                      backgroundColor: subSurfaceBg,
                      borderColor: isDark ? 'rgba(255,255,255,0.14)' : colors.hairline,
                    },
                    pointerCursorStyle,
                    pressed && styles.btnPressed,
                  ]}
                >
                  <Ionicons
                    name={showJoinForm ? 'close' : 'add'}
                    size={15}
                    color={headingInk}
                  />
                  <Text style={[styles.joinHeaderBtnText, { color: headingInk }]}>
                    {showJoinForm ? 'Close' : 'Join Course'}
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>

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

          {/* Expandable Join Course Drawer */}
          {actor && showJoinForm ? (
            <View
              style={[
                styles.bentoCard,
                { backgroundColor: cardBg, borderColor: subtleBorder },
              ]}
            >
              <Text style={[styles.sectionTitle, { color: headingInk }]}>
                Join a course with code
              </Text>
              <Text style={[styles.cardDesc, { color: mutedInk }]}>
                Enter your course enrolment code from your teacher to unlock notes and voice sessions.
              </Text>
              <View style={[styles.joinFormRow, !isWide && styles.joinFormCol]}>
                <TextInput
                  value={joinCode}
                  onChangeText={setJoinCode}
                  placeholder="e.g. DEMO-2026"
                  placeholderTextColor={monoMute}
                  autoCapitalize="characters"
                  style={[
                    styles.input,
                    {
                      backgroundColor: subSurfaceBg,
                      borderColor: subtleBorder,
                      color: headingInk,
                      fontFamily: monoFont,
                    },
                  ]}
                />
                <ActionButton
                  label="Join Course"
                  icon="key-outline"
                  onPress={() => void handleJoinCourse()}
                  loading={joining}
                />
              </View>
            </View>
          ) : null}

          {/* Two-Column Asymmetric Bento Grid */}
          {actor && dash ? (
            <View style={isWide ? styles.bentoGrid : styles.bentoGridMobile}>
              {/* Left Main Column: Recommended Next / Continue + Enrolled Courses */}
              <View style={isWide ? styles.bentoLeftCol : styles.fullWidthCol}>
                {featuredTopic ? (
                  <View
                    style={[
                      styles.bentoCard,
                      { backgroundColor: cardBg, borderColor: subtleBorder },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <View style={styles.eyebrowWithBadge}>
                        <View
                          style={[
                            styles.coralIconCircle,
                            {
                              backgroundColor: 'rgba(242, 85, 77, 0.14)',
                              borderColor: 'rgba(242, 85, 77, 0.35)',
                            },
                          ]}
                        >
                          <Ionicons name="flash" size={12} color="#F2554D" />
                        </View>
                        <Text
                          style={[
                            styles.eyebrowLabel,
                            { color: monoMute, fontFamily: monoFont },
                          ]}
                        >
                          {featuredTopic.eyebrow}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.codeTag,
                          { backgroundColor: subSurfaceBg, borderColor: subtleBorder },
                        ]}
                      >
                        <Text
                          style={[
                            styles.codeTagText,
                            { color: mutedInk, fontFamily: monoFont },
                          ]}
                        >
                          {featuredTopic.courseCode}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.heroCardBody}>
                      <Text style={[styles.featuredTitle, { color: headingInk }]}>
                        {featuredTopic.topicTitle}
                      </Text>
                      <Text style={[styles.cardDesc, { color: mutedInk }]}>
                        {featuredTopic.description}
                      </Text>
                    </View>

                    <View style={[styles.cardDivider, { backgroundColor: hairlineSep }]} />

                    <View style={styles.rowBetween}>
                      <View style={styles.objectivesMetaRow}>
                        <Ionicons name="list-outline" size={14} color="#F59E0B" />
                        <Text
                          style={[
                            styles.objectivesMetaText,
                            { color: mutedInk, fontFamily: monoFont },
                          ]}
                        >
                          {featuredTopic.metaLabel}
                        </Text>
                      </View>

                      <Pressable
                        onPress={() =>
                          router.push(
                            `/courses/${featuredTopic.courseId}/topics/${featuredTopic.topicId}`
                          )
                        }
                        style={({ pressed }) => [
                          styles.ctaButton,
                          {
                            backgroundColor: isDark ? '#FFFFFF' : '#171717',
                          },
                          pointerCursorStyle,
                          pressed && styles.btnPressed,
                        ]}
                      >
                        <Text
                          style={[
                            styles.ctaButtonText,
                            { color: isDark ? '#0B0D11' : '#FFFFFF' },
                          ]}
                        >
                          {featuredTopic.ctaLabel}
                        </Text>
                        <Ionicons
                          name="arrow-forward"
                          size={14}
                          color={isDark ? '#0B0D11' : '#FFFFFF'}
                        />
                      </Pressable>
                    </View>

                    {extraRecommendations.length > 0 ? (
                      <View
                        style={[
                          styles.moreSuggestionsWrap,
                          { borderTopColor: hairlineSep },
                        ]}
                      >
                        {extraRecommendations.slice(0, 3).map((rec) => (
                          <Pressable
                            key={rec.topic.id}
                            onPress={() =>
                              router.push(`/courses/${rec.course.id}/topics/${rec.topic.id}`)
                            }
                            style={({ pressed }) => [
                              styles.miniTopicLink,
                              pointerCursorStyle,
                              pressed && styles.btnPressed,
                            ]}
                          >
                            <Text style={[styles.miniTopicText, { color: mutedInk }]}>
                              <Text style={{ color: '#3B82F6', fontWeight: '600' }}>
                                {rec.course.code}
                              </Text>{' '}
                              · {rec.topic.title}
                            </Text>
                            <Ionicons name="chevron-forward" size={14} color={monoMute} />
                          </Pressable>
                        ))}
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {/* Enrolled Courses Card */}
                <View
                  style={[
                    styles.bentoCard,
                    { backgroundColor: cardBg, borderColor: subtleBorder },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <Text style={[styles.sectionTitle, { color: headingInk }]}>
                      Enrolled Courses
                    </Text>
                    <View
                      style={[
                        styles.activeCountBadge,
                        { backgroundColor: subSurfaceBg, borderColor: subtleBorder },
                      ]}
                    >
                      <Text style={[styles.activeCountText, { color: mutedInk }]}>
                        {dash.enrolledCourses.length} Active
                      </Text>
                    </View>
                  </View>

                  {dash.enrolledCourses.length === 0 ? (
                    <View
                      style={[
                        styles.emptyBox,
                        { borderColor: subtleBorder, backgroundColor: subSurfaceBg },
                      ]}
                    >
                      <Text style={[styles.emptyTitle, { color: headingInk }]}>
                        No enrolled published courses yet
                      </Text>
                      <Text style={[styles.cardDesc, { color: mutedInk }]}>
                        Complete student onboarding or enter an enrolment code to unlock your courses.
                      </Text>
                      <ActionButton
                        label="Open Student Onboarding"
                        onPress={() => router.push('/(auth)/onboarding')}
                      />
                    </View>
                  ) : (
                    <View style={styles.courseList}>
                      {dash.enrolledCourses.map((item) => (
                        <Pressable
                          key={item.course.id}
                          onPress={() => router.push(`/courses/${item.course.id}`)}
                          style={({ pressed }) => [
                            styles.courseItemRow,
                            {
                              backgroundColor: subSurfaceBg,
                              borderColor: subtleBorder,
                            },
                            pointerCursorStyle,
                            pressed && { opacity: 0.85 },
                          ]}
                        >
                          <View
                            style={[
                              styles.courseIconBox,
                              {
                                backgroundColor: 'rgba(59, 130, 246, 0.12)',
                                borderColor: 'rgba(59, 130, 246, 0.25)',
                              },
                            ]}
                          >
                            <Ionicons name="flask-outline" size={18} color="#3B82F6" />
                          </View>

                          <View style={styles.courseItemMain}>
                            <Text style={[styles.courseMetaLine, { color: monoMute }]}>
                              <Text
                                style={[
                                  styles.courseCodeText,
                                  {
                                    color: isDark ? '#60A5FA' : '#2563EB',
                                    fontFamily: monoFont,
                                  },
                                ]}
                              >
                                {item.course.code}
                              </Text>
                              {' · '}
                              {item.publishedSubjectCount} subject
                              {item.publishedSubjectCount === 1 ? '' : 's'}
                              {' · '}
                              {item.publishedMaterialCount} file
                              {item.publishedMaterialCount === 1 ? '' : 's'}
                            </Text>
                            <Text
                              numberOfLines={isWide ? 1 : 2}
                              style={[styles.courseTitleText, { color: headingInk }]}
                            >
                              {item.course.title}
                            </Text>
                          </View>

                          <View style={styles.courseRightMeta}>
                            <View
                              style={[
                                styles.topicCountBadge,
                                {
                                  backgroundColor: 'rgba(59, 130, 246, 0.12)',
                                  borderColor: 'rgba(59, 130, 246, 0.30)',
                                },
                              ]}
                            >
                              <Ionicons
                                name="book-outline"
                                size={12}
                                color={isDark ? '#60A5FA' : '#2563EB'}
                              />
                              <Text
                                style={[
                                  styles.topicCountText,
                                  { color: isDark ? '#60A5FA' : '#2563EB' },
                                ]}
                              >
                                {item.publishedTopicCount} topic
                                {item.publishedTopicCount === 1 ? '' : 's'}
                              </Text>
                            </View>
                            <Ionicons name="chevron-forward" size={16} color={monoMute} />
                          </View>
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>
              </View>

              {/* Right Column: Recent Activity Card */}
              <View style={isWide ? styles.bentoRightCol : styles.fullWidthCol}>
                <View
                  style={[
                    styles.bentoCard,
                    { backgroundColor: cardBg, borderColor: subtleBorder },
                  ]}
                >
                  <View style={styles.rowBetweenTop}>
                    <View style={styles.flex1}>
                      <Text
                        style={[
                          styles.eyebrowLabel,
                          { color: monoMute, fontFamily: monoFont },
                        ]}
                      >
                        RECENT ACTIVITY
                      </Text>
                      <Text
                        style={[
                          styles.sectionTitle,
                          { color: headingInk, marginTop: 4 },
                        ]}
                      >
                        Recently Accessed Topics
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.historyIconCircle,
                        { backgroundColor: subSurfaceBg, borderColor: subtleBorder },
                      ]}
                    >
                      <Ionicons name="time-outline" size={16} color={mutedInk} />
                    </View>
                  </View>

                  {dash.recentActivity.length === 0 ? (
                    <Text style={[styles.cardDesc, { color: mutedInk, marginTop: 6 }]}>
                      Open any topic from an enrolled course to record your learning activity here.
                    </Text>
                  ) : (
                    <View style={styles.activityList}>
                      {dash.recentActivity.slice(0, 4).map((item) => (
                        <Pressable
                          key={item.activity.id}
                          onPress={() =>
                            router.push(`/courses/${item.course.id}/topics/${item.topic.id}`)
                          }
                          style={({ pressed }) => [
                            styles.activityRow,
                            {
                              backgroundColor: subSurfaceBg,
                              borderColor: subtleBorder,
                            },
                            pointerCursorStyle,
                            pressed && { opacity: 0.85 },
                          ]}
                        >
                          <View style={styles.rowBetween}>
                            <Text
                              numberOfLines={1}
                              style={[styles.activityTitle, { color: headingInk }]}
                            >
                              {item.topic.title}
                            </Text>
                            <Text style={[styles.activityCount, { color: monoMute }]}>
                              {item.activity.openCount}×
                            </Text>
                          </View>
                          <Text style={[styles.activityMeta, { color: mutedInk }]}>
                            {item.course.code} ·{' '}
                            {new Date(item.activity.lastOpenedAt).toLocaleDateString()}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  )}

                  {firstCourse ? (
                    <>
                      <View style={[styles.cardDivider, { backgroundColor: hairlineSep }]} />
                      <Pressable
                        onPress={() => router.push(`/courses/${firstCourse.id}`)}
                        style={({ pressed }) => [
                          styles.browseLinkRow,
                          pointerCursorStyle,
                          pressed && { opacity: 0.75 },
                        ]}
                      >
                        <Text style={[styles.browseLinkText, { color: headingInk }]}>
                          Browse {firstCourse.code} syllabus
                        </Text>
                        <Ionicons name="arrow-forward" size={14} color={mutedInk} />
                      </Pressable>
                    </>
                  ) : null}
                </View>
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
    },
    topHeader: {
      borderBottomWidth: 1,
      alignItems: 'center',
    },
    topHeaderInner: {
      width: '100%',
      maxWidth: 1020,
      height: 54,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    brandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    brandBadge: {
      width: 26,
      height: 26,
      borderRadius: 7,
      alignItems: 'center',
      justifyContent: 'center',
    },
    brandName: {
      fontSize: 15,
      fontWeight: '600',
      letterSpacing: -0.2,
    },
    brandSlash: {
      fontSize: 14,
      fontWeight: '400',
    },
    brandSection: {
      fontSize: 11,
      fontWeight: '500',
      letterSpacing: 0.6,
    },
    headerRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    healthPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 9999,
      borderWidth: 1,
    },
    healthPillText: {
      fontSize: 12,
      fontWeight: '500',
    },
    scrollContent: {
      paddingBottom: 48,
      alignItems: 'center',
    },
    container: {
      width: '100%',
      maxWidth: 1020,
      gap: 20,
    },
    heroRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      gap: 16,
      flexWrap: 'wrap',
    },
    heroRowCompact: {
      flexDirection: 'column',
      alignItems: 'stretch',
    },
    heroTextCol: {
      flex: 1,
      minWidth: 220,
      gap: 4,
    },
    heroTitle: {
      fontSize: 30,
      fontWeight: '700',
      lineHeight: 36,
      letterSpacing: -0.9,
    },
    heroSubtitle: {
      fontSize: 13.5,
      lineHeight: 20,
    },
    heroActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flexWrap: 'wrap',
    },
    statsGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: 10,
      borderWidth: 1,
      paddingHorizontal: 12,
      height: 38,
      gap: 10,
    },
    statSeg: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    statDivider: {
      width: 1,
      height: 14,
    },
    statText: {
      fontSize: 12.5,
      fontWeight: '400',
    },
    statNum: {
      fontWeight: '600',
    },
    joinHeaderBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      height: 38,
      paddingHorizontal: 14,
      borderRadius: 10,
      borderWidth: 1,
    },
    joinHeaderBtnText: {
      fontSize: 13,
      fontWeight: '500',
    },
    btnPressed: {
      opacity: 0.85,
      transform: [{ scale: 0.98 }],
    },
    bentoGrid: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 20,
    },
    bentoGridMobile: {
      flexDirection: 'column',
      gap: 16,
    },
    bentoLeftCol: {
      flex: 1.65,
      minWidth: 0,
      gap: 20,
    },
    bentoRightCol: {
      flex: 1,
      minWidth: 280,
      gap: 20,
    },
    fullWidthCol: {
      width: '100%',
      gap: 16,
    },
    bentoCard: {
      borderRadius: 16,
      borderWidth: 1,
      padding: 20,
      gap: 14,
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
      gap: 12,
    },
    flex1: {
      flex: 1,
      minWidth: 0,
    },
    eyebrowWithBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    coralIconCircle: {
      width: 24,
      height: 24,
      borderRadius: 9999,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    eyebrowLabel: {
      fontSize: 11,
      fontWeight: '500',
      letterSpacing: 0.7,
    },
    codeTag: {
      borderRadius: 7,
      borderWidth: 1,
      paddingHorizontal: 9,
      paddingVertical: 4,
    },
    codeTagText: {
      fontSize: 11,
      fontWeight: '500',
    },
    heroCardBody: {
      gap: 6,
      paddingTop: 2,
    },
    featuredTitle: {
      fontSize: 19,
      fontWeight: '600',
      letterSpacing: -0.35,
      lineHeight: 26,
    },
    cardDesc: {
      fontSize: 13.5,
      lineHeight: 20,
    },
    cardDivider: {
      height: 1,
      width: '100%',
      marginVertical: 2,
    },
    objectivesMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
    },
    objectivesMetaText: {
      fontSize: 12,
      fontWeight: '500',
    },
    ctaButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 10,
    },
    ctaButtonText: {
      fontSize: 13.5,
      fontWeight: '600',
    },
    moreSuggestionsWrap: {
      borderTopWidth: 1,
      paddingTop: 10,
      gap: 6,
    },
    miniTopicLink: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 4,
    },
    miniTopicText: {
      fontSize: 12.5,
      flex: 1,
    },
    sectionTitle: {
      fontSize: 16,
      fontWeight: '600',
      letterSpacing: -0.25,
    },
    activeCountBadge: {
      borderRadius: 9999,
      borderWidth: 1,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    activeCountText: {
      fontSize: 11.5,
      fontWeight: '500',
    },
    courseList: {
      gap: 10,
    },
    courseItemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      padding: 14,
      borderRadius: 12,
      borderWidth: 1,
    },
    courseIconBox: {
      width: 40,
      height: 40,
      borderRadius: 10,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    courseItemMain: {
      flex: 1,
      minWidth: 0,
      gap: 3,
    },
    courseMetaLine: {
      fontSize: 12,
    },
    courseCodeText: {
      fontSize: 12,
      fontWeight: '600',
    },
    courseTitleText: {
      fontSize: 14.5,
      fontWeight: '600',
      letterSpacing: -0.2,
    },
    courseRightMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    topicCountBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderRadius: 8,
      borderWidth: 1,
      paddingHorizontal: 9,
      paddingVertical: 5,
    },
    topicCountText: {
      fontSize: 12,
      fontWeight: '500',
    },
    historyIconCircle: {
      width: 34,
      height: 34,
      borderRadius: 9999,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    activityList: {
      gap: 8,
      marginTop: 4,
    },
    activityRow: {
      borderRadius: 10,
      borderWidth: 1,
      padding: 12,
      gap: 4,
    },
    activityTitle: {
      fontSize: 13.5,
      fontWeight: '600',
      flex: 1,
    },
    activityCount: {
      fontSize: 11.5,
      fontWeight: '500',
    },
    activityMeta: {
      fontSize: 12,
    },
    browseLinkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 2,
    },
    browseLinkText: {
      fontSize: 13.5,
      fontWeight: '500',
    },
    joinFormRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    joinFormCol: {
      flexDirection: 'column',
      alignItems: 'stretch',
    },
    input: {
      flex: 1,
      borderWidth: 1,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
      fontSize: 14,
      minHeight: 42,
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
    emptyBox: {
      borderWidth: 1,
      borderStyle: 'dashed',
      borderRadius: 12,
      padding: 16,
      gap: 10,
    },
    emptyTitle: {
      fontSize: 14,
      fontWeight: '600',
    },
  });
