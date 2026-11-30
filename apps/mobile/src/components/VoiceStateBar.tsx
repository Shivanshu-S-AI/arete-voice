import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  DESIGN_TOKENS,
  type LanguagePreference,
  type LearningMode,
  type ThemeColors,
  type VoiceInteractionState,
} from '@arete/shared';
import { StatusPill } from '@/src/components/StatusPill';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';

const STATE_DISPLAY: Record<
  VoiceInteractionState,
  { label: string; tone: 'neutral' | 'ok' | 'warn' | 'error'; icon: keyof typeof Ionicons.glyphMap }
> = {
  idle: { label: 'Ready', tone: 'neutral', icon: 'radio-button-on-outline' },
  requesting_permission: { label: 'Mic Check', tone: 'neutral', icon: 'mic-outline' },
  recording: { label: 'Listening', tone: 'error', icon: 'mic' },
  uploading: { label: 'Sending', tone: 'neutral', icon: 'cloud-upload-outline' },
  transcribing: { label: 'Reading Speech', tone: 'ok', icon: 'pulse-outline' },
  awaiting_confirmation: { label: 'Check Text', tone: 'warn', icon: 'create-outline' },
  analysing: { label: 'Thinking', tone: 'ok', icon: 'sparkles-outline' },
  generating_speech: { label: 'Making Voice', tone: 'ok', icon: 'volume-medium-outline' },
  playing_response: { label: 'Speaking', tone: 'ok', icon: 'volume-high' },
  waiting_for_student: { label: 'Your Turn', tone: 'neutral', icon: 'chatbubble-ellipses-outline' },
  paused: { label: 'Paused', tone: 'warn', icon: 'pause-circle' },
  completed: { label: 'Done', tone: 'ok', icon: 'checkmark-done-circle' },
  error: { label: 'Try Again', tone: 'error', icon: 'alert-circle' },
};

export function VoiceStateBar({
  interactionState,
  learningMode,
  languageMode,
  turnCount,
  maxTurns,
  disabledModeSwitch,
  onSwitchMode,
}: {
  interactionState: VoiceInteractionState;
  learningMode: LearningMode;
  languageMode: LanguagePreference;
  turnCount: number;
  maxTurns: number;
  disabledModeSwitch?: boolean;
  onSwitchMode: (nextMode: LearningMode) => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const display = STATE_DISPLAY[interactionState] ?? STATE_DISPLAY.idle;

  return (
    <View style={styles.bar}>
      <View style={styles.rowBetween}>
        <View style={styles.pillGroup}>
          <StatusPill label={display.label} tone={display.tone} icon={display.icon} />
          <StatusPill label={languageMode.toUpperCase()} tone="neutral" icon="globe-outline" />
        </View>
        <Text style={styles.counter}>
          TURN {turnCount} / {maxTurns}
        </Text>
      </View>

      <View style={styles.modeRow}>
        <Text style={styles.modeLabel}>MODE</Text>
        <View style={styles.modeToggle}>
          {(['teaching', 'diagnostic'] as LearningMode[]).map((mode) => {
            const active = learningMode === mode;
            const iconName: keyof typeof Ionicons.glyphMap =
              mode === 'teaching' ? 'school-outline' : 'checkmark-done-outline';
            return (
              <Pressable
                key={mode}
                disabled={disabledModeSwitch}
                onPress={() => onSwitchMode(mode)}
                style={[
                  styles.modeChip,
                  active && styles.modeChipActive,
                  disabledModeSwitch && styles.modeChipDisabled,
                ]}
              >
                <Ionicons
                  name={iconName}
                  size={13}
                  color={active ? colors.onPrimary : colors.ink}
                />
                <Text style={[styles.modeChipText, active && styles.modeChipTextActive]}>
                  {mode === 'teaching' ? 'Teaching' : 'Diagnostic'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    bar: {
      borderWidth: 1,
      borderColor: colors.hairline,
      borderRadius: DESIGN_TOKENS.rounded.md,
      backgroundColor: colors.canvasElevated,
      padding: DESIGN_TOKENS.spacing.sm,
      gap: DESIGN_TOKENS.spacing.xs,
    },
    rowBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: DESIGN_TOKENS.spacing.xs,
      flexWrap: 'wrap',
    },
    pillGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexWrap: 'wrap',
    },
    counter: {
      fontFamily: 'SpaceMono',
      fontSize: 11,
      color: colors.mute,
      letterSpacing: 0.4,
    },
    modeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: DESIGN_TOKENS.spacing.xs,
    },
    modeLabel: {
      fontFamily: 'SpaceMono',
      fontSize: 10,
      color: colors.mute,
      letterSpacing: 0.5,
    },
    modeToggle: {
      flexDirection: 'row',
      gap: 6,
    },
    modeChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderWidth: 1,
      borderColor: colors.hairline,
      borderRadius: DESIGN_TOKENS.rounded.sm,
      paddingHorizontal: 10,
      paddingVertical: 5,
      backgroundColor: colors.canvas,
    },
    modeChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    modeChipDisabled: {
      opacity: 0.5,
    },
    modeChipText: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.ink,
    },
    modeChipTextActive: {
      color: colors.onPrimary,
    },
  });
