import React, { useEffect } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { DESIGN_TOKENS, type ThemeColors, type VoiceInteractionState } from '@arete/shared';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';

export type OrbVisualPhase =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'paused'
  | 'completed'
  | 'error';

export function resolveOrbPhase(state: VoiceInteractionState): OrbVisualPhase {
  switch (state) {
    case 'requesting_permission':
    case 'recording':
      return 'listening';
    case 'uploading':
    case 'transcribing':
    case 'analysing':
    case 'generating_speech':
      return 'thinking';
    case 'playing_response':
      return 'speaking';
    case 'paused':
      return 'paused';
    case 'completed':
      return 'completed';
    case 'error':
      return 'error';
    case 'idle':
    case 'waiting_for_student':
    case 'awaiting_confirmation':
    default:
      return 'idle';
  }
}

export function VoiceOrb({
  interactionState,
  micLevel,
  hasLiveMicMetering,
  playbackLevel,
  hasLivePlaybackSamples,
  isPlaybackPlaying,
  disabled,
  accessibilityLabel,
  accessibilityHint,
  onPress,
}: {
  interactionState: VoiceInteractionState;
  micLevel: number;
  hasLiveMicMetering: boolean;
  playbackLevel: number;
  hasLivePlaybackSamples: boolean;
  isPlaybackPlaying: boolean;
  disabled?: boolean;
  accessibilityLabel: string;
  accessibilityHint: string;
  onPress: () => void;
}) {
  const { colors, isDark } = useTheme();
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();
  const phase = resolveOrbPhase(interactionState);

  const coreScale = useSharedValue(1);
  const haloScale = useSharedValue(1);
  const haloOpacity = useSharedValue(0.32);
  const orbitDeg = useSharedValue(0);

  // Ambient & state transitions (respecting reduced-motion; never faking mic metering)
  useEffect(() => {
    cancelAnimation(coreScale);
    cancelAnimation(haloScale);
    cancelAnimation(haloOpacity);
    cancelAnimation(orbitDeg);

    if (reducedMotion) {
      coreScale.value = 1;
      haloScale.value = phase === 'listening' || phase === 'speaking' ? 1.06 : 1;
      haloOpacity.value = phase === 'listening' || phase === 'speaking' ? 0.5 : 0.25;
      orbitDeg.value = 0;
      return;
    }

    if (phase === 'idle') {
      orbitDeg.value = 0;
      coreScale.value = withRepeat(
        withSequence(
          withTiming(1.025, { duration: 1900, easing: Easing.inOut(Easing.sin) }),
          withTiming(1, { duration: 1900, easing: Easing.inOut(Easing.sin) })
        ),
        -1,
        false
      );
      haloScale.value = withRepeat(
        withSequence(
          withTiming(1.07, { duration: 1900, easing: Easing.inOut(Easing.sin) }),
          withTiming(1, { duration: 1900, easing: Easing.inOut(Easing.sin) })
        ),
        -1,
        false
      );
      haloOpacity.value = withTiming(0.28, { duration: 350 });
    } else if (phase === 'thinking') {
      coreScale.value = withSpring(0.94, { damping: 16, stiffness: 150 });
      haloScale.value = withTiming(1.02, { duration: 280 });
      haloOpacity.value = withTiming(0.45, { duration: 280 });
      orbitDeg.value = withRepeat(
        withTiming(360, { duration: 2200, easing: Easing.linear }),
        -1,
        false
      );
    } else if (phase === 'listening') {
      orbitDeg.value = 0;
      if (!hasLiveMicMetering) {
        // Honest static-ring transition when device/runtime lacks live dBFS metering
        coreScale.value = withSpring(1.03, { damping: 16, stiffness: 160 });
        haloScale.value = withTiming(1.08, { duration: 200 });
        haloOpacity.value = withTiming(0.45, { duration: 200 });
      }
    } else if (phase === 'speaking') {
      orbitDeg.value = 0;
      if (!hasLivePlaybackSamples) {
        // Drive speaking envelope directly from real playback state rather than fake oscillation
        const active = isPlaybackPlaying;
        coreScale.value = withTiming(active ? 1.03 : 1, { duration: 220 });
        haloScale.value = withTiming(active ? 1.09 : 1.01, { duration: 220 });
        haloOpacity.value = withTiming(active ? 0.5 : 0.24, { duration: 220 });
      }
    } else {
      orbitDeg.value = 0;
      coreScale.value = withTiming(1, { duration: 200 });
      haloScale.value = withTiming(1, { duration: 200 });
      haloOpacity.value = withTiming(phase === 'error' ? 0.42 : 0.2, { duration: 200 });
    }
  }, [
    phase,
    reducedMotion,
    hasLiveMicMetering,
    hasLivePlaybackSamples,
    isPlaybackPlaying,
    coreScale,
    haloScale,
    haloOpacity,
    orbitDeg,
  ]);

  // Direct audio-reactive drive from genuine mic dBFS metering
  useEffect(() => {
    if (reducedMotion || phase !== 'listening' || !hasLiveMicMetering) return;
    coreScale.value = withTiming(1 + micLevel * 0.14, { duration: 70 });
    haloScale.value = withTiming(1.05 + micLevel * 0.28, { duration: 70 });
    haloOpacity.value = withTiming(0.3 + micLevel * 0.55, { duration: 70 });
  }, [phase, hasLiveMicMetering, micLevel, reducedMotion, coreScale, haloScale, haloOpacity]);

  // Direct audio-reactive drive from genuine playback sample RMS energy
  useEffect(() => {
    if (reducedMotion || phase !== 'speaking' || !hasLivePlaybackSamples) return;
    const activeLevel = isPlaybackPlaying ? playbackLevel : 0;
    coreScale.value = withTiming(1 + activeLevel * 0.11, { duration: 70 });
    haloScale.value = withTiming(1.04 + activeLevel * 0.22, { duration: 70 });
    haloOpacity.value = withTiming(0.28 + activeLevel * 0.5, { duration: 70 });
  }, [
    phase,
    hasLivePlaybackSamples,
    playbackLevel,
    isPlaybackPlaying,
    reducedMotion,
    coreScale,
    haloScale,
    haloOpacity,
  ]);

  const haloAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: haloScale.value }],
    opacity: haloOpacity.value,
  }));

  const coreAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: coreScale.value }],
  }));

  const orbitAnimStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${orbitDeg.value}deg` }],
  }));

  const accentColor =
    phase === 'listening'
      ? colors.error
      : phase === 'error'
      ? colors.error
      : phase === 'paused'
      ? colors.warning
      : phase === 'thinking'
      ? colors.violet
      : colors.link;

  const secondaryAccent = phase === 'listening' ? colors.warning : DESIGN_TOKENS.colors.cyan;

  const iconName: keyof typeof Ionicons.glyphMap =
    phase === 'listening'
      ? 'stop'
      : phase === 'thinking'
      ? 'ellipsis-horizontal'
      : phase === 'speaking'
      ? 'volume-high-outline'
      : phase === 'paused'
      ? 'play'
      : phase === 'completed'
      ? 'checkmark'
      : phase === 'error'
      ? 'refresh-outline'
      : 'mic-outline';

  const coreBg =
    phase === 'listening'
      ? isDark
        ? '#1A1113'
        : '#FFF5F5'
      : phase === 'speaking'
      ? isDark
        ? '#0E1726'
        : '#F2F7FF'
      : phase === 'thinking'
      ? isDark
        ? '#171122'
        : '#F7F3FF'
      : colors.canvasElevated;

  return (
    <View style={styles.stage} pointerEvents="box-none">
      {/* Outer organic resonance halo */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.haloOuter,
          {
            borderColor: accentColor,
            backgroundColor: isDark ? `${accentColor}16` : `${accentColor}10`,
          },
          haloAnimStyle,
        ]}
      />

      {/* Mid accent aura ring (subtle Vercel gradient-inspired ring accent) */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.haloInner,
          {
            borderColor: phase === 'idle' ? colors.hairline : secondaryAccent,
          },
          coreAnimStyle,
        ]}
      />

      {/* Calm orbital sweep indicator during processing */}
      {phase === 'thinking' ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.orbitRing,
            {
              borderTopColor: colors.link,
              borderRightColor: colors.violet,
            },
            orbitAnimStyle,
          ]}
        />
      ) : null}

      {/* Primary circular pressable target */}
      <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={{
          busy: phase === 'listening' || phase === 'thinking',
          disabled: Boolean(disabled),
        }}
        testID="voice-central-orb"
        style={({ pressed }) => [
          styles.orbTouch,
          pressed && !disabled && styles.orbPressed,
        ]}
      >
        <Animated.View
          style={[
            styles.orbCore,
            {
              backgroundColor: coreBg,
              borderColor: phase === 'idle' ? colors.hairline : accentColor,
              shadowColor: accentColor,
            },
            coreAnimStyle,
          ]}
        >
          <View
            style={[
              styles.innerDisc,
              {
                backgroundColor:
                  phase === 'listening'
                    ? accentColor
                    : phase === 'speaking'
                    ? colors.link
                    : isDark
                    ? 'rgba(255,255,255,0.06)'
                    : 'rgba(23,23,23,0.04)',
              },
            ]}
          >
            <Ionicons
              name={iconName}
              size={34}
              color={
                phase === 'listening' || phase === 'speaking'
                  ? '#FFFFFF'
                  : phase === 'error'
                  ? colors.errorDeep
                  : colors.ink
              }
            />
          </View>
        </Animated.View>
      </Pressable>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    stage: {
      width: 240,
      height: 240,
      alignItems: 'center',
      justifyContent: 'center',
    },
    haloOuter: {
      position: 'absolute',
      width: 214,
      height: 214,
      borderRadius: 9999,
      borderWidth: 1,
    },
    haloInner: {
      position: 'absolute',
      width: 184,
      height: 184,
      borderRadius: 9999,
      borderWidth: 1,
      opacity: 0.45,
    },
    orbitRing: {
      position: 'absolute',
      width: 176,
      height: 176,
      borderRadius: 9999,
      borderWidth: 2,
      borderBottomColor: 'transparent',
      borderLeftColor: 'transparent',
    },
    orbTouch: {
      width: 180,
      height: 180,
      borderRadius: 9999,
      alignItems: 'center',
      justifyContent: 'center',
    },
    orbPressed: {
      opacity: 0.9,
      transform: [{ scale: 0.97 }],
    },
    orbCore: {
      width: 158,
      height: 158,
      borderRadius: 9999,
      borderWidth: 1.5,
      alignItems: 'center',
      justifyContent: 'center',
      ...Platform.select({
        web: {
          shadowOffset: { width: 0, height: 6 },
          shadowOpacity: 0.14,
          shadowRadius: 20,
        },
        default: {
          elevation: 3,
        },
      }),
    },
    innerDisc: {
      width: 82,
      height: 82,
      borderRadius: 9999,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
