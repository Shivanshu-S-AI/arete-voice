import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, router } from 'expo-router';
import { DESIGN_TOKENS, type LanguagePreference, type ThemeColors } from '@arete/shared';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';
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

export default function ProfileScreen() {
  const { theme, setTheme, colors } = useTheme();
  const styles = useThemedStyles(createStyles);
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

  return (
    <ShellScreen
      eyebrow="PROFILE"
      title="Your Account"
      subtitle="Manage your name, language, and courses."
      refreshing={profileQuery.isRefetching}
      onRefresh={() => {
        if (actor) void profileQuery.refetch();
      }}
    >
      <HairlineCard>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Account</Text>
          <StatusPill
            label={actor ? 'Signed In' : 'Signed Out'}
            icon={actor ? 'checkmark-circle' : 'person-outline'}
            tone={actor ? 'ok' : 'warn'}
          />
        </View>
        {actor ? (
          <>
            <Text style={styles.bodyText}>{actor.email}</Text>
            <ActionButton
              label="Sign Out"
              icon="log-out-outline"
              variant="secondary"
              onPress={() => void signOut()}
            />
          </>
        ) : (
          <Link href="/(auth)/sign-in" asChild>
            <Pressable style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Sign In or Create Account</Text>
            </Pressable>
          </Link>
        )}
      </HairlineCard>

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

      {actor && profileData ? (
        <>
          <HairlineCard>
            <Text style={styles.cardTitle}>Profile Details</Text>
            <View style={styles.field}>
              <Text style={styles.label}>Full Name</Text>
              <TextInput
                value={fullName}
                onChangeText={setFullName}
                placeholder="Your full name"
                placeholderTextColor={colors.faint}
                style={styles.input}
              />
            </View>
            <Text style={styles.label}>Preferred Language</Text>
            <View style={styles.langRow}>
              {LANGUAGES.map((lang) => {
                const active = preferredLanguage === lang.code;
                return (
                  <Pressable
                    key={lang.code}
                    onPress={() => setPreferredLanguage(lang.code)}
                    style={[styles.langChip, active && styles.langChipActive]}
                  >
                    <Text style={[styles.langChipText, active && styles.langChipTextActive]}>
                      {lang.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <ActionButton
              label="Save Profile"
              onPress={() => void handleSave()}
              loading={saving}
            />
          </HairlineCard>

          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Appearance</Text>
              <StatusPill label={theme === 'dark' ? 'Night Mode' : 'Light Mode'} tone="neutral" />
            </View>
            <View style={styles.langRow}>
              {(
                [
                  { id: 'light', label: 'Day' },
                  { id: 'dark', label: 'Night' },
                ] as const
              ).map((opt) => {
                const active = theme === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => setTheme(opt.id)}
                    style={[styles.langChip, active && styles.langChipActive]}
                  >
                    <Text style={[styles.langChipText, active && styles.langChipTextActive]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </HairlineCard>

          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Institution &amp; Courses</Text>
              <Pressable
                onPress={() => router.push('/(auth)/onboarding')}
                style={styles.smallOutlineBtn}
              >
                <Text style={styles.smallOutlineText}>+ Join Course</Text>
              </Pressable>
            </View>
            {profileData.memberships.length === 0 ? (
              <Text style={styles.bodyText}>
                No institutional membership yet. Join a course with a faculty-issued enrolment code.
              </Text>
            ) : (
              profileData.memberships.map((m) => (
                <View key={m.membership.id} style={styles.itemRow}>
                  <Text style={styles.itemTitle}>
                    {m.institution?.name ?? 'Institution'} ({m.institution?.code ?? ''})
                  </Text>
                  <Text style={styles.meta}>
                    Role: {m.membership.role} · Status: {m.membership.status}
                  </Text>
                </View>
              ))
            )}

            {profileData.enrolledCourses.length > 0 ? (
              <View style={styles.subSection}>
                <Text style={styles.label}>Personal Supplementary Notes by Course</Text>
                {profileData.enrolledCourses.map((ec) => (
                  <Pressable
                    key={ec.course.id}
                    onPress={() => router.push(`/courses/${ec.course.id}/supplementary`)}
                    style={styles.itemRow}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={styles.itemTitle}>
                        {ec.course.code} · {ec.course.title}
                      </Text>
                      <StatusPill
                        label={`${ec.supplementaryDocumentCount} notes`}
                        tone="neutral"
                      />
                    </View>
                    <Text style={styles.linkText}>Open Personal Note Uploads →</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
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
    fontSize: 12,
    color: colors.mute,
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
    fontWeight: DESIGN_TOKENS.typography.labelSm.fontWeight,
    color: colors.ink,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    paddingHorizontal: DESIGN_TOKENS.spacing.sm,
    paddingVertical: 10,
    fontSize: DESIGN_TOKENS.typography.bodyMd.fontSize,
    color: colors.ink,
  },
  langRow: {
    flexDirection: 'row',
    gap: DESIGN_TOKENS.spacing.xs,
    flexWrap: 'wrap',
  },
  langChip: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.pillCategory,
    paddingHorizontal: DESIGN_TOKENS.spacing.md,
    paddingVertical: 7,
    backgroundColor: colors.canvasElevated,
  },
  langChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  langChipText: {
    fontSize: DESIGN_TOKENS.typography.buttonMd.fontSize,
    fontWeight: DESIGN_TOKENS.typography.buttonMd.fontWeight,
    color: colors.ink,
  },
  langChipTextActive: {
    color: colors.onPrimary,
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
  itemRow: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.sm,
    gap: 4,
  },
  itemTitle: {
    fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
    fontWeight: '600',
    color: colors.ink,
  },
  subSection: {
    gap: DESIGN_TOKENS.spacing.xs,
    marginTop: DESIGN_TOKENS.spacing.xs,
  },
  linkText: {
    fontSize: 12,
    fontWeight: '500',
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
});
