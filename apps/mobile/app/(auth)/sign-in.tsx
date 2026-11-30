import React, { useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { DESIGN_TOKENS, type ThemeColors } from '@arete/shared';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';
import { ShellScreen } from '@/src/components/ShellScreen';
import { StatusPill } from '@/src/components/StatusPill';
import { ActionButton, HairlineCard, StateNoticeCard } from '@/src/components/ui';
import { joinInstitutionByCode } from '@/src/lib/api';
import { useAuth } from '@/src/lib/authContext';
import { getMobilePublicEnv } from '@/src/lib/env';

type AuthMode = 'sign_in' | 'sign_up' | 'reset';

const DEMO_STUDENT = {
  email: 'student@arete.local',
  password: 'AreteDemo123!',
  fullName: 'Aarav Sharma',
  institutionCode: 'ARETE-DEMO',
};

export default function SignInScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { actor, supabaseConfigured, signIn, signUp, signOut, resetPassword, refreshSessionActor } =
    useAuth();
  const env = getMobilePublicEnv();
  const [mode, setMode] = useState<AuthMode>('sign_in');
  const [institutionCode, setInstitutionCode] = useState(DEMO_STUDENT.institutionCode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(DEMO_STUDENT.email);
  const [password, setPassword] = useState(DEMO_STUDENT.password);
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [infoText, setInfoText] = useState<string | null>(null);

  function switchAuthMode(nextMode: AuthMode) {
    setMode(nextMode);
    setErrorText(null);
    setInfoText(null);
    if (nextMode === 'sign_in') {
      setInstitutionCode((prev) => prev || DEMO_STUDENT.institutionCode);
      setEmail((prev) => prev || DEMO_STUDENT.email);
      setPassword((prev) => prev || DEMO_STUDENT.password);
    } else if (nextMode === 'sign_up') {
      setInstitutionCode('');
      setEmail('');
      setPassword('');
    }
  }

  function handleOpenInstitutionLogin() {
    const url = `${env.webAppUrl.replace(/\/$/, '')}/login?portal=institution`;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.location.assign(url);
      return;
    }
    void Linking.openURL(url);
  }

  async function handleSubmit() {
    setErrorText(null);
    setInfoText(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorText('Enter your email address.');
      return;
    }

    if (mode === 'reset') {
      setSubmitting(true);
      try {
        const res = await resetPassword(trimmedEmail);
        if (res.error) {
          setErrorText(res.error);
          return;
        }
        setInfoText(
          `Password reset instructions sent to ${trimmedEmail} if an account exists.`
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password || password.length < 6) {
      setErrorText('Enter a password of at least 6 characters.');
      return;
    }

    const cleanInstCode = institutionCode.trim().toUpperCase();
    if (!cleanInstCode) {
      setErrorText('Enter your Institution Code (e.g. ARETE-DEMO).');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'sign_in') {
        const res = await signIn(trimmedEmail, password);
        if (!res.error) {
          try {
            await joinInstitutionByCode(cleanInstCode);
            await refreshSessionActor();
          } catch (instErr) {
            await signOut();
            setErrorText(
              instErr instanceof Error ? instErr.message : 'Invalid institution code.'
            );
            return;
          }
          router.replace('/(tabs)');
          return;
        }

        // Auto-provision demo student if connecting to an unseeded database
        if (
          trimmedEmail.toLowerCase() === DEMO_STUDENT.email &&
          password === DEMO_STUDENT.password
        ) {
          const signUpRes = await signUp(
            DEMO_STUDENT.email,
            DEMO_STUDENT.password,
            DEMO_STUDENT.fullName
          );
          if (!signUpRes.error) {
            try {
              await joinInstitutionByCode(cleanInstCode);
              await refreshSessionActor();
            } catch {
              // Keep onboarding available even if institution join fails
            }
            router.replace('/(auth)/onboarding');
            return;
          }
        }

        setErrorText(res.error);
      } else {
        if (!fullName.trim()) {
          setErrorText('Enter your full name to create your student profile.');
          return;
        }
        const res = await signUp(trimmedEmail, password, fullName);
        if (res.error) {
          setErrorText(res.error);
          return;
        }
        if (res.needsEmailConfirmation) {
          setInfoText(
            'Account created. Check your inbox to confirm your email, then sign in.'
          );
          setMode('sign_in');
          return;
        }
        try {
          await joinInstitutionByCode(cleanInstCode);
          await refreshSessionActor();
        } catch (instErr) {
          await signOut();
          setErrorText(
            instErr instanceof Error ? instErr.message : 'Invalid institution code.'
          );
          return;
        }
        router.replace('/(auth)/onboarding');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (actor) {
    return (
      <ShellScreen
        eyebrow="STUDENT PORTAL"
        title="Already Signed In"
        subtitle={`Signed in as ${actor.fullName || actor.email}.`}
      >
        <HairlineCard>
          <View style={styles.topRow}>
            <StatusPill label="Signed In" icon="checkmark-circle" tone="ok" />
            <Text style={styles.label}>{actor.email}</Text>
          </View>
          <ActionButton label="Open Courses" onPress={() => router.replace('/(tabs)')} />
          <ActionButton
            label="Sign Out & Switch Account"
            variant="secondary"
            onPress={() => void signOut()}
          />
        </HairlineCard>
      </ShellScreen>
    );
  }

  return (
    <ShellScreen
      eyebrow="STUDENT PORTAL"
      title={
        mode === 'sign_in'
          ? 'Student Sign In'
          : mode === 'sign_up'
          ? 'Create Student Account'
          : 'Reset Password'
      }
      subtitle="Sign in to open your courses, notes, and voice tutor."
    >
      <View style={styles.portalSwitchCard}>
        <View style={[styles.portalBtn, styles.portalBtnActive]}>
          <Text style={styles.portalBtnTextActive}>Student Login</Text>
        </View>
        <Pressable onPress={handleOpenInstitutionLogin} style={styles.portalBtn}>
          <Text style={styles.portalBtnText}>Institution Login</Text>
        </Pressable>
      </View>

      <HairlineCard>
        <View style={styles.topRow}>
          <StatusPill
            label={supabaseConfigured ? 'Demo Ready' : 'Setup Needed'}
            icon={supabaseConfigured ? 'checkmark-circle' : 'warning-outline'}
            tone={supabaseConfigured ? 'ok' : 'warn'}
          />
          <View style={styles.modeSwitch}>
            {(
              [
                { id: 'sign_in', label: 'Sign In' },
                { id: 'sign_up', label: 'Create Account' },
                { id: 'reset', label: 'Reset' },
              ] as const
            ).map((item) => {
              const active = mode === item.id;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => switchAuthMode(item.id)}
                  style={[styles.modeChip, active && styles.modeChipActive]}
                >
                  <Text style={[styles.modeChipText, active && styles.modeChipTextActive]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {!supabaseConfigured ? (
          <StateNoticeCard
            title="Sign-In Unavailable"
            tone="warn"
            message="Account connection is not set up yet."
          />
        ) : null}

        {mode !== 'reset' ? (
          <View style={styles.field}>
            <Text style={styles.label}>Institution Code</Text>
            <TextInput
              value={institutionCode}
              onChangeText={(txt) => setInstitutionCode(txt.toUpperCase())}
              placeholder="ARETE-DEMO"
              placeholderTextColor={colors.faint}
              autoCapitalize="characters"
              style={styles.input}
            />
          </View>
        ) : null}

        {mode === 'sign_up' ? (
          <View style={styles.field}>
            <Text style={styles.label}>Full Name</Text>
            <TextInput
              value={fullName}
              onChangeText={setFullName}
              placeholder="Aarav Sharma"
              placeholderTextColor={colors.faint}
              autoCapitalize="words"
              style={styles.input}
            />
          </View>
        ) : null}

        <View style={styles.field}>
          <Text style={styles.label}>Email</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="student@arete.local"
            placeholderTextColor={colors.faint}
            autoCapitalize="none"
            keyboardType="email-address"
            style={styles.input}
          />
        </View>

        {mode !== 'reset' ? (
          <View style={styles.field}>
            <Text style={styles.label}>Password</Text>
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
              placeholderTextColor={colors.faint}
              secureTextEntry
              style={styles.input}
            />
          </View>
        ) : null}

        {errorText ? (
          <StateNoticeCard title="Authentication Error" message={errorText} tone="error" />
        ) : null}

        {infoText ? <StateNoticeCard title="Update" message={infoText} /> : null}

        <ActionButton
          label={
            mode === 'sign_in'
              ? 'Sign In'
              : mode === 'sign_up'
              ? 'Create Account'
              : 'Send Reset Email'
          }
          onPress={() => void handleSubmit()}
          loading={submitting}
        />
      </HairlineCard>
    </ShellScreen>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  portalSwitchCard: {
    flexDirection: 'row',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.md,
    backgroundColor: colors.canvasElevated,
    padding: 5,
  },
  portalBtn: {
    flex: 1,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  portalBtnActive: {
    backgroundColor: colors.ink,
  },
  portalBtnText: {
    fontSize: DESIGN_TOKENS.typography.bodySm.fontSize,
    fontWeight: '600',
    color: colors.body,
  },
  portalBtnTextActive: {
    fontSize: DESIGN_TOKENS.typography.bodySm.fontSize,
    fontWeight: '600',
    color: colors.onPrimary,
  },
  topRow: {
    gap: DESIGN_TOKENS.spacing.sm,
  },
  modeSwitch: {
    flexDirection: 'row',
    gap: DESIGN_TOKENS.spacing.xs,
    flexWrap: 'wrap',
  },
  modeChip: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    paddingHorizontal: DESIGN_TOKENS.spacing.sm,
    paddingVertical: 7,
    backgroundColor: colors.canvas,
  },
  modeChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  modeChipText: {
    fontSize: DESIGN_TOKENS.typography.bodySm.fontSize,
    fontWeight: '500',
    color: colors.ink,
  },
  modeChipTextActive: {
    color: colors.onPrimary,
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
    fontWeight: DESIGN_TOKENS.typography.labelSm.fontWeight,
    letterSpacing: DESIGN_TOKENS.typography.labelSm.letterSpacing,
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
});
