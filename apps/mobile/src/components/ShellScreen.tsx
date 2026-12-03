import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StudentTopBar } from '@/src/components/StudentTopBar';
import { useResponsiveLayout } from '@/src/lib/responsive';
import { useStudentSurface } from '@/src/lib/studentSurface';

interface ShellScreenProps {
  eyebrow?: string;
  section?: string;
  title: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  maxWidth?: number;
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
  maxWidth,
  refreshing = false,
  onRefresh,
  children,
}: ShellScreenProps) {
  const surface = useStudentSurface();
  const { isMobile, isDesktop, isFullDesktop, pagePaddingX, pagePaddingTop } =
    useResponsiveLayout();
  const resolvedMaxWidth = maxWidth ?? (isFullDesktop ? 1320 : 1120);

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: surface.pageBg }]}
      edges={['left', 'right', 'top']}
    >
      <StudentTopBar
        section={section ?? deriveSectionFromEyebrow(eyebrow)}
        maxWidth={resolvedMaxWidth}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: pagePaddingX,
            paddingTop: pagePaddingTop,
            paddingBottom: isDesktop ? 56 : 48,
          },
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
        <View style={[styles.inner, { maxWidth: resolvedMaxWidth }]}>
          <View style={[styles.headerRow, isMobile && styles.headerRowCompact]}>
            <View style={styles.headerTextCol}>
              {eyebrow?.trim() ? (
                <Text
                  style={[
                    styles.eyebrow,
                    { color: surface.monoMute, fontFamily: surface.monoFont },
                  ]}
                >
                  {eyebrow}
                </Text>
              ) : null}
              <Text
                style={[
                  styles.title,
                  isDesktop && styles.titleDesktop,
                  { color: surface.headingInk },
                ]}
              >
                {title}
              </Text>
              {subtitle ? (
                <Text style={[styles.subtitle, { color: surface.mutedInk }]}>{subtitle}</Text>
              ) : null}
            </View>
            {headerRight ? <View style={styles.headerRight}>{headerRight}</View> : null}
          </View>

          <View style={[styles.body, isDesktop && styles.bodyDesktop]}>{children}</View>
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
    alignItems: 'center',
  },
  inner: {
    width: '100%',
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
    fontWeight: '500',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 30,
    fontWeight: '700',
    lineHeight: 36,
    letterSpacing: -0.85,
  },
  titleDesktop: {
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -1.05,
  },
  subtitle: {
    fontSize: 14.5,
    fontWeight: '400',
    lineHeight: 22,
  },
  body: {
    gap: 20,
  },
  bodyDesktop: {
    gap: 24,
  },
});
