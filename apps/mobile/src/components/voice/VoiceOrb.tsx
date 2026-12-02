import React, { useEffect } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Platform, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { type ThemeColors, type VoiceInteractionState } from '@arete/shared';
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

interface PhasePalette {
  coreGradient: string;
  coreSolid: string;
  ringPrimary: string;
  ringSecondary: string;
  ringInnerFill: string;
  glowRgb: string;
}

function getPhasePalette(phase: OrbVisualPhase): PhasePalette {
  switch (phase) {
    case 'thinking':
      return {
        coreGradient: 'linear-gradient(180deg, #8B5CF6 0%, #6D28D9 100%)',
        coreSolid: '#7C3AED',
        ringPrimary: '#8B5CF6',
        ringSecondary: '#A78BFA',
        ringInnerFill: 'rgba(139, 92, 246, 0.05)',
        glowRgb: '139, 92, 246',
      };
    case 'speaking':
      return {
        coreGradient: 'linear-gradient(180deg, #3B82F6 0%, #1D4ED8 100%)',
        coreSolid: '#2563EB',
        ringPrimary: '#3B82F6',
        ringSecondary: '#60A5FA',
        ringInnerFill: 'rgba(59, 130, 246, 0.05)',
        glowRgb: '59, 130, 246',
      };
    case 'paused':
      return {
        coreGradient: 'linear-gradient(180deg, #F59E0B 0%, #D97706 100%)',
        coreSolid: '#F59E0B',
        ringPrimary: '#F59E0B',
        ringSecondary: '#FBBF24',
        ringInnerFill: 'rgba(245, 158, 11, 0.04)',
        glowRgb: '245, 158, 11',
      };
    case 'completed':
      return {
        coreGradient: 'linear-gradient(180deg, #10B981 0%, #059669 100%)',
        coreSolid: '#10B981',
        ringPrimary: '#10B981',
        ringSecondary: '#34D399',
        ringInnerFill: 'rgba(16, 185, 129, 0.04)',
        glowRgb: '16, 185, 129',
      };
    case 'error':
      return {
        coreGradient: 'linear-gradient(180deg, #EF4444 0%, #B91C1C 100%)',
        coreSolid: '#DC2626',
        ringPrimary: '#EF4444',
        ringSecondary: '#F87171',
        ringInnerFill: 'rgba(239, 68, 68, 0.05)',
        glowRgb: '239, 68, 68',
      };
    case 'listening':
    case 'idle':
    default:
      return {
        coreGradient: 'linear-gradient(180deg, #F4625A 0%, #D63B34 100%)',
        coreSolid: '#EB4B43',
        ringPrimary: '#F2554D',
        ringSecondary: '#F58B6C',
        ringInnerFill: 'rgba(242, 85, 77, 0.03)',
        glowRgb: '242, 85, 77',
      };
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
  const { isDark } = useTheme();
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();
  const phase = resolveOrbPhase(interactionState);
  const palette = getPhasePalette(phase);

  const coreScale = useSharedValue(1);
  const outerScale = useSharedValue(phase === 'listening' ? 1 : 0.96);
  const outerOpacity = useSharedValue(phase === 'listening' ? 0.34 : 0.14);
  const midScale = useSharedValue(phase === 'listening' ? 1 : 0.96);
  const midOpacity = useSharedValue(phase === 'listening' ? 0.5 : 0.22);
  const innerScale = useSharedValue(phase === 'listening' ? 1 : 0.96);
  const innerOpacity = useSharedValue(phase === 'listening' ? 0.72 : 0.34);
  const glowOpacity = useSharedValue(phase === 'listening' ? 0.26 : 0.14);
  const orbitDeg = useSharedValue(0);

  // Concentric breathing, standby contraction, and phase transitions
  useEffect(() => {
    cancelAnimation(coreScale);
    cancelAnimation(outerScale);
    cancelAnimation(outerOpacity);
    cancelAnimation(midScale);
    cancelAnimation(midOpacity);
    cancelAnimation(innerScale);
    cancelAnimation(innerOpacity);
    cancelAnimation(glowOpacity);
    cancelAnimation(orbitDeg);

    const ringFloorBoost = isDark ? 0 : 0.06;

    if (reducedMotion) {
      const active = phase === 'listening' || phase === 'speaking';
      coreScale.value = 1;
      outerScale.value = active ? 1.02 : 0.96;
      outerOpacity.value = (active ? 0.38 : 0.14) + ringFloorBoost;
      midScale.value = active ? 1.01 : 0.96;
      midOpacity.value = (active ? 0.56 : 0.22) + ringFloorBoost;
      innerScale.value = active ? 1 : 0.96;
      innerOpacity.value = (active ? 0.8 : 0.34) + ringFloorBoost;
      glowOpacity.value = active ? 0.24 : 0.1;
      orbitDeg.value = 0;
      return;
    }

    if (phase === 'idle') {
      orbitDeg.value = 0;
      coreScale.value = withTiming(1, { duration: 300 });
      outerScale.value = withTiming(0.96, { duration: 450, easing: Easing.out(Easing.cubic) });
      midScale.value = withTiming(0.96, { duration: 450, easing: Easing.out(Easing.cubic) });
      innerScale.value = withTiming(0.96, { duration: 450, easing: Easing.out(Easing.cubic) });
      outerOpacity.value = withTiming(0.12 + ringFloorBoost, { duration: 450 });
      midOpacity.value = withTiming(0.2 + ringFloorBoost, { duration: 450 });
      innerOpacity.value = withTiming(0.32 + ringFloorBoost, { duration: 450 });
      glowOpacity.value = withTiming(isDark ? 0.14 : 0.1, { duration: 450 });
    } else if (phase === 'listening') {
      orbitDeg.value = 0;
      glowOpacity.value = withTiming(isDark ? 0.28 : 0.2, { duration: 300 });

      if (!hasLiveMicMetering) {
        coreScale.value = withSpring(1.02, { damping: 16, stiffness: 160 });
        outerScale.value = withRepeat(
          withSequence(
            withTiming(1.045, { duration: 1700, easing: Easing.inOut(Easing.cubic) }),
            withTiming(1, { duration: 1700, easing: Easing.inOut(Easing.cubic) })
          ),
          -1,
          false
        );
        outerOpacity.value = withRepeat(
          withSequence(
            withTiming(0.48 + ringFloorBoost, { duration: 1700, easing: Easing.inOut(Easing.cubic) }),
            withTiming(0.28 + ringFloorBoost, { duration: 1700, easing: Easing.inOut(Easing.cubic) })
          ),
          -1,
          false
        );
        midScale.value = withDelay(
          250,
          withRepeat(
            withSequence(
              withTiming(1.03, { duration: 1300, easing: Easing.inOut(Easing.cubic) }),
              withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.cubic) })
            ),
            -1,
            false
          )
        );
        midOpacity.value = withDelay(
          250,
          withRepeat(
            withSequence(
              withTiming(0.7 + ringFloorBoost, { duration: 1300, easing: Easing.inOut(Easing.cubic) }),
              withTiming(0.45 + ringFloorBoost, { duration: 1300, easing: Easing.inOut(Easing.cubic) })
            ),
            -1,
            false
          )
        );
        innerScale.value = withDelay(
          100,
          withRepeat(
            withSequence(
              withTiming(1.018, { duration: 1050, easing: Easing.inOut(Easing.cubic) }),
              withTiming(1, { duration: 1050, easing: Easing.inOut(Easing.cubic) })
            ),
            -1,
            false
          )
        );
        innerOpacity.value = withDelay(
          100,
          withRepeat(
            withSequence(
              withTiming(0.95, { duration: 1050, easing: Easing.inOut(Easing.cubic) }),
              withTiming(0.72, { duration: 1050, easing: Easing.inOut(Easing.cubic) })
            ),
            -1,
            false
          )
        );
      }
    } else if (phase === 'thinking') {
      coreScale.value = withSpring(0.95, { damping: 16, stiffness: 150 });
      outerScale.value = withTiming(1, { duration: 300 });
      midScale.value = withTiming(1, { duration: 300 });
      innerScale.value = withTiming(1, { duration: 300 });
      outerOpacity.value = withTiming(0.22 + ringFloorBoost, { duration: 300 });
      midOpacity.value = withTiming(0.36 + ringFloorBoost, { duration: 300 });
      innerOpacity.value = withTiming(0.58 + ringFloorBoost, { duration: 300 });
      glowOpacity.value = withTiming(0.24, { duration: 300 });
      orbitDeg.value = withRepeat(
        withTiming(360, { duration: 1900, easing: Easing.linear }),
        -1,
        false
      );
    } else if (phase === 'speaking') {
      orbitDeg.value = 0;
      if (!hasLivePlaybackSamples) {
        const active = isPlaybackPlaying;
        coreScale.value = withTiming(active ? 1.03 : 1, { duration: 220 });
        outerScale.value = withTiming(active ? 1.05 : 1, { duration: 220 });
        midScale.value = withTiming(active ? 1.03 : 1, { duration: 220 });
        innerScale.value = withTiming(active ? 1.02 : 1, { duration: 220 });
        outerOpacity.value = withTiming(active ? 0.45 : 0.22, { duration: 220 });
        midOpacity.value = withTiming(active ? 0.65 : 0.34, { duration: 220 });
        innerOpacity.value = withTiming(active ? 0.88 : 0.5, { duration: 220 });
        glowOpacity.value = withTiming(active ? 0.28 : 0.16, { duration: 220 });
      }
    } else {
      orbitDeg.value = 0;
      coreScale.value = withTiming(1, { duration: 220 });
      outerScale.value = withTiming(0.97, { duration: 240 });
      midScale.value = withTiming(0.97, { duration: 240 });
      innerScale.value = withTiming(0.98, { duration: 240 });
      outerOpacity.value = withTiming(phase === 'error' ? 0.34 : 0.18, { duration: 240 });
      midOpacity.value = withTiming(phase === 'error' ? 0.48 : 0.28, { duration: 240 });
      innerOpacity.value = withTiming(phase === 'error' ? 0.68 : 0.42, { duration: 240 });
      glowOpacity.value = withTiming(0.18, { duration: 240 });
    }
  }, [
    phase,
    isDark,
    reducedMotion,
    hasLiveMicMetering,
    hasLivePlaybackSamples,
    isPlaybackPlaying,
    coreScale,
    outerScale,
    outerOpacity,
    midScale,
    midOpacity,
    innerScale,
    innerOpacity,
    glowOpacity,
    orbitDeg,
  ]);

  // Direct audio-reactive drive from genuine mic dBFS metering
  useEffect(() => {
    if (reducedMotion || phase !== 'listening' || !hasLiveMicMetering) return;
    coreScale.value = withTiming(1 + micLevel * 0.1, { duration: 75 });
    innerScale.value = withTiming(1 + micLevel * 0.08, { duration: 75 });
    midScale.value = withTiming(1.01 + micLevel * 0.12, { duration: 75 });
    outerScale.value = withTiming(1.02 + micLevel * 0.16, { duration: 75 });
    innerOpacity.value = withTiming(0.68 + micLevel * 0.3, { duration: 75 });
    midOpacity.value = withTiming(0.45 + micLevel * 0.4, { duration: 75 });
    outerOpacity.value = withTiming(0.28 + micLevel * 0.45, { duration: 75 });
  }, [
    phase,
    hasLiveMicMetering,
    micLevel,
    reducedMotion,
    coreScale,
    innerScale,
    midScale,
    outerScale,
    innerOpacity,
    midOpacity,
    outerOpacity,
  ]);

  // Direct audio-reactive drive from genuine playback sample RMS energy
  useEffect(() => {
    if (reducedMotion || phase !== 'speaking' || !hasLivePlaybackSamples) return;
    const activeLevel = isPlaybackPlaying ? playbackLevel : 0;
    coreScale.value = withTiming(1 + activeLevel * 0.09, { duration: 75 });
    innerScale.value = withTiming(1 + activeLevel * 0.06, { duration: 75 });
    midScale.value = withTiming(1.01 + activeLevel * 0.1, { duration: 75 });
    outerScale.value = withTiming(1.02 + activeLevel * 0.14, { duration: 75 });
    innerOpacity.value = withTiming(0.55 + activeLevel * 0.4, { duration: 75 });
    midOpacity.value = withTiming(0.36 + activeLevel * 0.45, { duration: 75 });
    outerOpacity.value = withTiming(0.22 + activeLevel * 0.45, { duration: 75 });
  }, [
    phase,
    hasLivePlaybackSamples,
    playbackLevel,
    isPlaybackPlaying,
    reducedMotion,
    coreScale,
    innerScale,
    midScale,
    outerScale,
    innerOpacity,
    midOpacity,
    outerOpacity,
  ]);

  const outerAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: outerScale.value }],
    opacity: outerOpacity.value,
  }));

  const midAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: midScale.value }],
    opacity: midOpacity.value,
  }));

  const innerAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: innerScale.value }],
    opacity: innerOpacity.value,
  }));

  const glowAnimStyle = useAnimatedStyle(() => ({
    opacity: glowOpacity.value,
  }));

  const coreAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: coreScale.value }],
  }));

  const orbitAnimStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${orbitDeg.value}deg` }],
  }));

  const webGlowStyle = Platform.select<ViewStyle>({
    web: {
      backgroundImage: `radial-gradient(circle, rgba(${palette.glowRgb}, 0.24) 0%, rgba(${palette.glowRgb}, 0.05) 48%, transparent 72%)`,
    } as unknown as ViewStyle,
    default: {
      backgroundColor: `rgba(${palette.glowRgb}, 0.12)`,
    },
  });

  const webCoreSurfaceStyle = Platform.select<ViewStyle>({
    web: {
      backgroundImage: palette.coreGradient,
      boxShadow: `0 12px 32px -6px rgba(${palette.glowRgb}, 0.45), inset 0 1px 1px rgba(255,255,255,0.28), inset 0 -2px 6px rgba(0,0,0,0.22)`,
      transition: 'transform 200ms ease-out, box-shadow 200ms ease-out',
    } as unknown as ViewStyle,
    default: {
      backgroundColor: palette.coreSolid,
      shadowColor: palette.ringPrimary,
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.42,
      shadowRadius: 24,
      elevation: 8,
    },
  });

  const iconName: keyof typeof Ionicons.glyphMap =
    phase === 'thinking'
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

  return (
    <View style={styles.stage} pointerEvents="box-none">
      {/* Subtle ambient radial depth behind the orb */}
      <Animated.View
        pointerEvents="none"
        style={[styles.ambientGlow, webGlowStyle, glowAnimStyle]}
      />

      {/* Outer acoustic ring */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.ringOuter,
          { borderColor: palette.ringPrimary },
          outerAnimStyle,
        ]}
      />

      {/* Middle warm-coral ring */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.ringMid,
          { borderColor: palette.ringSecondary },
          midAnimStyle,
        ]}
      />

      {/* Inner precision ring */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.ringInner,
          {
            borderColor: palette.ringPrimary,
            backgroundColor: palette.ringInnerFill,
          },
          innerAnimStyle,
        ]}
      />

      {/* Calm orbital sweep arc during speech / AI processing */}
      {phase === 'thinking' ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.orbitRing,
            {
              borderTopColor: palette.ringPrimary,
              borderRightColor: palette.ringSecondary,
            },
            orbitAnimStyle,
          ]}
        />
      ) : null}

      {/* Core tactile circular orb button */}
      <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={{
          busy: phase === 'listening' || phase === 'thinking',
          selected: phase === 'listening',
          disabled: Boolean(disabled),
        }}
        testID="voice-central-orb"
        style={({ pressed }) => [
          styles.orbTouch,
          pressed && !disabled && styles.orbPressed,
        ]}
      >
        <Animated.View
          style={[styles.orbCore, webCoreSurfaceStyle, coreAnimStyle]}
        >
          {phase === 'listening' ? (
            <View style={styles.stopSquare} />
          ) : (
            <Ionicons
              name={iconName}
              size={32}
              color="#FFFFFF"
              style={phase === 'paused' ? { marginLeft: 3 } : undefined}
            />
          )}
        </Animated.View>
      </Pressable>
    </View>
  );
}

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    stage: {
      width: 244,
      height: 244,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ambientGlow: {
      position: 'absolute',
      width: 280,
      height: 280,
      borderRadius: 9999,
    },
    ringOuter: {
      position: 'absolute',
      width: 228,
      height: 228,
      borderRadius: 9999,
      borderWidth: 1,
    },
    ringMid: {
      position: 'absolute',
      width: 188,
      height: 188,
      borderRadius: 9999,
      borderWidth: 1,
    },
    ringInner: {
      position: 'absolute',
      width: 148,
      height: 148,
      borderRadius: 9999,
      borderWidth: 1,
    },
    orbitRing: {
      position: 'absolute',
      width: 148,
      height: 148,
      borderRadius: 9999,
      borderWidth: 2,
      borderBottomColor: 'transparent',
      borderLeftColor: 'transparent',
    },
    orbTouch: {
      width: 116,
      height: 116,
      borderRadius: 9999,
      alignItems: 'center',
      justifyContent: 'center',
      ...Platform.select({
        web: {
          cursor: 'pointer',
        } as unknown as ViewStyle,
        default: {},
      }),
    },
    orbPressed: {
      transform: [{ scale: 0.96 }],
    },
    orbCore: {
      width: 104,
      height: 104,
      borderRadius: 9999,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stopSquare: {
      width: 22,
      height: 22,
      borderRadius: 6,
      backgroundColor: '#FFFFFF',
    },
  });
