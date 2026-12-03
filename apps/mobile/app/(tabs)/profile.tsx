import React, { useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  Modal,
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
import { router } from 'expo-router';
import {
  type EnrolledCourseSummary,
  type LanguagePreference,
  type MembershipStatus,
  type UserRole,
} from '@arete/shared';
import { StudentTopBar } from '@/src/components/StudentTopBar';
import {
  ActionButton,
  LoadingCard,
  StateNoticeCard,
} from '@/src/components/ui';
import { fetchStudentProfile, updateStudentProfile } from '@/src/lib/api';
import { useAuth } from '@/src/lib/authContext';
import { useResponsiveLayout } from '@/src/lib/responsive';
import { useStudentSurface } from '@/src/lib/studentSurface';
import { useTheme } from '@/src/lib/themeContext';

const LANGUAGES: Array<{ code: LanguagePreference; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'hi-en', label: 'Hinglish' },
];

const LANGUAGE_LABELS: Record<LanguagePreference, string> = {
  en: 'English',
  hi: 'Hindi',
  'hi-en': 'Hinglish',
};

const ROLE_LABELS: Record<UserRole, string> = {
  student: 'Student',
  faculty: 'Faculty',
  institution_admin: 'Institution Admin',
};

function getInitials(name: string | null | undefined, email: string | null | undefined): string {
  const clean = (name ?? '').trim();
  if (clean) {
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  }
  return (email ?? 'ST').slice(0, 2).toUpperCase();
}

function formatMembershipStatus(status: MembershipStatus): string | null {
  if (status === 'invited') return 'Invited';
  if (status === 'suspended') return 'Suspended';
  return null;
}

interface InstitutionGroup {
  key: string;
  institutionId: string | null;
  name: string;
  code: string | null;
  roleLabel: string;
  statusNote: string | null;
  courses: EnrolledCourseSummary[];
}

