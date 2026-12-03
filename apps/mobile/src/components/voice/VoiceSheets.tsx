import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  DESIGN_TOKENS,
  type DiagnosticReport,
  type EnrolledCourseSummary,
  type LanguagePreference,
  type LearningMode,
  type ObjectiveMasteryState,
  type SessionTurn,
  type ThemeColors,
  type Topic,
  type VoiceSession,
} from '@arete/shared';
import { MasteryBadge } from '@/src/components/ui';
import { useResponsiveLayout } from '@/src/lib/responsive';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';

const LANGUAGES: Array<{ code: LanguagePreference; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'hi-en', label: 'Hinglish' },
];

export function VoiceContextSheet({
  visible,
  onClose,
  enrolledCourses,
  selectedCourseId,
  topics,
  selectedTopicId,
  learningMode,
  languageMode,
  sessionActive,
  sessionPaused,
  onSelectCourse,
  onSelectTopic,
  onChangeMode,
  onChangeLanguage,
  onTogglePause,
  onFinishSession,
  onStartFreshSession,
}: {
  visible: boolean;
  onClose: () => void;
  enrolledCourses: EnrolledCourseSummary[];
  selectedCourseId: string | null;
  topics: Topic[];
  selectedTopicId: string | null;
  learningMode: LearningMode;
  languageMode: LanguagePreference;
  sessionActive: boolean;
  sessionPaused: boolean;
  onSelectCourse: (courseId: string) => void;
  onSelectTopic: (courseId: string, topicId: string) => void;
  onChangeMode: (mode: LearningMode) => void;
  onChangeLanguage: (lang: LanguagePreference) => void;
  onTogglePause: () => void;
  onFinishSession: () => void;
  onStartFreshSession?: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { isDesktop, isTablet } = useResponsiveLayout();

  return (
    <Modal
      visible={visible}
      transparent
      animationType={isDesktop ? 'fade' : 'slide'}
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.backdrop,
          isDesktop && styles.backdropDesktop,
          isTablet && styles.backdropTablet,
        ]}
      >
        <Pressable style={styles.backdropTap} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            isDesktop && styles.sheetDesktop,
            isTablet && styles.sheetTablet,
          ]}
        >
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Learning Context</Text>
            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close context settings"
            >
              <Ionicons name="close" size={18} color={colors.ink} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetBody}>
            {enrolledCourses.length > 0 ? (
              <View style={styles.group}>
                <Text style={styles.eyebrow}>COURSE</Text>
                <View style={styles.chipWrap}>
                  {enrolledCourses.map((ec) => {
                    const active = ec.course.id === selectedCourseId;
                    return (
                      <Pressable
                        key={ec.course.id}
                        onPress={() => onSelectCourse(ec.course.id)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {ec.course.code}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {topics.length > 0 && selectedCourseId ? (
              <View style={styles.group}>
                <Text style={styles.eyebrow}>TOPIC</Text>
                <View style={styles.list}>
                  {topics.map((topic) => {
                    const active = topic.id === selectedTopicId;
                    return (
                      <Pressable
                        key={topic.id}
                        onPress={() => {
                          onSelectTopic(selectedCourseId, topic.id);
                          onClose();
                        }}
                        style={[styles.listRow, active && styles.listRowActive]}
                      >
                        <Text style={styles.listRowTitle}>{topic.title}</Text>
                        {active ? (
                          <Ionicons name="checkmark" size={16} color={colors.link} />
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            <View style={styles.group}>
              <Text style={styles.eyebrow}>MODE &amp; LANGUAGE</Text>
              <View style={styles.chipWrap}>
                {(['diagnostic', 'teaching'] as LearningMode[]).map((mode) => {
                  const active = learningMode === mode;
                  return (
                    <Pressable
                      key={mode}
                      onPress={() => onChangeMode(mode)}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {mode === 'diagnostic' ? 'Diagnostic' : 'Teaching'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.chipWrap}>
                {LANGUAGES.map((lang) => {
                  const active = languageMode === lang.code;
                  return (
                    <Pressable
                      key={lang.code}
                      onPress={() => onChangeLanguage(lang.code)}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {lang.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {sessionActive ? (
              <View style={styles.group}>
                <Text style={styles.eyebrow}>SESSION</Text>
                <View style={styles.chipWrap}>
                  <Pressable onPress={onTogglePause} style={styles.chip}>
                    <Ionicons
                      name={sessionPaused ? 'play-outline' : 'pause-outline'}
                      size={14}
                      color={colors.ink}
                    />
                    <Text style={styles.chipText}>{sessionPaused ? 'Resume' : 'Pause'}</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      onFinishSession();
                      onClose();
                    }}
                    style={styles.chip}
                  >
                    <Ionicons name="checkmark-done-outline" size={14} color={colors.ink} />
                    <Text style={styles.chipText}>Finish &amp; Report</Text>
                  </Pressable>
                  {onStartFreshSession ? (
                    <Pressable
                      onPress={() => {
                        onStartFreshSession();
                        onClose();
                      }}
                      style={styles.chip}
                    >
                      <Ionicons name="add-outline" size={15} color={colors.ink} />
                      <Text style={styles.chipText}>New Conversation</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function VoiceHistorySheet({
  visible,
  onClose,
  turns,
  objectives,
  masteryStates,
  report,
  recentSessions,
  onOpenSession,
  onReplayTurn,
}: {
  visible: boolean;
  onClose: () => void;
  turns: SessionTurn[];
  objectives: Array<{ id: string; code: string | null; statement: string }>;
  masteryStates: ObjectiveMasteryState[];
  report: DiagnosticReport | null;
  recentSessions: VoiceSession[];
  onOpenSession?: (sessionId: string) => void;
  onReplayTurn?: (turnId: string) => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { isDesktop, isTablet } = useResponsiveLayout();

  const visibleTurns = turns.filter(
    (t) => t.processingStatus !== 'awaiting_confirmation' || t.speaker === 'tutor'
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType={isDesktop ? 'fade' : 'slide'}
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.backdrop,
          isDesktop && styles.backdropDesktop,
          isTablet && styles.backdropTablet,
        ]}
      >
        <Pressable style={styles.backdropTap} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            isDesktop && styles.sheetDesktop,
            isTablet && styles.sheetTablet,
          ]}
        >
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Conversation &amp; Progress</Text>
            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close conversation history"
            >
              <Ionicons name="close" size={18} color={colors.ink} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetBody}>
            {report ? (
              <View style={styles.cardBox}>
                <Text style={styles.eyebrow}>SESSION REPORT</Text>
                <Text style={styles.bodyText}>{report.overallSummary}</Text>
              </View>
            ) : null}

            {objectives.length > 0 ? (
              <View style={styles.group}>
                <Text style={styles.eyebrow}>LEARNING GOALS</Text>
                {objectives.map((obj) => {
                  const st = masteryStates.find((m) => m.objectiveId === obj.id);
                  return (
                    <View key={obj.id} style={styles.cardBox}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.mono}>{obj.code ?? 'Goal'}</Text>
                        <MasteryBadge state={st?.state ?? 'not_yet_assessed'} />
                      </View>
                      <Text style={styles.bodyText}>{obj.statement}</Text>
                    </View>
                  );
                })}
              </View>
            ) : null}

            <View style={styles.group}>
              <Text style={styles.eyebrow}>TRANSCRIPT ({visibleTurns.length})</Text>
              {visibleTurns.length === 0 ? (
                <Text style={styles.mutedText}>
                  No turns recorded yet. Tap the microphone orb to begin speaking.
                </Text>
              ) : (
                visibleTurns.map((turn) => {
                  const isTutor = turn.speaker === 'tutor';
                  const content = isTutor
                    ? turn.assistantResponseText
                    : turn.editedTranscript || turn.rawTranscript;
                  return (
                    <View key={turn.id} style={styles.turnRow}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.mono}>{isTutor ? 'ARETE' : 'YOU'}</Text>
                        {isTutor && turn.ttsAudioPath && onReplayTurn ? (
                          <Pressable onPress={() => onReplayTurn(turn.id)}>
                            <Ionicons name="volume-high-outline" size={14} color={colors.link} />
                          </Pressable>
                        ) : null}
                      </View>
                      <Text style={styles.bodyText}>{content}</Text>
                    </View>
                  );
                })
              )}
            </View>

            {recentSessions.length > 0 && onOpenSession ? (
              <View style={styles.group}>
                <Text style={styles.eyebrow}>RECENT SESSIONS</Text>
                {recentSessions.slice(0, 5).map((s) => (
                  <Pressable
                    key={s.id}
                    onPress={() => {
                      onOpenSession(s.id);
                      onClose();
                    }}
                    style={styles.listRow}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.listRowTitle}>
                        {s.learningMode === 'teaching' ? 'Teaching' : 'Diagnostic'} · {s.turnCount}{' '}
                        {s.turnCount === 1 ? 'turn' : 'turns'}
                      </Text>
                      <Text style={styles.mutedText}>{s.status}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={15} color={colors.mute} />
                  </Pressable>
                ))}
              </View>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.45)',
      justifyContent: 'flex-end',
    },
    backdropDesktop: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      alignItems: 'stretch',
    },
    backdropTablet: {
      justifyContent: 'center',
      alignItems: 'center',
      padding: 24,
    },
    backdropTap: {
      flex: 1,
    },
    sheet: {
      maxHeight: '82%',
      backgroundColor: colors.canvasElevated,
      borderTopLeftRadius: DESIGN_TOKENS.rounded.lg,
      borderTopRightRadius: DESIGN_TOKENS.rounded.lg,
      borderTopWidth: 1,
      borderColor: colors.hairline,
      paddingTop: DESIGN_TOKENS.spacing.md,
      paddingBottom: DESIGN_TOKENS.spacing.xl,
    },
    sheetDesktop: {
      width: 440,
      maxWidth: '92%',
      height: '100%',
      maxHeight: '100%',
      borderTopLeftRadius: 0,
      borderTopRightRadius: 0,
      borderTopWidth: 0,
      borderLeftWidth: 1,
      paddingTop: 20,
      paddingBottom: 24,
    },
    sheetTablet: {
      position: 'absolute',
      width: '100%',
      maxWidth: 560,
      maxHeight: '80%',
      borderRadius: DESIGN_TOKENS.rounded.lg,
      borderWidth: 1,
    },
    sheetHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: DESIGN_TOKENS.spacing.lg,
      paddingBottom: DESIGN_TOKENS.spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.hairline,
    },
    sheetTitle: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.ink,
    },
    closeBtn: {
      width: 34,
      height: 34,
      borderRadius: 9999,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.hairline,
    },
    sheetBody: {
      padding: DESIGN_TOKENS.spacing.lg,
      gap: DESIGN_TOKENS.spacing.lg,
    },
    group: {
      gap: DESIGN_TOKENS.spacing.xs,
    },
    eyebrow: {
      fontFamily: 'SpaceMono',
      fontSize: 11,
      color: colors.mute,
      letterSpacing: 0.4,
    },
    chipWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: DESIGN_TOKENS.rounded.sm,
      borderWidth: 1,
      borderColor: colors.hairline,
      backgroundColor: colors.canvas,
    },
    chipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    chipText: {
      fontSize: 13,
      fontWeight: '500',
      color: colors.ink,
    },
    chipTextActive: {
      color: colors.onPrimary,
    },
    list: {
      gap: 6,
    },
    listRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      borderWidth: 1,
      borderColor: colors.hairline,
      borderRadius: DESIGN_TOKENS.rounded.sm,
      paddingHorizontal: 12,
      paddingVertical: 10,
      backgroundColor: colors.canvas,
    },
    listRowActive: {
      borderColor: colors.link,
    },
    listRowTitle: {
      flex: 1,
      fontSize: 14,
      fontWeight: '500',
      color: colors.ink,
    },
    cardBox: {
      borderWidth: 1,
      borderColor: colors.hairline,
      borderRadius: DESIGN_TOKENS.rounded.sm,
      padding: DESIGN_TOKENS.spacing.sm,
      gap: 4,
      backgroundColor: colors.canvas,
    },
    turnRow: {
      borderBottomWidth: 1,
      borderBottomColor: colors.hairlineSoft,
      paddingVertical: 8,
      gap: 4,
    },
    rowBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    mono: {
      fontFamily: 'SpaceMono',
      fontSize: 11,
      color: colors.mute,
    },
    bodyText: {
      fontSize: 14,
      lineHeight: 20,
      color: colors.body,
    },
    mutedText: {
      fontSize: 12,
      color: colors.mute,
    },
  });
