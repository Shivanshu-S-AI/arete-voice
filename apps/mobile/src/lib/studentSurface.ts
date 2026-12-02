import { Platform, type ViewStyle } from 'react-native';
import { type ThemeColors } from '@arete/shared';
import { useTheme } from '@/src/lib/themeContext';

export interface StudentSurfaceTokens {
  isDark: boolean;
  pageBg: string;
  headerBg: string;
  cardBg: string;
  nestedBg: string;
  itemBg: string;
  subtleBorder: string;
  hairlineSep: string;
  headingInk: string;
  mutedInk: string;
  monoMute: string;
  monoFont: string;
  pointerCursor: ViewStyle;
  tones: {
    success: { bg: string; border: string; text: string };
    info: { bg: string; border: string; text: string };
    warning: { bg: string; border: string; text: string };
    danger: { bg: string; border: string; text: string };
    neutral: { bg: string; border: string; text: string };
  };
}

export function getStudentSurfaceTokens(
  colors: ThemeColors,
  isDark: boolean
): StudentSurfaceTokens {
  return {
    isDark,
    pageBg: isDark ? '#0B0D11' : colors.canvas,
    headerBg: isDark ? '#0E1015' : colors.canvasElevated,
    cardBg: isDark ? '#121419' : colors.canvasElevated,
    nestedBg: isDark ? '#0D0F14' : colors.canvas,
    itemBg: isDark ? '#161920' : colors.canvasElevated,
    subtleBorder: isDark ? 'rgba(255,255,255,0.08)' : colors.hairline,
    hairlineSep: isDark ? 'rgba(255,255,255,0.07)' : colors.hairline,
    headingInk: isDark ? '#F3F4F6' : colors.ink,
    mutedInk: isDark ? '#8E96A4' : colors.body,
    monoMute: isDark ? '#7D8594' : colors.mute,
    monoFont: Platform.select({
      ios: 'Menlo',
      android: 'monospace',
      web: 'JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace',
      default: 'SpaceMono',
    }),
    pointerCursor: Platform.select<ViewStyle>({
      web: { cursor: 'pointer' } as unknown as ViewStyle,
      default: {},
    }),
    tones: {
      success: {
        bg: isDark ? '#092215' : '#ECFDF5',
        border: isDark ? 'rgba(22,163,74,0.6)' : '#86EFAC',
        text: isDark ? '#46E088' : '#15803D',
      },
      info: {
        bg: isDark ? '#0B1D33' : '#EFF6FF',
        border: isDark ? 'rgba(0,112,243,0.65)' : '#93C5FD',
        text: isDark ? '#52A8FF' : '#0761D1',
      },
      warning: {
        bg: isDark ? '#281B08' : '#FFFBEB',
        border: isDark ? 'rgba(245,166,35,0.65)' : '#FCD34D',
        text: isDark ? '#FFB84D' : '#B45309',
      },
      danger: {
        bg: isDark ? '#291214' : '#FEF2F2',
        border: isDark ? 'rgba(229,72,77,0.65)' : '#FCA5A5',
        text: isDark ? '#FF8B8E' : '#B91C1C',
      },
      neutral: {
        bg: isDark ? '#1B1E26' : colors.hairlineSoft,
        border: isDark ? 'rgba(255,255,255,0.10)' : colors.hairline,
        text: isDark ? '#9CA3B0' : colors.body,
      },
    },
  };
}

export function useStudentSurface(): StudentSurfaceTokens {
  const { colors, isDark } = useTheme();
  return getStudentSurfaceTokens(colors, isDark);
}
