import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { DESIGN_TOKENS } from '@arete/shared';
import { useTheme } from '@/src/lib/themeContext';

type Tone = 'neutral' | 'ok' | 'warn' | 'error';

export function StatusPill({
  label,
  tone = 'neutral',
  icon,
}: {
  label: string;
  tone?: Tone;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  const { colors } = useTheme();
  const toneMap: Record<Tone, { bg: string; border: string; text: string }> = {
    neutral: {
      bg: colors.hairlineSoft,
      border: colors.hairline,
      text: colors.body,
    },
    ok: {
      bg: colors.linkSoft,
      border: colors.link,
      text: colors.linkDeep,
    },
    warn: {
      bg: colors.warningSoft,
      border: colors.warning,
      text: colors.warningDeep,
    },
    error: {
      bg: colors.errorSoft,
      border: colors.error,
      text: colors.errorDeep,
    },
  };
  const palette = toneMap[tone];

  return (
    <View style={[styles.pill, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      {icon ? <Ionicons name={icon} size={12} color={palette.text} /> : null}
      <Text style={[styles.text, { color: palette.text }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    borderWidth: 1,
    paddingHorizontal: DESIGN_TOKENS.spacing.xs,
    paddingVertical: 2,
  },
  text: {
    fontSize: DESIGN_TOKENS.typography.bodySm.fontSize,
    fontWeight: '500',
    lineHeight: DESIGN_TOKENS.typography.bodySm.lineHeight,
  },
});
