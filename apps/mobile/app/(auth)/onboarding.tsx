import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { DESIGN_TOKENS, type LanguagePreference, type ThemeColors } from '@arete/shared';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';
import { ShellScreen } from '@/src/components/ShellScreen';
import { StatusPill } from '@/src/components/StatusPill';
import { ActionButton, HairlineCard, LoadingCard, StateNoticeCard } from '@/src/components/ui';
import {
  fetchStudentProfile,
  redeemEnrollmentCode,
  updateStudentProfile,
} from '@/src/lib/api';
import { useAuth } from '@/src/lib/authContext';

const LANGUAGES: Array<{ code: LanguagePreference; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'hi-en', label: 'Hinglish' },
];

export default function StudentOnboardingScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { actor, refreshSessionActor } = useAuth();
  const queryClient = useQueryClient();

  const profileQuery = useQuery({
    queryKey: ['student-profile'],
    queryFn: fetchStudentProfile,
    enabled: Boolean(actor),
  });

  const [fullName, setFullName] = useState(actor?.fullName ?? '');
  const [preferredLanguage, setPreferredLanguage] = useState<LanguagePreference>('en');
  const [enrolmentCode, setEnrolmentCode] = useState('DEMO-2026');
  const [savingProfile, setSavingProfile] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (profileQuery.data?.profile) {
      setFullName(profileQuery.data.profile.fullName ?? '');
      setPreferredLanguage(profileQuery.data.profile.preferredLanguage ?? 'en');
    }
  }, [profileQuery.data]);

  if (!actor) {
    return (
      <ShellScreen
        eyebrow="STUDENT ONBOARDING"
        title="Join Your Institution"
        subtitle="Sign in or create an account before redeeming a course enrolment code."
      >
        <StateNoticeCard
          title="Sign In Required"
          message="Authenticate with your student email before linking to an institution course."
          actionLabel="Open Sign In"
          onAction={() => router.replace('/(auth)/sign-in')}
        />
      </ShellScreen>
    );
  }

  async function handleSaveProfile() {
    setFeedback(null);
    setSavingProfile(true);
    try {
      await updateStudentProfile({
        fullName: fullName.trim() || null,
        preferredLanguage,
        onboardingCompleted: true,
      });
      await refreshSessionActor();
      await queryClient.invalidateQueries({ queryKey: ['student-profile'] });
      await queryClient.invalidateQueries({ queryKey: ['student-dashboard'] });
      setFeedback({ tone: 'ok', text: 'Student profile and language preference saved.' });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to save profile.',
      });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleRedeemCode() {
    setFeedback(null);
    if (enrolmentCode.trim().length < 4) {
      setFeedback({
        tone: 'error',
        text: 'Enter the institution-issued course enrolment code (at least 4 characters).',
      });
      return;
    }
    setRedeeming(true);
    try {
      const res = await redeemEnrollmentCode(enrolmentCode);
      if (fullName.trim() || preferredLanguage !== 'en') {
        await updateStudentProfile({
          fullName: fullName.trim() || null,
          preferredLanguage,
          onboardingCompleted: true,
        });
      }
      await refreshSessionActor();
      await queryClient.invalidateQueries({ queryKey: ['student-dashboard'] });
      await queryClient.invalidateQueries({ queryKey: ['student-profile'] });
      setEnrolmentCode('');
      setFeedback({
        tone: 'ok',
        text: `Enrolled in ${res.courseCode}: ${res.courseTitle}.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to redeem enrolment code.',
      });
    } finally {
      setRedeeming(false);
    }
  }

  const enrolledCourses = profileQuery.data?.enrolledCourses ?? [];

  return (
    <ShellScreen
      eyebrow="SETUP"
      title="Join Course"
      subtitle="Enter your code and pick your language."
    >
      {profileQuery.isLoading ? <LoadingCard label="Loading..." /> : null}

      {feedback ? (
        <StateNoticeCard
          title={feedback.tone === 'ok' ? 'Done' : 'Error'}
          message={feedback.text}
          tone={feedback.tone === 'error' ? 'error' : 'neutral'}
        />
      ) : null}

      <HairlineCard>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>1. Course Code</Text>
          <StatusPill label="Verified" icon="shield-checkmark-outline" tone="ok" />
        </View>
        <Text style={styles.bodyText}>
          Enter the code from your teacher.
        </Text>
        <TextInput
          value={enrolmentCode}
          onChangeText={setEnrolmentCode}
          placeholder="e.g. DEMO-2026"
          placeholderTextColor={colors.faint}
          autoCapitalize="characters"
          style={styles.codeInput}
        />
        <ActionButton
          label="Join Course"
          icon="key-outline"
          onPress={() => void handleRedeemCode()}
          loading={redeeming}
        />
      </HairlineCard>

      <HairlineCard>
        <Text style={styles.cardTitle}>2. Name &amp; Language</Text>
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
        <Text style={styles.label}>Preferred Learning Language</Text>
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
          label="Save Profile Preferences"
          variant="secondary"
          onPress={() => void handleSaveProfile()}
          loading={savingProfile}
        />
      </HairlineCard>

      {enrolledCourses.length > 0 ? (
        <HairlineCard>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>Active Courses ({enrolledCourses.length})</Text>
            <StatusPill label="Ready" tone="ok" />
          </View>
          {enrolledCourses.map((ec) => (
            <View key={ec.course.id} style={styles.courseRow}>
              <Text style={styles.courseTitle}>
                {ec.course.code} · {ec.course.title}
              </Text>
              <Text style={styles.meta}>
                {ec.institution?.name ?? 'Institution'} · {ec.publishedTopicCount} topics
              </Text>
            </View>
          ))}
          <ActionButton
            label="Open Student Dashboard"
            onPress={() => router.replace('/(tabs)')}
          />
        </HairlineCard>
      ) : (
        <ActionButton
          label="Skip for Now & Open Dashboard"
          variant="secondary"
          onPress={() => router.replace('/(tabs)')}
        />
      )}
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
    backgroundColor: colors.canvasElevated,
    paddingHorizontal: DESIGN_TOKENS.spacing.sm,
    paddingVertical: 10,
    fontSize: DESIGN_TOKENS.typography.bodyMd.fontSize,
    color: colors.ink,
  },
  codeInput: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    paddingHorizontal: DESIGN_TOKENS.spacing.sm,
    paddingVertical: 11,
    fontFamily: 'SpaceMono',
    fontSize: 15,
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
  courseRow: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.sm,
    gap: 2,
  },
  courseTitle: {
    fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
    fontWeight: '600',
    color: colors.ink,
  },
  meta: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: colors.mute,
  },
});
