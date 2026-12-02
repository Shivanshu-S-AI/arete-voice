import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StudentTopBar } from '@/src/components/StudentTopBar';
import { useStudentSurface } from '@/src/lib/studentSurface';

interface ShellScreenProps {
  eyebrow?: string;
  section?: string;
  title: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: React.ReactNode;
}

function deriveSectionFromEyebrow(eyebrow: string): string {
  const cleaned = eyebrow.replace(/^ARETE\s*[·/]\s*/i, '').trim();
  return cleaned || 'STUDENT';
}

export function ShellScreen({
  eyebrow = 'ARETE · STUDENT',
  section,
  title,
  subtitle,
  headerRight,
  refreshing = false,
  onRefresh,
  children,
}: ShellScreenProps) {
  const surface = useStudentSurface();
  const { width } = useWindowDimensions();
  const isWide = width >= 760;

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: surface.pageBg }]}
      edges={['left', 'right', 'top']}
    >
      <StudentTopBar section={section ?? deriveSectionFromEyebrow(eyebrow)} />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: isWide ? 28 : 16, paddingTop: isWide ? 28 : 20 },
        ]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={surface.headingInk}
            />
          ) : undefined
        }
      >
        <View style={styles.inner}>
          <View style={[styles.headerRow, !isWide && styles.headerRowCompact]}>
            <View style={styles.headerTextCol}>
              <Text
                style={[
                  styles.eyebrow,
                  { color: surface.monoMute, fontFamily: surface.monoFont },
                ]}
              >
                {eyebrow}
              </Text>
              <Text style={[styles.title, { color: surface.headingInk }]}>{title}</Text>
              {subtitle ? (
                <Text style={[styles.subtitle, { color: surface.mutedInk }]}>{subtitle}</Text>
              ) : null}
            </View>
            {headerRight ? <View style={styles.headerRight}>{headerRight}</View> : null}
          </View>

          <View style={styles.body}>{children}</View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 48,
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: 1120,
    gap: 24,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 16,
    flexWrap: 'wrap',
  },
  headerRowCompact: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  headerTextCol: {
    flex: 1,
    minWidth: 220,
    gap: 4,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  eyebrow: {
    fontSize: 11.5,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 32,
    fontWeight: '700',
    lineHeight: 38,
    letterSpacing: -0.9,
  },
  subtitle: {
    fontSize: 14.5,
    lineHeight: 21,
  },
  body: {
    gap: 20,
  },
});