export default function ProfileScreen() {
  const { colors } = useTheme();
  const surface = useStudentSurface();
  const { isDesktop, isFullDesktop, pagePaddingX, pagePaddingTop } = useResponsiveLayout();
  const containerMaxWidth = isDesktop ? (isFullDesktop ? 1180 : 1040) : 740;

  const { actor, loading: authLoading, signOut, refreshSessionActor } = useAuth();
  const queryClient = useQueryClient();

  const profileQuery = useQuery({
    queryKey: ['student-profile', actor?.userId],
    queryFn: fetchStudentProfile,
    enabled: Boolean(actor),
  });

  // Page feedback & interactive modals/accordions
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftLanguage, setDraftLanguage] = useState<LanguagePreference>('en');
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [expandedInstitutions, setExpandedInstitutions] = useState<Record<string, boolean>>({});
  const [expandedCourses, setExpandedCourses] = useState<Record<string, boolean>>({});

  const profileData = profileQuery.data;

  // Keep draft inputs synced only while the modal is closed
  useEffect(() => {
    if (!editModalOpen && profileData?.profile) {
      setDraftName(profileData.profile.fullName ?? '');
      setDraftLanguage(profileData.profile.preferredLanguage ?? 'en');
    }
  }, [editModalOpen, profileData]);

  const currentFullName = profileData?.profile.fullName ?? actor?.fullName ?? null;
  const currentLanguage = profileData?.profile.preferredLanguage ?? 'en';
  const currentEmail = profileData?.profile.email ?? actor?.email ?? '';
  const primaryRole: UserRole =
    profileData?.memberships[0]?.membership.role ?? actor?.role ?? 'student';

  // Group enrolled courses under each institution membership cleanly (supporting multiple institutions & ungrouped courses)
  const institutionGroups = useMemo<InstitutionGroup[]>(() => {
    if (!profileData) return [];
    const grouped = new Map<string, InstitutionGroup>();

    for (const entry of profileData.memberships) {
      const instId = entry.institution?.id ?? entry.membership.institutionId;
      const key = instId || entry.membership.id;
      grouped.set(key, {
        key,
        institutionId: instId ?? null,
        name: entry.institution?.name ?? 'Institution',
        code: entry.institution?.code ?? null,
        roleLabel: ROLE_LABELS[entry.membership.role] ?? entry.membership.role,
        statusNote: formatMembershipStatus(entry.membership.status),
        courses: [],
      });
    }

    const ungroupedCourses: EnrolledCourseSummary[] = [];
    for (const courseSummary of profileData.enrolledCourses) {
      const instId = courseSummary.institution?.id ?? courseSummary.course.institutionId;
      const existing = instId ? grouped.get(instId) : undefined;
      if (existing) {
        existing.courses.push(courseSummary);
      } else if (courseSummary.institution) {
        const createdKey = courseSummary.institution.id;
        const createdGroup: InstitutionGroup = {
          key: createdKey,
          institutionId: courseSummary.institution.id,
          name: courseSummary.institution.name,
          code: courseSummary.institution.code,
          roleLabel: ROLE_LABELS[primaryRole] ?? 'Student',
          statusNote: null,
          courses: [courseSummary],
        };
        grouped.set(createdKey, createdGroup);
      } else {
        ungroupedCourses.push(courseSummary);
      }
    }

    const result = Array.from(grouped.values());
    if (ungroupedCourses.length > 0) {
      result.push({
        key: 'other-courses',
        institutionId: null,
        name: 'Other Enrolled Courses',
        code: null,
        roleLabel: ROLE_LABELS[primaryRole] ?? 'Student',
        statusNote: null,
        courses: ungroupedCourses,
      });
    }
    return result;
  }, [profileData, primaryRole]);

  function openEditModal() {
    setModalError(null);
    setDraftName(currentFullName ?? '');
    setDraftLanguage(currentLanguage);
    setEditModalOpen(true);
  }

  function closeEditModal() {
    if (saving) return;
    setModalError(null);
    setEditModalOpen(false);
  }

  async function handleSaveProfile() {
    setModalError(null);
    setFeedback(null);
    setSaving(true);
    try {
      await updateStudentProfile({
        fullName: draftName.trim() || null,
        preferredLanguage: draftLanguage,
      });
      await refreshSessionActor();
      await queryClient.invalidateQueries({ queryKey: ['student-profile'] });
      await queryClient.invalidateQueries({ queryKey: ['student-dashboard'] });
      setEditModalOpen(false);
      setFeedback({ tone: 'ok', text: 'Profile updated.' });
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSaving(false);
    }
  }

  function toggleInstitution(key: string) {
    setExpandedInstitutions((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function toggleCourse(courseId: string) {
    setExpandedCourses((prev) => ({ ...prev, [courseId]: !prev[courseId] }));
  }

  const interactiveBlue = surface.tones.info.text;
  const initials = getInitials(currentFullName, currentEmail);
  const totalInstitutions = institutionGroups.filter((g) => g.institutionId !== null).length;
  const totalCourses = profileData?.enrolledCourses.length ?? 0;

  const institutionCountSummary = [
    totalInstitutions > 0
      ? `${totalInstitutions} ${totalInstitutions === 1 ? 'institution' : 'institutions'}`
      : null,
    `${totalCourses} ${totalCourses === 1 ? 'course' : 'courses'}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: surface.pageBg }]}
      edges={['left', 'right', 'top']}
    >
      {/* Existing top navigation & theme toggle; redundant Online badge omitted on Profile */}
      <StudentTopBar
        section="PROFILE"
        showOnlineStatus={false}
        maxWidth={containerMaxWidth}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: pagePaddingX,
            paddingTop: pagePaddingTop,
            paddingBottom: isDesktop ? 64 : 56,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={profileQuery.isRefetching}
            onRefresh={() => {
              if (actor) void profileQuery.refetch();
            }}
            tintColor={surface.headingInk}
          />
        }
      >
        <View style={[styles.container, { maxWidth: containerMaxWidth }]}>
          {/* A. Page Header */}
          <View style={styles.pageHeader}>
            <Text
              style={[
                styles.pageTitle,
                isDesktop && styles.pageTitleDesktop,
                { color: surface.headingInk },
              ]}
            >
              Your Profile
            </Text>
            <Text style={[styles.pageSubtitle, { color: surface.mutedInk }]}>
              Manage your personal information and learning preferences.
            </Text>
          </View>

          {authLoading || (actor && profileQuery.isLoading) ? (
            <LoadingCard label="Loading profile..." />
          ) : null}

          {!authLoading && !actor ? (
            <View
              style={[
                styles.sectionBlock,
                { borderTopColor: surface.hairlineSep },
              ]}
            >
              <Text style={[styles.sectionTitle, { color: surface.headingInk }]}>
                Sign in required
              </Text>
              <Text style={[styles.bodyText, { color: surface.mutedInk }]}>
                Sign in with your student account to view your profile, courses, and personal notes.
              </Text>
              <ActionButton
                label="Sign In or Create Account"
                icon="log-in-outline"
                onPress={() => router.push('/(auth)/sign-in')}
              />
            </View>
          ) : null}

          {actor && profileQuery.isError ? (
            <StateNoticeCard
              title="Unable to load profile"
              tone="error"
              message={(profileQuery.error as Error).message}
              actionLabel="Retry"
              onAction={() => void profileQuery.refetch()}
            />
          ) : null}

          {feedback ? (
            <View
              style={[
                styles.inlineNotice,
                {
                  backgroundColor:
                    feedback.tone === 'ok' ? surface.tones.success.bg : surface.tones.danger.bg,
                  borderColor:
                    feedback.tone === 'ok'
                      ? surface.tones.success.border
                      : surface.tones.danger.border,
                },
              ]}
            >
              <Ionicons
                name={feedback.tone === 'ok' ? 'checkmark-circle-outline' : 'alert-circle-outline'}
                size={16}
                color={
                  feedback.tone === 'ok'
                    ? surface.tones.success.text
                    : surface.tones.danger.text
                }
              />
              <Text
                style={[
                  styles.inlineNoticeText,
                  {
                    color:
                      feedback.tone === 'ok'
                        ? surface.tones.success.text
                        : surface.tones.danger.text,
                  },
                ]}
              >
                {feedback.text}
              </Text>
              <Pressable
                onPress={() => setFeedback(null)}
                accessibilityRole="button"
                accessibilityLabel="Dismiss notice"
                style={surface.pointerCursor}
              >
                <Ionicons
                  name="close"
                  size={15}
                  color={
                    feedback.tone === 'ok'
                      ? surface.tones.success.text
                      : surface.tones.danger.text
                  }
                />
              </Pressable>
            </View>
          ) : null}

          {actor ? (
            <View style={isDesktop ? styles.desktopGrid : styles.mobileStack}>
              {/* Left Column on Desktop: Identity + Personal Information grouped cohesively */}
              <View
                style={
                  isDesktop
                    ? [
                        styles.desktopLeftPanel,
                        {
                          width: isFullDesktop ? 420 : 360,
                          backgroundColor: surface.cardBg,
                          borderColor: surface.subtleBorder,
                        },
                      ]
                    : styles.mobileStack
                }
              >
              {/* B. Profile Identity */}
              <View
                style={[
                  isDesktop ? styles.identitySectionDesktop : styles.identitySection,
                  !isDesktop && { borderTopColor: surface.hairlineSep },
                ]}
              >
                <View style={styles.identityLeft}>
                  <View
                    style={[
                      styles.avatarCircle,
                      {
                        backgroundColor: surface.tones.info.bg,
                        borderColor: surface.tones.info.border,
                      },
                    ]}
                  >
                    <Text style={[styles.avatarText, { color: surface.tones.info.text }]}>
                      {initials}
                    </Text>
                  </View>
                  <View style={styles.identityTextCol}>
                    <Text
                      numberOfLines={1}
                      style={[styles.identityName, { color: surface.headingInk }]}
                    >
                      {currentFullName || 'Student'}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[styles.identityEmail, { color: surface.mutedInk }]}
                    >
                      {currentEmail}
                    </Text>
                  </View>
                </View>

                <View style={styles.actionsWrap}>
                  <Pressable
                    onPress={() => setActionsMenuOpen((prev) => !prev)}
                    accessibilityRole="button"
                    accessibilityLabel="Account actions"
                    accessibilityState={{ expanded: actionsMenuOpen }}
                    style={({ pressed }) => [
                      styles.iconActionBtn,
                      {
                        backgroundColor: surface.itemBg,
                        borderColor: surface.subtleBorder,
                      },
                      surface.pointerCursor,
                      pressed && styles.pressedFade,
                    ]}
                  >
                    <Ionicons name="ellipsis-horizontal" size={16} color={surface.mutedInk} />
                  </Pressable>
                </View>
              </View>

              {/* C. Personal Information (Read-only summary + Edit Profile modal trigger) */}
              {profileData ? (
                  <View
                    style={[
                      styles.sectionBlock,
                      { borderTopColor: surface.hairlineSep },
                    ]}
                  >
                    <View style={styles.sectionHeaderRow}>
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
                            name="person-outline"
                            size={15}
                            color={surface.tones.info.text}
                          />
                        </View>
                        <Text style={[styles.sectionTitle, { color: surface.headingInk }]}>
                          Personal Information
                        </Text>
                      </View>
                      <Pressable
                        onPress={openEditModal}
                        accessibilityRole="button"
                        accessibilityLabel="Edit Profile"
                        style={({ pressed }) => [
                          styles.iconActionBtn,
                          {
                            backgroundColor: surface.tones.info.bg,
                            borderColor: surface.tones.info.border,
                          },
                          surface.pointerCursor,
                          pressed && styles.pressedFade,
                        ]}
                      >
                        <Ionicons name="create-outline" size={16} color={interactiveBlue} />
                      </Pressable>
                    </View>

                    <View style={styles.summaryList}>
                      <View
                        style={[
                          styles.summaryRow,
                          { borderBottomColor: surface.hairlineSep },
                        ]}
                      >
                        <View style={styles.rowIconLabel}>
                          <Ionicons
                            name="person-circle-outline"
                            size={16}
                            color={surface.tones.info.text}
                          />
                          <Text style={[styles.summaryLabel, { color: surface.mutedInk }]}>
                            Full name
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.summaryValue,
                            {
                              color: currentFullName ? surface.headingInk : surface.monoMute,
                            },
                          ]}
                        >
                          {currentFullName || 'Not set'}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.summaryRow,
                          { borderBottomColor: surface.hairlineSep },
                        ]}
                      >
                        <View style={styles.rowIconLabel}>
                          <Ionicons
                            name="language-outline"
                            size={16}
                            color={surface.tones.warning.text}
                          />
                          <Text style={[styles.summaryLabel, { color: surface.mutedInk }]}>
                            Preferred voice language
                          </Text>
                        </View>
                        <Text style={[styles.summaryValue, { color: surface.headingInk }]}>
                          {LANGUAGE_LABELS[currentLanguage] ?? currentLanguage}
                        </Text>
                      </View>

                      <View style={styles.summaryRowLast}>
                        <View style={styles.rowIconLabel}>
                          <Ionicons
                            name="shield-checkmark-outline"
                            size={16}
                            color={surface.tones.success.text}
                          />
                          <Text style={[styles.summaryLabel, { color: surface.mutedInk }]}>
                            Account role
                          </Text>
                        </View>
                        <Text style={[styles.summaryValue, { color: surface.headingInk }]}>
                          {ROLE_LABELS[primaryRole] ?? primaryRole}
                        </Text>
                      </View>
                    </View>
                  </View>
              ) : null}
              </View>

              {/* Right Column on Desktop: Institution & Courses + Course-specific Personal Notes */}
              {profileData ? (
                <View
                  style={
                    isDesktop
                      ? [
                          styles.desktopRightPanel,
                          {
                            backgroundColor: surface.cardBg,
                            borderColor: surface.subtleBorder,
                          },
                        ]
                      : styles.fullWidthCol
                  }
                >
                  <View
                    style={[
                      isDesktop ? styles.sectionBlockDesktop : styles.sectionBlock,
                      !isDesktop && { borderTopColor: surface.hairlineSep },
                    ]}
                  >
                    <View style={styles.sectionHeaderRow}>
                      <View style={styles.sectionTitleCluster}>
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
                            name="school-outline"
                            size={15}
                            color={surface.tones.success.text}
                          />
                        </View>
                        <Text style={[styles.sectionTitle, { color: surface.headingInk }]}>
                          Institution &amp; Courses
                        </Text>
                        <Text style={[styles.countHint, { color: surface.monoMute }]}>
                          {institutionCountSummary}
                        </Text>
                      </View>

                      <Pressable
                        onPress={() => router.push('/(auth)/onboarding')}
                        accessibilityRole="button"
                        accessibilityLabel="Join Course"
                        style={({ pressed }) => [
                          styles.iconActionBtn,
                          {
                            backgroundColor: surface.tones.success.bg,
                            borderColor: surface.tones.success.border,
                          },
                          surface.pointerCursor,
                          pressed && styles.pressedFade,
                        ]}
                      >
                        <Ionicons name="add" size={18} color={surface.tones.success.text} />
                      </Pressable>
                    </View>

                    {institutionGroups.length === 0 ? (
                      <Text style={[styles.bodyText, { color: surface.mutedInk }]}>
                        No institutions or courses joined yet. Use Join Course to enter an
                        enrolment code.
                      </Text>
                    ) : (
                      <View style={styles.accordionGroup}>
                        {institutionGroups.map((group, idx) => {
                          const isExpanded = Boolean(expandedInstitutions[group.key]);
                          const isLastInst = idx === institutionGroups.length - 1;
                          return (
                            <View
                              key={group.key}
                              style={[
                                styles.institutionItem,
                                !isLastInst && {
                                  borderBottomWidth: 1,
                                  borderBottomColor: surface.hairlineSep,
                                },
                              ]}
                            >
                              <Pressable
                                onPress={() => toggleInstitution(group.key)}
                                accessibilityRole="button"
                                accessibilityLabel={`${group.name}, ${group.roleLabel}`}
                                accessibilityState={{ expanded: isExpanded }}
                                style={({ pressed }) => [
                                  styles.institutionTrigger,
                                  surface.pointerCursor,
                                  pressed && styles.pressedFade,
                                ]}
                              >
                                <View
                                  style={[
                                    styles.rowBadgeIcon,
                                    {
                                      backgroundColor: surface.tones.success.bg,
                                      borderColor: surface.tones.success.border,
                                    },
                                  ]}
                                >
                                  <Ionicons
                                    name="business-outline"
                                    size={15}
                                    color={surface.tones.success.text}
                                  />
                                </View>
                                <View style={styles.institutionTriggerMain}>
                                  <Text
                                    style={[styles.institutionName, { color: surface.headingInk }]}
                                  >
                                    {group.name}
                                  </Text>
                                  <View style={styles.institutionMetaRow}>
                                    <Text style={[styles.metaMuted, { color: surface.mutedInk }]}>
                                      {group.roleLabel}
                                    </Text>
                                    {group.code ? (
                                      <>
                                        <Text style={[styles.metaDot, { color: surface.monoMute }]}>
                                          ·
                                        </Text>
                                        <Text
                                          style={[
                                            styles.metaMono,
                                            { color: surface.monoMute, fontFamily: surface.monoFont },
                                          ]}
                                        >
                                          {group.code}
                                        </Text>
                                      </>
                                    ) : null}
                                    <Text style={[styles.metaDot, { color: surface.monoMute }]}>
                                      ·
                                    </Text>
                                    <Text style={[styles.metaMuted, { color: surface.mutedInk }]}>
                                      {group.courses.length}{' '}
                                      {group.courses.length === 1 ? 'course' : 'courses'}
                                    </Text>
                                    {group.statusNote ? (
                                      <>
                                        <Text style={[styles.metaDot, { color: surface.monoMute }]}>
                                          ·
                                        </Text>
                                        <Text
                                          style={[
                                            styles.metaMuted,
                                            { color: surface.tones.warning.text },
                                          ]}
                                        >
                                          {group.statusNote}
                                        </Text>
                                      </>
                                    ) : null}
                                  </View>
                                </View>

                                <Ionicons
                                  name={isExpanded ? 'chevron-up' : 'chevron-down'}
                                  size={16}
                                  color={surface.monoMute}
                                />
                              </Pressable>

                              {isExpanded ? (
                                <View
                                  style={[
                                    styles.institutionBody,
                                    { borderLeftColor: surface.subtleBorder },
                                  ]}
                                >
                                  {group.courses.length === 0 ? (
                                    <Text style={[styles.emptyInline, { color: surface.mutedInk }]}>
                                      No enrolled courses under this institution yet.
                                    </Text>
                                  ) : (
                                    group.courses.map((ec, cIdx) => {
                                      const courseExpanded = Boolean(expandedCourses[ec.course.id]);
                                      const isLastCourse = cIdx === group.courses.length - 1;
                                      const noteCount = ec.supplementaryDocumentCount;
                                      const courseMetaParts = [
                                        `${ec.publishedSubjectCount} ${
                                          ec.publishedSubjectCount === 1 ? 'subject' : 'subjects'
                                        }`,
                                        `${ec.publishedTopicCount} ${
                                          ec.publishedTopicCount === 1 ? 'topic' : 'topics'
                                        }`,
                                        ec.course.academicTerm,
                                      ].filter(Boolean);

                                      return (
                                        <View
                                          key={ec.course.id}
                                          style={[
                                            styles.courseItem,
                                            !isLastCourse && {
                                              borderBottomWidth: 1,
                                              borderBottomColor: surface.hairlineSep,
                                            },
                                          ]}
                                        >
                                          <Pressable
                                            onPress={() => toggleCourse(ec.course.id)}
                                            accessibilityRole="button"
                                            accessibilityLabel={`${ec.course.code} ${ec.course.title}`}
                                            accessibilityState={{ expanded: courseExpanded }}
                                            style={({ pressed }) => [
                                              styles.courseTrigger,
                                              surface.pointerCursor,
                                              pressed && styles.pressedFade,
                                            ]}
                                          >
                                            <View
                                              style={[
                                                styles.rowBadgeIcon,
                                                {
                                                  backgroundColor: surface.tones.info.bg,
                                                  borderColor: surface.tones.info.border,
                                                },
                                              ]}
                                            >
                                              <Ionicons
                                                name="flask-outline"
                                                size={15}
                                                color={surface.tones.info.text}
                                              />
                                            </View>
                                            <View style={styles.courseTriggerMain}>
                                              <View style={styles.courseTitleLine}>
                                                <Text
                                                  style={[
                                                    styles.courseCode,
                                                    {
                                                      color: interactiveBlue,
                                                      fontFamily: surface.monoFont,
                                                    },
                                                  ]}
                                                >
                                                  {ec.course.code}
                                                </Text>
                                                <Text
                                                  numberOfLines={1}
                                                  style={[
                                                    styles.courseTitle,
                                                    { color: surface.headingInk },
                                                  ]}
                                                >
                                                  {ec.course.title}
                                                </Text>
                                              </View>
                                              <Text
                                                style={[
                                                  styles.metaMuted,
                                                  { color: surface.mutedInk },
                                                ]}
                                              >
                                                {courseMetaParts.join(' · ')}
                                              </Text>
                                            </View>

                                            <Ionicons
                                              name={courseExpanded ? 'chevron-up' : 'chevron-down'}
                                              size={15}
                                              color={surface.monoMute}
                                            />
                                          </Pressable>

                                          {courseExpanded ? (
                                            <View
                                              style={[
                                                styles.courseDetails,
                                                {
                                                  backgroundColor: surface.nestedBg,
                                                  borderColor: surface.hairlineSep,
                                                },
                                              ]}
                                            >
                                              <View style={styles.courseStatsLine}>
                                                <Text
                                                  style={[
                                                    styles.metaMuted,
                                                    { color: surface.mutedInk },
                                                  ]}
                                                >
                                                  {ec.publishedObjectiveCount}{' '}
                                                  {ec.publishedObjectiveCount === 1
                                                    ? 'objective'
                                                    : 'objectives'}{' '}
                                                  · {ec.publishedMaterialCount}{' '}
                                                  {ec.publishedMaterialCount === 1
                                                    ? 'course file'
                                                    : 'course files'}
                                                  {ec.programme ? ` · ${ec.programme.title}` : ''}
                                                </Text>
                                              </View>

                                              {/* E. Course-specific Personal Supplementary Notes */}
                                              <View
                                                style={[
                                                  styles.notesRow,
                                                  { borderTopColor: surface.hairlineSep },
                                                ]}
                                              >
                                                <View style={styles.notesInfoCluster}>
                                                  <Ionicons
                                                    name="document-text-outline"
                                                    size={15}
                                                    color={surface.tones.warning.text}
                                                  />
                                                  <Text
                                                    style={[
                                                      styles.notesCountText,
                                                      {
                                                        color:
                                                          noteCount > 0
                                                            ? surface.headingInk
                                                            : surface.mutedInk,
                                                      },
                                                    ]}
                                                  >
                                                    {noteCount > 0
                                                      ? `${noteCount} personal ${
                                                          noteCount === 1 ? 'note' : 'notes'
                                                        }`
                                                      : 'No personal notes'}
                                                  </Text>
                                                </View>

                                                <Pressable
                                                  onPress={() =>
                                                    router.push(
                                                      `/courses/${ec.course.id}/supplementary`
                                                    )
                                                  }
                                                  accessibilityRole="button"
                                                  accessibilityLabel={`Manage personal notes for ${ec.course.code}`}
                                                  style={({ pressed }) => [
                                                    styles.inlineActionBtn,
                                                    surface.pointerCursor,
                                                    pressed && styles.pressedFade,
                                                  ]}
                                                >
                                                  <Ionicons
                                                    name="folder-open-outline"
                                                    size={15}
                                                    color={interactiveBlue}
                                                  />
                                                  <Text
                                                    style={[
                                                      styles.inlineActionText,
                                                      { color: interactiveBlue },
                                                    ]}
                                                  >
                                                    {noteCount > 0
                                                      ? 'View Notes'
                                                      : 'Manage Personal Notes'}
                                                  </Text>
                                                  <Ionicons
                                                    name="arrow-forward"
                                                    size={13}
                                                    color={interactiveBlue}
                                                  />
                                                </Pressable>
                                              </View>
                                            </View>
                                          ) : null}
                                        </View>
                                      );
                                    })
                                  )}
                                </View>
                              ) : null}
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* Subtle Account Actions Menu (Sign Out) */}
      <Modal
        visible={actionsMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setActionsMenuOpen(false)}
      >
        <Pressable
          style={styles.menuBackdrop}
          onPress={() => setActionsMenuOpen(false)}
        >
          <View
            style={[
              styles.menuSheet,
              {
                backgroundColor: surface.cardBg,
                borderColor: surface.subtleBorder,
              },
            ]}
          >
            <View
              style={[
                styles.menuHeader,
                { borderBottomColor: surface.hairlineSep },
              ]}
            >
              <Text style={[styles.menuTitle, { color: surface.headingInk }]}>
                Account Actions
              </Text>
              <Pressable
                onPress={() => setActionsMenuOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close menu"
                style={surface.pointerCursor}
              >
                <Ionicons name="close" size={16} color={surface.monoMute} />
              </Pressable>
            </View>

            <Pressable
              onPress={() => {
                setActionsMenuOpen(false);
                void signOut();
              }}
              accessibilityRole="button"
              accessibilityLabel="Sign Out"
              style={({ pressed }) => [
                styles.menuRow,
                surface.pointerCursor,
                pressed && styles.pressedFade,
              ]}
            >
              <Ionicons
                name="log-out-outline"
                size={16}
                color={surface.tones.danger.text}
              />
              <Text style={[styles.menuRowText, { color: surface.tones.danger.text }]}>
                Sign Out
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* Edit Profile Modal */}
      <Modal
        visible={editModalOpen}
        transparent
        animationType="fade"
        onRequestClose={closeEditModal}
      >
        <Pressable style={styles.modalBackdrop} onPress={closeEditModal}>
          <Pressable
            onPress={() => {}}
            style={[
              styles.modalDialog,
              {
                backgroundColor: surface.cardBg,
                borderColor: surface.subtleBorder,
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: surface.headingInk }]}>
                Edit Profile
              </Text>
              <Pressable
                onPress={closeEditModal}
                disabled={saving}
                accessibilityRole="button"
                accessibilityLabel="Cancel editing"
                style={[styles.modalCloseBtn, surface.pointerCursor]}
              >
                <Ionicons name="close" size={18} color={surface.monoMute} />
              </Pressable>
            </View>

            {modalError ? (
              <View
                style={[
                  styles.inlineNotice,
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
                <Text
                  style={[styles.inlineNoticeText, { color: surface.tones.danger.text }]}
                >
                  {modalError}
                </Text>
              </View>
            ) : null}

            <View style={styles.modalField}>
              <Text style={[styles.modalLabel, { color: surface.mutedInk }]}>
                Full name
              </Text>
              <TextInput
                value={draftName}
                onChangeText={setDraftName}
                placeholder="Your full name"
                placeholderTextColor={surface.monoMute}
                editable={!saving}
                style={[
                  styles.modalInput,
                  {
                    backgroundColor: surface.nestedBg,
                    borderColor: surface.subtleBorder,
                    color: surface.headingInk,
                  },
                ]}
              />
            </View>

            <View style={styles.modalField}>
              <Text style={[styles.modalLabel, { color: surface.mutedInk }]}>
                Preferred voice language
              </Text>
              <View
                style={[
                  styles.segmentedWrap,
                  {
                    backgroundColor: surface.nestedBg,
                    borderColor: surface.subtleBorder,
                  },
                ]}
              >
                {LANGUAGES.map((lang) => {
                  const active = draftLanguage === lang.code;
                  return (
                    <Pressable
                      key={lang.code}
                      onPress={() => setDraftLanguage(lang.code)}
                      disabled={saving}
                      accessibilityRole="button"
                      accessibilityLabel={lang.label}
                      accessibilityState={{ selected: active }}
                      style={[
                        styles.segmentedOption,
                        active && { backgroundColor: colors.primary },
                        surface.pointerCursor,
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentedText,
                          { color: active ? colors.onPrimary : surface.mutedInk },
                        ]}
                      >
                        {lang.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View
              style={[
                styles.modalFooter,
                { borderTopColor: surface.hairlineSep },
              ]}
            >
              <ActionButton
                label="Cancel"
                variant="secondary"
                disabled={saving}
                onPress={closeEditModal}
              />
              <ActionButton
                label="Save Changes"
                loading={saving}
                onPress={() => void handleSaveProfile()}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 56,
    alignItems: 'center',
  },
  container: {
    width: '100%',
    gap: 24,
  },
  mobileStack: {
    width: '100%',
    gap: 24,
  },
  fullWidthCol: {
    width: '100%',
  },
  desktopGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 24,
  },
  desktopLeftPanel: {
    flexShrink: 0,
    borderWidth: 1,
    borderRadius: 16,
    padding: 24,
    gap: 22,
  },
  desktopRightPanel: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderRadius: 16,
    padding: 24,
  },
  pageHeader: {
    gap: 6,
  },
  pageTitle: {
    fontSize: 30,
    fontWeight: '700',
    lineHeight: 36,
    letterSpacing: -0.75,
  },
  pageTitleDesktop: {
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -1.0,
  },
  pageSubtitle: {
    fontSize: 14.5,
    lineHeight: 21,
  },
  inlineNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  inlineNoticeText: {
    fontSize: 13.5,
    fontWeight: '500',
    flex: 1,
  },
  identitySection: {
    borderTopWidth: 1,
    paddingTop: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
  },
  identitySectionDesktop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
  },
  identityLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    flex: 1,
    minWidth: 0,
  },
  avatarCircle: {
    width: 48,
    height: 48,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: 0.4,
  },
  identityTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  identityName: {
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  identityEmail: {
    fontSize: 13.5,
  },
  actionsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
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
  rowIconLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowBadgeIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  sectionBlock: {
    borderTopWidth: 1,
    paddingTop: 22,
    gap: 14,
  },
  sectionBlockDesktop: {
    gap: 16,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionTitleCluster: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  countHint: {
    fontSize: 13,
  },
  inlineActionBtn: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  inlineActionText: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  summaryList: {
    gap: 0,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    flexWrap: 'wrap',
  },
  summaryRowLast: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingTop: 12,
    paddingBottom: 4,
    flexWrap: 'wrap',
  },
  summaryLabel: {
    fontSize: 13.5,
  },
  summaryValue: {
    fontSize: 14,
    fontWeight: '500',
  },
  accordionGroup: {
    gap: 0,
  },
  institutionItem: {
    paddingVertical: 4,
  },
  institutionTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
  },
  institutionTriggerMain: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  institutionName: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.15,
  },
  institutionMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  metaMuted: {
    fontSize: 13,
  },
  metaMono: {
    fontSize: 12,
  },
  metaDot: {
    fontSize: 12,
  },
  institutionBody: {
    marginLeft: 4,
    paddingLeft: 14,
    borderLeftWidth: 1,
    marginBottom: 8,
  },
  emptyInline: {
    fontSize: 13.5,
    paddingVertical: 8,
  },
  courseItem: {
    paddingVertical: 4,
  },
  courseTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
  },
  courseTriggerMain: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  courseTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  courseCode: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  courseTitle: {
    fontSize: 14.5,
    fontWeight: '500',
    flexShrink: 1,
  },
  courseDetails: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 10,
    marginBottom: 8,
  },
  courseStatsLine: {
    gap: 2,
  },
  notesRow: {
    borderTopWidth: 1,
    paddingTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
  },
  notesInfoCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  notesCountText: {
    fontSize: 13,
    fontWeight: '500',
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 20,
  },
  primaryBtn: {
    borderRadius: 8,
    paddingVertical: 11,
    paddingHorizontal: 18,
    alignSelf: 'flex-start',
    alignItems: 'center',
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '500',
  },
  pressedFade: {
    opacity: 0.72,
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  menuSheet: {
    width: '100%',
    maxWidth: 320,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  menuHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  menuTitle: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  menuRowText: {
    fontSize: 14,
    fontWeight: '500',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalDialog: {
    width: '100%',
    maxWidth: 460,
    borderRadius: 14,
    borderWidth: 1,
    padding: 20,
    gap: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    letterSpacing: -0.25,
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalField: {
    gap: 8,
  },
  modalLabel: {
    fontSize: 13,
    fontWeight: '500',
  },
  modalInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14.5,
    minHeight: 42,
  },
  segmentedWrap: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 8,
    padding: 3,
    gap: 4,
  },
  segmentedOption: {
    flex: 1,
    borderRadius: 6,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentedText: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  modalFooter: {
    borderTopWidth: 1,
    paddingTop: 14,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
});
