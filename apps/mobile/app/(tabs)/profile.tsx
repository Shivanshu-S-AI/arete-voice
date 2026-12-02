import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, router } from 'expo-router';
import { type LanguagePreference } from '@arete/shared';
import { useTheme } from '@/src/lib/themeContext';
import { useStudentSurface } from '@/src/lib/studentSurface';
import { ShellScreen } from '@/src/components/ShellScreen';
import { StatusPill } from '@/src/components/StatusPill';
import {
  ActionButton,
  HairlineCard,
  LoadingCard,
  StateNoticeCard,
} from '@/src/components/ui';
import { fetchStudentProfile, updateStudentProfile } from '@/src/lib/api';
import { useAuth } from '@/src/lib/authContext';

const LANGUAGES: Array<{ code: LanguagePreference; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'hi-en', label: 'Hinglish' },
];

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

export default function ProfileScreen() {
  const { theme, setTheme, colors } = useTheme();
  const surface = useStudentSurface();
  const { width } = useWindowDimensions();
  const isWide = width >= 900;

  const { actor, signOut, refreshSessionActor } = useAuth();
  const queryClient = useQueryClient();

  const profileQuery = useQuery({
    queryKey: ['student-profile', actor?.userId],
    queryFn: fetchStudentProfile,
    enabled: Boolean(actor),
  });

  const [fullName, setFullName] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<LanguagePreference>('en');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (profileQuery.data?.profile) {
      setFullName(profileQuery.data.profile.fullName ?? '');
      setPreferredLanguage(profileQuery.data.profile.preferredLanguage ?? 'en');
    }
  }, [profileQuery.data]);

  async function handleSave() {
    setFeedback(null);
    setSaving(true);
    try {
      await updateStudentProfile({
        fullName: fullName.trim() || null,
        preferredLanguage,
      });
      await refreshSessionActor();
      await queryClient.invalidateQueries({ queryKey: ['student-profile'] });
      await queryClient.invalidateQueries({ queryKey: ['student-dashboard'] });
      setFeedback({ tone: 'ok', text: 'Profile updated cleanly.' });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to update profile.',
      });
    } finally {
      setSaving(false);
    }
  }

  const profileData = profileQuery.data;
  const initials = getInitials(fullName || actor?.fullName, actor?.email);

  return (
    <ShellScreen
      eyebrow="YOUR ACCOUNT"
      section="PROFILE"
      title="Your Account"
      subtitle="Manage your name, language, and courses."
      headerRight={
        <StatusPill
          label={actor ? 'Signed In' : 'Signed Out'}
          icon={actor ? 'checkmark-circle-outline' : 'person-outline'}
          tone={actor ? 'success' : 'warn'}
        />
      }
      refreshing={profileQuery.isRefetching}
      onRefresh={() => {
        if (actor) void profileQuery.refetch();
      }}
    >
      {actor && profileQuery.isLoading ? (
        <LoadingCard label="Loading profile and enrolments..." />
      ) : null}

      {actor && profileQuery.isError ? (
        <StateNoticeCard
          title="Unable to Load Profile"
          tone="error"
          message={(profileQuery.error as Error).message}
          actionLabel="Retry"
          onAction={() => void profileQuery.refetch()}
        />
      ) : null}

      {feedback ? (
        <StateNoticeCard
          title={feedback.tone === 'ok' ? 'Saved' : 'Update Error'}
          message={feedback.text}
          tone={feedback.tone === 'error' ? 'error' : 'neutral'}
        />
      ) : null}

      <View style={isWide ? styles.bentoGrid : styles.bentoStack}>
        {/* Left Column (7 cols): Profile Details + Institution & Courses */}
        <View style={isWide ? styles.leftCol : styles.fullWidthCol}>
          {actor && profileData ? (
            <>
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
                        name="person-outline"
                        size={15}
                        color={surface.tones.info.text}
                      />
                    </View>
                    <Text style={[styles.sectionHeading, { color: surface.headingInk }]}>
                      Profile Details
                    </Text>
                  </View>
                </View>

                <View style={styles.field}>
                  <Text
                    style={[
                      styles.monoLabel,
                      { color: surface.monoMute, fontFamily: surface.monoFont },
                    ]}
                  >
                    FULL NAME
                  </Text>
                  <TextInput
                    value={fullName}
                    onChangeText={setFullName}
                    placeholder="Your full name"
                    placeholderTextColor={surface.monoMute}
                    style={[
                      styles.input,
                      {
                        backgroundColor: surface.nestedBg,
                        borderColor: surface.subtleBorder,
                        color: surface.headingInk,
                      },
                    ]}
                  />
                </View>

                <View style={styles.field}>
                  <Text
                    style={[
                      styles.monoLabel,
                      { color: surface.monoMute, fontFamily: surface.monoFont },
                    ]}
                  >
                    PREFERRED VOICE LANGUAGE
                  </Text>
                  <View style={styles.chipRow}>
                    {LANGUAGES.map((lang) => {
                      const active = preferredLanguage === lang.code;
                      return (
                        <Pressable
                          key={lang.code}
                          onPress={() => setPreferredLanguage(lang.code)}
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
                            {lang.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.btnStart}>
                  <ActionButton
                    label="Save Profile"
                    icon="checkmark"
                    onPress={() => void handleSave()}
                    loading={saving}
                  />
                </View>
              </HairlineCard>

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
                        name="school-outline"
                        size={15}
                        color={surface.tones.success.text}
                      />
                    </View>
                    <Text style={[styles.sectionHeading, { color: surface.headingInk }]}>
                      Institution &amp; Courses
                    </Text>
                  </View>

                  <Pressable
                    onPress={() => router.push('/(auth)/onboarding')}
                    style={[
                      styles.smallOutlineBtn,
                      {
                        backgroundColor: surface.itemBg,
                        borderColor: surface.subtleBorder,
                      },
                      surface.pointerCursor,
                    ]}
                  >
                    <Ionicons name="add" size={14} color={surface.headingInk} />
                    <Text style={[styles.smallOutlineText, { color: surface.headingInk }]}>
                      Join Course
                    </Text>
                  </Pressable>
                </View>

                {profileData.memberships.length === 0 ? (
                  <Text style={[styles.bodyText, { color: surface.mutedInk }]}>
                    No institutional membership yet. Join a course with a faculty-issued enrolment
                    code.
                  </Text>
                ) : (
                  <View style={styles.list}>
                    {profileData.memberships.map((m) => (
                      <View
                        key={m.membership.id}
                        style={[
                          styles.nestedItem,
                          {
                            backgroundColor: surface.nestedBg,
                            borderColor: surface.subtleBorder,
                          },
                        ]}
                      >
                        <View style={styles.rowBetween}>
                          <Text style={[styles.itemTitle, { color: surface.headingInk }]}>
                            {m.institution?.name ?? 'Institution'}
                          </Text>
                          {m.institution?.code ? (
                            <StatusPill label={m.institution.code} tone="neutral" />
                          ) : null}
                        </View>
                        <Text
                          style={[
                            styles.monoSmall,
                            { color: surface.monoMute, fontFamily: surface.monoFont },
                          ]}
                        >
                          Role: {m.membership.role} · Status: {m.membership.status}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}

                {profileData.enrolledCourses.length > 0 ? (
                  <View
                    style={[
                      styles.subSection,
                      { borderTopColor: surface.hairlineSep },
                    ]}
                  >
                    <Text
                      style={[
                        styles.monoLabel,
                        { color: surface.monoMute, fontFamily: surface.monoFont },
                      ]}
                    >
                      PERSONAL SUPPLEMENTARY NOTES
                    </Text>
                    {profileData.enrolledCourses.map((ec) => (
                      <Pressable
                        key={ec.course.id}
                        onPress={() => router.push(`/courses/${ec.course.id}/supplementary`)}
                        style={({ pressed }) => [
                          styles.nestedItem,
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
                            {ec.course.code} · {ec.course.title}
                          </Text>
                          <StatusPill
                            label={`${ec.supplementaryDocumentCount} notes`}
                            tone="neutral"
                          />
                        </View>
                        <Text style={[styles.linkText, { color: surface.tones.info.text }]}>
                          Open Personal Note Uploads →
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </HairlineCard>
            </>
          ) : !actor ? (
            <HairlineCard>
              <Text style={[styles.sectionHeading, { color: surface.headingInk }]}>
                Student Account
              </Text>
              <Text style={[styles.bodyText, { color: surface.mutedInk }]}>
                Sign in to manage your student profile, voice language preferences, and enrolled
                courses.
              </Text>
              <Link href="/(auth)/sign-in" asChild>
                <Pressable style={[styles.primaryBtn, { backgroundColor: colors.primary }]}>
                  <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
                    Sign In or Create Account
                  </Text>
                </Pressable>
              </Link>
            </HairlineCard>
          ) : null}
        </View>

        {/* Right Column (5 cols): Account Identity & Appearance */}
        <View style={isWide ? styles.rightCol : styles.fullWidthCol}>
          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionHeadingSm, { color: surface.headingInk }]}>
                Account
              </Text>
              <StatusPill
                label={actor ? 'Active' : 'Guest'}
                tone={actor ? 'success' : 'neutral'}
              />
            </View>

            {actor ? (
              <>
                <View
                  style={[
                    styles.identityCard,
                    {
                      backgroundColor: surface.nestedBg,
                      borderColor: surface.subtleBorder,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.avatarCircle,
                      {
                        backgroundColor: surface.tones.info.bg,
                        borderColor: surface.tones.info.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.avatarText,
                        { color: surface.tones.info.text, fontFamily: surface.monoFont },
                      ]}
                    >
                      {initials}
                    </Text>
                  </View>
                  <View style={styles.flex1}>
                    <Text
                      numberOfLines={1}
                      style={[styles.itemTitle, { color: surface.headingInk }]}
                    >
                      {fullName || actor.fullName || 'Student'}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.monoSmall,
                        { color: surface.monoMute, fontFamily: surface.monoFont },
                      ]}
                    >
                      {actor.email}
                    </Text>
                  </View>
                </View>

                <ActionButton
                  label="Sign Out"
                  icon="log-out-outline"
                  variant="secondary"
                  onPress={() => void signOut()}
                />
              </>
            ) : (
              <Text style={[styles.bodyText, { color: surface.mutedInk }]}>
                Not signed in yet. Open sign-in to access your courses.
              </Text>
            )}
          </HairlineCard>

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
                    name={theme === 'dark' ? 'moon-outline' : 'sunny-outline'}
                    size={15}
                    color={surface.tones.warning.text}
                  />
                </View>
                <Text style={[styles.sectionHeadingSm, { color: surface.headingInk }]}>
                  Appearance
                </Text>
              </View>
              <StatusPill
                label={theme === 'dark' ? 'Night Mode' : 'Day Mode'}
                tone="neutral"
              />
            </View>

            <View style={styles.chipRow}>
              {(
                [
                  { id: 'light', label: 'Day', icon: 'sunny-outline' },
                  { id: 'dark', label: 'Night', icon: 'moon-outline' },
                ] as const
              ).map((opt) => {
                const active = theme === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => setTheme(opt.id)}
                    style={[
                      styles.chip,
                      styles.themeChip,
                      {
                        backgroundColor: active ? colors.primary : surface.itemBg,
                        borderColor: active ? colors.primary : surface.subtleBorder,
                      },
                      surface.pointerCursor,
                    ]}
                  >
                    <Ionicons
                      name={opt.icon}
                      size={14}
                      color={active ? colors.onPrimary : surface.headingInk}
                    />
                    <Text
                      style={[
                        styles.chipText,
                        { color: active ? colors.onPrimary : surface.headingInk },
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </HairlineCard>
        </View>
      </View>
    </ShellScreen>
  );
}

const styles = StyleSheet.create({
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
  flex1: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    flexWrap: 'wrap',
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
  },
  field: {
    gap: 8,
  },
  monoLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.7,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 42,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  chip: {
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  themeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  btnStart: {
    alignSelf: 'flex-start',
    marginTop: 2,
  },
  smallOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  smallOutlineText: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  list: {
    gap: 10,
  },
  nestedItem: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 5,
  },
  itemTitle: {
    fontSize: 14.5,
    fontWeight: '600',
    flexShrink: 1,
  },
  monoSmall: {
    fontSize: 12,
  },
  subSection: {
    borderTopWidth: 1,
    paddingTop: 14,
    gap: 10,
  },
  linkText: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 20,
  },
  identityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
  },
  avatarCircle: {
    width: 42,
    height: 42,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 14,
    fontWeight: '700',
  },
  primaryBtn: {
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
