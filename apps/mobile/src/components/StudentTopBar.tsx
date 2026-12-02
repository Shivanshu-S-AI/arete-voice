import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { fetchAiServiceHealth } from '@/src/lib/api';
import { useStudentSurface } from '@/src/lib/studentSurface';
import { ThemeToggleButton } from '@/src/lib/themeContext';

export function StudentTopBar({
  section,
  showOnlineStatus = true,
  rightExtra,
}: {
  section: string;
  showOnlineStatus?: boolean;
  rightExtra?: React.ReactNode;
}) {
  const surface = useStudentSurface();
  const { width } = useWindowDimensions();
  const isWide = width >= 760;

  const healthQuery = useQuery({
    queryKey: ['ai-health'],
    queryFn: fetchAiServiceHealth,
    enabled: showOnlineStatus,
  });

  const isOnline = healthQuery.isSuccess;
  const healthColors = isOnline ? surface.tones.success : surface.tones.neutral;

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: surface.headerBg,
          borderBottomColor: surface.subtleBorder,
        },
      ]}
    >
      <View style={[styles.inner, { paddingHorizontal: isWide ? 28 : 16 }]}>
        <View style={styles.brandRow}>
          <View
            style={[
              styles.brandBadge,
              { backgroundColor: surface.isDark ? '#FFFFFF' : '#171717' },
            ]}
          >
            <Ionicons
              name="school"
              size={14}
              color={surface.isDark ? '#0B0D11' : '#FFFFFF'}
            />
          </View>
          <Text style={[styles.brandName, { color: surface.headingInk }]}>Arete</Text>
          <Text style={[styles.slash, { color: surface.monoMute }]}>/</Text>
          <Text
            numberOfLines={1}
            style={[
              styles.sectionLabel,
              { color: surface.monoMute, fontFamily: surface.monoFont },
            ]}
          >
            {section}
          </Text>
        </View>

        <View style={styles.right}>
          {rightExtra}
          {showOnlineStatus ? (
            <View
              style={[
                styles.healthPill,
                {
                  backgroundColor: healthColors.bg,
                  borderColor: healthColors.border,
                },
              ]}
            >
              <Ionicons
                name={isOnline ? 'checkmark-circle-outline' : 'cloud-offline-outline'}
                size={13}
                color={healthColors.text}
              />
              <Text style={[styles.healthText, { color: healthColors.text }]}>
                {isOnline ? 'Online' : healthQuery.isLoading ? 'Checking...' : 'Offline'}
              </Text>
            </View>
          ) : null}
          <ThemeToggleButton />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderBottomWidth: 1,
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: 1120,
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
    flexShrink: 1,
  },
  brandBadge: {
    width: 26,
    height: 26,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandName: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  slash: {
    fontSize: 14,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '500',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    flexShrink: 1,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  healthPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9999,
    borderWidth: 1,
  },
  healthText: {
    fontSize: 12,
    fontWeight: '500',
  },
});
