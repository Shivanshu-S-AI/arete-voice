import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { useStudentSurface } from '@/src/lib/studentSurface';

export type StatusPillTone = 'neutral' | 'ok' | 'success' | 'warn' | 'error';

export function StatusPill({
  label,
  tone = 'neutral',
  icon,
}: {
  label: string;
  tone?: StatusPillTone;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  const surface = useStudentSurface();
  const palette =
    tone === 'success'
      ? surface.tones.success
      : tone === 'ok'
      ? surface.tones.info
      : tone === 'warn'
      ? surface.tones.warning
      : tone === 'error'
      ? surface.tones.danger
      : surface.tones.neutral;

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
    gap: 5,
    borderRadius: 9999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  text: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 16,
  },
});
