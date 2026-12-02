import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {
  DESIGN_TOKENS,
  DOCUMENT_STATUS_DISPLAY,
  type DocumentScope,
  type DocumentStatus,
  type ObjectiveMasteryStateValue,
  type ThemeColors,
} from '@arete/shared';
import { StatusPill } from '@/src/components/StatusPill';
import { useStudentSurface } from '@/src/lib/studentSurface';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';

export function HairlineCard({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const surface = useStudentSurface();
  const styles = useThemedStyles(createStyles);
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: surface.cardBg,
          borderColor: surface.subtleBorder,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function ActionButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  icon,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const isPrimary = variant === 'primary';
  const isDanger = variant === 'danger';
  const textColor = isPrimary
    ? colors.onPrimary
    : isDanger
    ? colors.errorDeep
    : colors.ink;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [
        styles.buttonBase,
        isPrimary
          ? styles.buttonPrimary
          : isDanger
          ? styles.buttonDanger
          : styles.buttonSecondary,
        (disabled || loading) && styles.buttonDisabled,
        pressed && styles.buttonPressed,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={textColor} />
      ) : (
        <View style={styles.buttonContent}>
          {icon ? <Ionicons name={icon} size={16} color={textColor} /> : null}
          <Text
            style={[
              styles.buttonText,
              isPrimary
                ? styles.buttonPrimaryText
                : isDanger
                ? styles.buttonDangerText
                : styles.buttonSecondaryText,
            ]}
          >
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

export function StateNoticeCard({
  title,
  message,
  tone = 'neutral',
  actionLabel,
  onAction,
}: {
  title: string;
  message: string;
  tone?: 'neutral' | 'error' | 'warn';
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <HairlineCard
      style={
        tone === 'error'
          ? { borderColor: colors.error, backgroundColor: colors.errorSoft }
          : tone === 'warn'
          ? { borderColor: colors.warning, backgroundColor: colors.warningSoft }
          : undefined
      }
    >
      <Text
        style={[
          styles.noticeTitle,
          tone === 'error'
            ? { color: colors.errorDeep }
            : tone === 'warn'
            ? { color: colors.warningDeep }
            : undefined,
        ]}
      >
        {title}
      </Text>
      <Text
        style={[
          styles.noticeBody,
          tone === 'error'
            ? { color: colors.errorDeep }
            : tone === 'warn'
            ? { color: colors.warningDeep }
            : undefined,
        ]}
      >
        {message}
      </Text>
      {actionLabel && onAction ? (
        <ActionButton label={actionLabel} onPress={onAction} variant="secondary" />
      ) : null}
    </HairlineCard>
  );
}

export function LoadingCard({ label = 'Loading...' }: { label?: string }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <HairlineCard style={styles.loadingCard}>
      <ActivityIndicator size="small" color={colors.ink} />
      <Text style={styles.noticeBody}>{label}</Text>
    </HairlineCard>
  );
}

export function MasteryBadge({ state }: { state: ObjectiveMasteryStateValue }) {
  const map: Record<
    ObjectiveMasteryStateValue,
    { label: string; tone: 'neutral' | 'ok' | 'warn' | 'error'; icon: keyof typeof Ionicons.glyphMap }
  > = {
    demonstrated: { label: 'Clear', tone: 'ok', icon: 'checkmark-circle' },
    emerging: { label: 'Growing', tone: 'warn', icon: 'trending-up' },
    uncertain: { label: 'Needs Check', tone: 'error', icon: 'help-circle' },
    not_yet_assessed: { label: 'Not Checked', tone: 'neutral', icon: 'ellipse-outline' },
  };
  const cfg = map[state] ?? map.not_yet_assessed;
  return <StatusPill label={cfg.label} tone={cfg.tone} icon={cfg.icon} />;
}

export function UnderstandingBar({
  demonstrated,
  emerging,
  uncertain,
  notYetAssessed,
}: {
  demonstrated: number;
  emerging: number;
  uncertain: number;
  notYetAssessed: number;
}) {
  const surface = useStudentSurface();
  const styles = useThemedStyles(createStyles);
  const total = demonstrated + emerging + uncertain + notYetAssessed;
  if (total <= 0) return null;
  const pct = (n: number) => `${Math.max(4, Math.round((n / total) * 100))}%`;
  return (
    <View style={styles.barWrap}>
      <View
        style={[
          styles.barTrack,
          {
            backgroundColor: surface.isDark ? '#262626' : '#E4E4E7',
            borderColor: surface.subtleBorder,
          },
        ]}
      >
        {demonstrated > 0 ? (
          <View style={[styles.barSeg, { width: pct(demonstrated) as `${number}%`, backgroundColor: '#0070F3' }]} />
        ) : null}
        {emerging > 0 ? (
          <View style={[styles.barSeg, { width: pct(emerging) as `${number}%`, backgroundColor: '#F5A623' }]} />
        ) : null}
        {uncertain > 0 ? (
          <View style={[styles.barSeg, { width: pct(uncertain) as `${number}%`, backgroundColor: '#E5484D' }]} />
        ) : null}
        {notYetAssessed > 0 ? (
          <View style={[styles.barSeg, { flex: 1, backgroundColor: 'transparent' }]} />
        ) : null}
      </View>
    </View>
  );
}

export function DocumentStatusPill({
  status,
  scope,
}: {
  status: DocumentStatus;
  scope: DocumentScope;
}) {
  if (scope === 'student_supplementary' && status === 'ready_for_review') {
    return <StatusPill label="Indexed (Personal)" tone="ok" />;
  }
  const label = DOCUMENT_STATUS_DISPLAY[status] ?? status;
  const tone =
    status === 'published'
      ? 'ok'
      : status === 'failed'
      ? 'error'
      : ['queued', 'extracting', 'ocr_processing', 'structuring'].includes(status)
      ? 'warn'
      : 'neutral';
  return <StatusPill label={label} tone={tone} />;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      borderWidth: 1,
      borderRadius: 16,
      padding: 20,
      gap: 14,
    },
    loadingCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: DESIGN_TOKENS.spacing.sm,
    },
    buttonBase: {
      minHeight: 42,
      borderRadius: 10,
      paddingHorizontal: DESIGN_TOKENS.spacing.md,
      paddingVertical: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    buttonPrimary: {
      backgroundColor: colors.primary,
    },
    buttonSecondary: {
      backgroundColor: colors.canvasElevated,
      borderWidth: 1,
      borderColor: colors.hairline,
    },
    buttonDanger: {
      backgroundColor: colors.errorSoft,
      borderWidth: 1,
      borderColor: colors.error,
    },
    buttonDisabled: {
      opacity: 0.55,
    },
    buttonPressed: {
      opacity: 0.82,
    },
    buttonContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    barWrap: {
      width: '100%',
      paddingVertical: 2,
    },
    barTrack: {
      flexDirection: 'row',
      height: 10,
      width: '100%',
      borderRadius: 999,
      overflow: 'hidden',
      backgroundColor: colors.hairlineSoft,
      borderWidth: 1,
      borderColor: colors.hairline,
    },
    barSeg: {
      height: '100%',
    },
    buttonText: {
      fontSize: DESIGN_TOKENS.typography.buttonMd.fontSize,
      fontWeight: DESIGN_TOKENS.typography.buttonMd.fontWeight,
      lineHeight: DESIGN_TOKENS.typography.buttonMd.lineHeight,
    },
    buttonPrimaryText: {
      color: colors.onPrimary,
    },
    buttonSecondaryText: {
      color: colors.ink,
    },
    buttonDangerText: {
      color: colors.errorDeep,
    },
    noticeTitle: {
      fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
      fontWeight: '600',
      color: colors.ink,
    },
    noticeBody: {
      fontSize: DESIGN_TOKENS.typography.bodyMd.fontSize,
      color: colors.body,
      lineHeight: DESIGN_TOKENS.typography.bodyMd.lineHeight,
    },
  });
