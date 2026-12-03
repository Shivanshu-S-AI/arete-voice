import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, router } from 'expo-router';
import { DESIGN_TOKENS, type ThemeColors } from '@arete/shared';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';
import { useResponsiveLayout } from '@/src/lib/responsive';
import { useStudentSurface } from '@/src/lib/studentSurface';
import { StudentTopBar } from '@/src/components/StudentTopBar';
import { StatusPill } from '@/src/components/StatusPill';
import { ActionButton, HairlineCard, LoadingCard, StateNoticeCard } from '@/src/components/ui';
import {
  fetchStudentDashboard,
  MobileApiError,
  redeemEnrollmentCode,
} from '@/src/lib/api';
import { useAuth } from '@/src/lib/authContext';

export default function StudentDashboardScreen() {
  const { colors } = useTheme();
  const surface = useStudentSurface();
  const styles = useThemedStyles(createStyles);
  const {
    isMobile,
    isTablet,
    isDesktop,
    isFullDesktop,
    pagePaddingX,
    pagePaddingTop,
  } = useResponsiveLayout();
  const isWide = !isMobile;
  const containerMaxWidth = isFullDesktop ? 1320 : 1120;

  const { actor, loading: authLoading, supabaseConfigured, refreshSessionActor } = useAuth();
  const queryClient = useQueryClient();

  const [showJoinForm, setShowJoinForm] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinFeedback, setJoinFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(
    null
  );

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

  const {
    isDark,
    pageBg,
    cardBg,
    itemBg: subSurfaceBg,
    subtleBorder,
    hairlineSep,
    headingInk,
    mutedInk,
    monoMute,
    monoFont,
    pointerCursor: pointerCursorStyle,
  } = surface;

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

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: pageBg }]} edges={['left', 'right', 'top']}>
      <StudentTopBar section="COURSES" maxWidth={containerMaxWidth} />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: pagePaddingX,
            paddingTop: pagePaddingTop,
            paddingBottom: isDesktop ? 56 : 48,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={dashboardQuery.isRefetching}
            onRefresh={() => {
              void queryClient.invalidateQueries({ queryKey: ['ai-health'] });
              if (actor) void dashboardQuery.refetch();
            }}
            tintColor={headingInk}
          />
        }
      >
        <View style={[styles.container, { maxWidth: containerMaxWidth }, isDesktop && styles.containerDesktop]}>
          {/* Hero Greeting + Compact Stats Pill + Join Course Action */}
          <View style={[styles.heroRow, isMobile && styles.heroRowCompact]}>
            <View style={styles.heroTextCol}>
              <Text style={[styles.heroTitle, isDesktop && styles.heroTitleDesktop, { color: headingInk }]}>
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

          {/* Responsive Adaptive Composition:
              - Mobile (<768): single-column stack
              - Tablet (768–1023): featured hero full width + 2-column row (Enrolled Courses | Recent Activity)
              - Desktop (>=1024): asymmetric 2-column workspace (Main column | Recent Activity right rail) */}
          {actor && dash ? (() => {
            const cardPadStyle = isDesktop ? styles.bentoCardDesktop : undefined;
            const useTwoColCourses = isFullDesktop && dash.enrolledCourses.length >= 2;

            const featuredCard = featuredTopic ? (
              <View
                style={[
                  styles.bentoCard,
                  cardPadStyle,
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
                  <Text
                    style={[
                      styles.featuredTitle,
                      isDesktop && styles.featuredTitleDesktop,
                      { color: headingInk },
                    ]}
                  >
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
            ) : null;

            const enrolledCard = (
              <View
                style={[
                  styles.bentoCard,
                  cardPadStyle,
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
                  <View
                    style={[
                      styles.courseList,
                      useTwoColCourses && styles.courseListGrid,
                    ]}
                  >
                    {dash.enrolledCourses.map((item) => (
                      <Pressable
                        key={item.course.id}
                        onPress={() => router.push(`/courses/${item.course.id}`)}
                        style={({ pressed }) => [
                          styles.courseItemRow,
                          useTwoColCourses && styles.courseItemGridCard,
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
                            numberOfLines={isDesktop ? 1 : 2}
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
            );

            const recentActivityCard = (
              <View
                style={[
                  styles.bentoCard,
                  cardPadStyle,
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
            );

            if (isTablet) {
              return (
                <View style={styles.tabletStack}>
                  {featuredCard}
                  <View style={styles.tabletTwoCol}>
                    <View style={styles.tabletLeftCol}>{enrolledCard}</View>
                    <View style={styles.tabletRightCol}>{recentActivityCard}</View>
                  </View>
                </View>
              );
            }

            if (isDesktop) {
              return (
                <View style={styles.bentoGridDesktop}>
                  <View style={styles.bentoLeftColDesktop}>
                    {featuredCard}
                    {enrolledCard}
                  </View>
                  <View
                    style={[
                      styles.bentoRightRailDesktop,
                      { width: isFullDesktop ? 380 : 312 },
                    ]}
                  >
                    {recentActivityCard}
                  </View>
                </View>
              );
            }

            return (
              <View style={styles.bentoGridMobile}>
                {featuredCard}
                {enrolledCard}
                {recentActivityCard}
              </View>
            );
          })() : null}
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
    scrollContent: {
      paddingBottom: 48,
      alignItems: 'center',
    },
    container: {
      width: '100%',
      gap: 20,
    },
    containerDesktop: {
      gap: 26,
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
    heroTitleDesktop: {
      fontSize: 34,
      lineHeight: 40,
      letterSpacing: -1.05,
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
    bentoGridDesktop: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 24,
    },
    bentoLeftColDesktop: {
      flex: 1,
      minWidth: 0,
      gap: 24,
    },
    bentoRightRailDesktop: {
      flexShrink: 0,
      gap: 24,
    },
    tabletStack: {
      gap: 20,
    },
    tabletTwoCol: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 20,
    },
    tabletLeftCol: {
      flex: 1.2,
      minWidth: 0,
    },
    tabletRightCol: {
      flex: 1,
      minWidth: 0,
    },
    bentoGridMobile: {
      flexDirection: 'column',
      gap: 16,
    },
    bentoCard: {
      borderRadius: 16,
      borderWidth: 1,
      padding: 20,
      gap: 14,
    },
    bentoCardDesktop: {
      padding: 24,
      gap: 16,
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
    featuredTitleDesktop: {
      fontSize: 22,
      lineHeight: 29,
      letterSpacing: -0.5,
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
    courseListGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
    },
    courseItemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      padding: 14,
      borderRadius: 12,
      borderWidth: 1,
    },
    courseItemGridCard: {
      flexBasis: '48%',
      flexGrow: 1,
      minWidth: 280,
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
