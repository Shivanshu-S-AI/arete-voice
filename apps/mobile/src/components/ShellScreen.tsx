import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DESIGN_TOKENS, type ThemeColors } from '@arete/shared';
import { ThemeToggleButton, useTheme, useThemedStyles } from '@/src/lib/themeContext';

interface ShellScreenProps {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: React.ReactNode;
}

export function ShellScreen({
  eyebrow = 'ARETE · STUDENT',
  title,
  subtitle,
  headerRight,
  refreshing = false,
  onRefresh,
  children,
}: ShellScreenProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <SafeAreaView style={styles.safeArea} edges={['left', 'right', 'top']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.ink}
            />
          ) : undefined
        }
      >
        <View style={styles.inner}>
          <View style={styles.headerRow}>
            <View style={styles.headerTextCol}>
              <Text style={styles.eyebrow}>{eyebrow}</Text>
              <Text style={styles.title}>{title}</Text>
              {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
            </View>
            <View style={styles.headerRight}>
              {headerRight}
              <ThemeToggleButton />
            </View>
          </View>

          <View style={styles.body}>{children}</View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.canvas,
    },
    scrollContent: {
      padding: DESIGN_TOKENS.spacing.md,
      paddingBottom: DESIGN_TOKENS.spacing['2xl'],
      alignItems: 'center',
    },
    inner: {
      width: '100%',
      maxWidth: 680,
      gap: DESIGN_TOKENS.spacing.md,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: DESIGN_TOKENS.spacing.sm,
      paddingBottom: DESIGN_TOKENS.spacing.xxs,
    },
    headerTextCol: {
      flex: 1,
      gap: DESIGN_TOKENS.spacing.xxs,
    },
    headerRight: {
      paddingTop: 2,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    eyebrow: {
      fontFamily: 'SpaceMono',
      fontSize: DESIGN_TOKENS.typography.monoEyebrow.fontSize,
      fontWeight: DESIGN_TOKENS.typography.monoEyebrow.fontWeight,
      lineHeight: DESIGN_TOKENS.typography.monoEyebrow.lineHeight,
      color: colors.mute,
      textTransform: 'uppercase',
    },
    title: {
      fontSize: DESIGN_TOKENS.typography.headingLg.fontSize,
      fontWeight: DESIGN_TOKENS.typography.headingLg.fontWeight,
      lineHeight: DESIGN_TOKENS.typography.headingLg.lineHeight,
      letterSpacing: DESIGN_TOKENS.typography.headingLg.letterSpacing,
      color: colors.ink,
    },
    subtitle: {
      fontSize: DESIGN_TOKENS.typography.bodyMd.fontSize,
      lineHeight: DESIGN_TOKENS.typography.bodyMd.lineHeight,
      color: colors.body,
    },
    body: {
      gap: DESIGN_TOKENS.spacing.md,
    },
  });
