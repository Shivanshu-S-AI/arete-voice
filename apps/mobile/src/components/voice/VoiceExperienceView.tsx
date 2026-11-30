import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import {
  DESIGN_TOKENS,
  type LanguagePreference,
  type LearningMode,
  type SessionTurn,
  type StudentCourseDetailResponse,
  type ThemeColors,
  type VoiceSourceReference,
} from '@arete/shared';
import { VoiceCaptionArea } from '@/src/components/voice/VoiceCaptionArea';
import { VoiceOrb } from '@/src/components/voice/VoiceOrb';
import { VoiceContextSheet, VoiceHistorySheet } from '@/src/components/voice/VoiceSheets';
import { useVoiceSessionController } from '@/src/hooks/useVoiceSessionController';
import {
  fetchStudentCourseDetail,
  fetchStudentDashboard,
  fetchVoiceSessionDetail,
  listVoiceSessions,
  resolveVoiceSpokenIntent,
  startVoiceSession,
  updateStudentProfile,
} from '@/src/lib/api';
import { useAuth } from '@/src/lib/authContext';
import { useStudyPrefsStore } from '@/src/lib/stores/studyPrefsStore';
import { ThemeToggleButton, useTheme, useThemedStyles } from '@/src/lib/themeContext';
import { resolveAutomaticVoiceContext } from '@/src/lib/voiceContextResolver';

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function normalizeCitations(
  citedPages: SessionTurn['citedPages'],
  fallbackDocId: string | null
): VoiceSourceReference[] {
  if (!Array.isArray(citedPages)) return [];
  const out: VoiceSourceReference[] = [];
  for (const item of citedPages as unknown[]) {
    if (typeof item === 'number' && fallbackDocId) {
      out.push({
        documentId: fallbackDocId,
        documentTitle: 'Course Notes',
        page: item,
      });
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const docId = typeof rec.documentId === 'string' ? rec.documentId : fallbackDocId;
      const pageNum = Number(rec.page ?? rec.pageNumber ?? 1);
      if (docId) {
        out.push({
          documentId: docId,
          documentTitle: typeof rec.documentTitle === 'string' ? rec.documentTitle : 'Material',
          scope:
            rec.scope === 'student_supplementary' || rec.scope === 'institutional'
              ? rec.scope
              : undefined,
          page: Number.isFinite(pageNum) && pageNum > 0 ? pageNum : 1,
          unitLabel: typeof rec.unitLabel === 'string' ? rec.unitLabel : undefined,
        });
      }
    }
  }
  return out;
}

export function VoiceExperienceView({
  routeSessionId,
  showBackButton = false,
}: {
  routeSessionId?: string;
  showBackButton?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { actor, preferredLanguage, refreshSessionActor } = useAuth();
  const queryClient = useQueryClient();
  const activeLearningContext = useStudyPrefsStore((s) => s.activeLearningContext);
  const setActiveLearningContext = useStudyPrefsStore((s) => s.setActiveLearningContext);

  const [boundSessionId, setBoundSessionId] = useState<string | undefined>(routeSessionId);
  const [selectedMode, setSelectedMode] = useState<LearningMode>('diagnostic');
  const [selectedLang, setSelectedLang] = useState<LanguagePreference>(preferredLanguage);
  const [showTextComposer, setShowTextComposer] = useState(false);
  const [typedInput, setTypedInput] = useState('');
  const [showContextSheet, setShowContextSheet] = useState(false);
  const [showHistorySheet, setShowHistorySheet] = useState(false);
  const [resolvingTypedIntent, setResolvingTypedIntent] = useState(false);

  useEffect(() => {
    setBoundSessionId(routeSessionId);
  }, [routeSessionId]);

  useEffect(() => {
    setSelectedLang(preferredLanguage);
  }, [preferredLanguage]);

  const dashQuery = useQuery({
    queryKey: ['student-dashboard', actor?.userId],
    queryFn: fetchStudentDashboard,
    enabled: Boolean(actor),
  });

  const sessionsQuery = useQuery({
    queryKey: ['voice-sessions', actor?.userId],
    queryFn: () => listVoiceSessions(),
    enabled: Boolean(actor),
  });

  const enrolledCourses = dashQuery.data?.enrolledCourses ?? [];

  // Load course details for enrolled courses cleanly so context resolver & optional sheet always have verified topics
  const courseDetailQueries = useQueries({
    queries: enrolledCourses.slice(0, 6).map((ec) => ({
      queryKey: ['student-course', ec.course.id],
      queryFn: () => fetchStudentCourseDetail(ec.course.id),
      enabled: Boolean(actor),
    })),
  });

  const courseDetailsById = useMemo(() => {
    const map: Record<string, StudentCourseDetailResponse | undefined> = {};
    for (const q of courseDetailQueries) {
      if (q.data?.course.id) {
        map[q.data.course.id] = q.data;
      }
    }
    return map;
  }, [courseDetailQueries]);

  const allSessions = sessionsQuery.data ?? [];

  const resolvedContext = useMemo(
    () =>
      resolveAutomaticVoiceContext({
        activeContext: activeLearningContext,
        dashboard: dashQuery.data,
        sessions: allSessions,
        courseDetailsById,
      }),
    [activeLearningContext, dashQuery.data, allSessions, courseDetailsById]
  );

  // Auto-bind to an active session only when viewing the Voice tab directly and Priority 1/2 points to one
  const autoSessionId =
    !routeSessionId && boundSessionId === undefined ? resolvedContext.activeSessionId ?? undefined : undefined;
  const effectiveSessionId = boundSessionId ?? autoSessionId;

  const ctrl = useVoiceSessionController(effectiveSessionId, {
    preferredLanguage: selectedLang,
    onSessionCreated: (newSid) => setBoundSessionId(newSid),
  });

  const detail = ctrl.detail;
  const session = ctrl.session;

  const activeCourseId = detail?.course.id ?? resolvedContext.courseId ?? enrolledCourses[0]?.course.id ?? null;
  const activeCourseDetail = activeCourseId ? courseDetailsById[activeCourseId] : undefined;
  const activeTopics = activeCourseDetail?.topics ?? [];
  const activeTopicId = detail?.topic.id ?? resolvedContext.topicId ?? null;
  const fallbackTopicObjectives = useMemo(() => {
    if (detail?.objectives && detail.objectives.length > 0) return detail.objectives;
    const allObjs = activeCourseDetail?.learningObjectives ?? [];
    if (!activeTopicId) return allObjs;
    const filtered = allObjs.filter((o) => o.topicId === activeTopicId);
    return filtered.length > 0 ? filtered : allObjs;
  }, [detail?.objectives, activeCourseDetail?.learningObjectives, activeTopicId]);
  const effMode: LearningMode = session?.learningMode ?? selectedMode;
  const effLang: LanguagePreference = session?.languageMode ?? selectedLang;

  // Latest AI turn for subtle caption display
  const latestTutorTurn = useMemo(() => {
    const turns = detail?.turns ?? [];
    for (let i = turns.length - 1; i >= 0; i -= 1) {
      if (turns[i].speaker === 'tutor' && turns[i].assistantResponseText?.trim()) {
        return turns[i];
      }
    }
    return null;
  }, [detail?.turns]);

  const latestCitations = useMemo(
    () =>
      latestTutorTurn && detail
        ? normalizeCitations(latestTutorTurn.citedPages, detail.topic.sourceDocumentId)
        : [],
    [latestTutorTurn, detail]
  );

  const busyProcessing =
    ctrl.interactionState === 'uploading' ||
    ctrl.interactionState === 'transcribing' ||
    ctrl.interactionState === 'analysing' ||
    ctrl.interactionState === 'generating_speech' ||
    ctrl.interactionState === 'requesting_permission' ||
    resolvingTypedIntent;

  // Auto-reveal compact text fallback if mic permission is denied or unavailable
  useEffect(() => {
    if (ctrl.micPermission === 'denied' || ctrl.micPermission === 'unavailable') {
      setShowTextComposer(true);
    }
  }, [ctrl.micPermission]);

  const handleOrbPress = useCallback(async () => {
    if (!actor) {
      router.push('/(auth)/sign-in');
      return;
    }
    if (resolvedContext.status === 'no_courses' && !effectiveSessionId) {
      router.push('/(tabs)');
      return;
    }
    if (ctrl.interactionState === 'recording') {
      await ctrl.stopAndSubmit({
        autoCreateContext:
          resolvedContext.courseId && resolvedContext.topicId
            ? {
                courseId: resolvedContext.courseId,
                topicId: resolvedContext.topicId,
                languageMode: effLang,
                learningMode: effMode,
              }
            : null,
        fallbackObjectives: fallbackTopicObjectives,
        topicTitle: detail?.topic.title ?? resolvedContext.topicTitle,
        ambiguousMode: resolvedContext.status === 'ambiguous' && !effectiveSessionId,
        onResolvedIntent: async (intentRes) => {
          if (intentRes.status === 'resolved' && intentRes.courseId && intentRes.topicId) {
            setActiveLearningContext({
              source: 'manual',
              courseId: intentRes.courseId,
              courseCode: intentRes.courseCode,
              courseTitle: intentRes.courseTitle,
              topicId: intentRes.topicId,
              topicTitle: intentRes.topicTitle,
              updatedAt: Date.now(),
            });
          }
        },
      });
      return;
    }
    if (ctrl.interactionState === 'paused') {
      await ctrl.handleResume();
      return;
    }
    if (ctrl.interactionState === 'completed') {
      ctrl.resetActiveSessionBinding();
      setBoundSessionId(undefined);
      return;
    }
    if (busyProcessing) return;

    // Idle, waiting_for_student, speaking (interrupts playback!), or error retry -> start recording
    await ctrl.startRecording(
      resolvedContext.courseId && resolvedContext.topicId
        ? {
            courseId: resolvedContext.courseId,
            topicId: resolvedContext.topicId,
            languageMode: effLang,
            learningMode: effMode,
          }
        : null
    );
  }, [
    actor,
    resolvedContext.status,
    resolvedContext.courseId,
    resolvedContext.topicId,
    resolvedContext.topicTitle,
    detail?.topic.title,
    fallbackTopicObjectives,
    effectiveSessionId,
    ctrl,
    effLang,
    effMode,
    busyProcessing,
    setActiveLearningContext,
  ]);

  const handleTypedSubmit = useCallback(async () => {
    const trimmed = typedInput.trim();
    if (!trimmed || !actor) return;

    if (resolvedContext.status === 'ambiguous' && !effectiveSessionId) {
      setResolvingTypedIntent(true);
      ctrl.clearMessages();
      try {
        const res = await resolveVoiceSpokenIntent({
          utterance: trimmed,
          languageHint: effLang,
        });
        if (res.status === 'resolved' && res.courseId && res.topicId) {
          setActiveLearningContext({
            source: 'manual',
            courseId: res.courseId,
            courseCode: res.courseCode,
            courseTitle: res.courseTitle,
            topicId: res.topicId,
            topicTitle: res.topicTitle,
            updatedAt: Date.now(),
          });
          const created = await startVoiceSession({
            courseId: res.courseId,
            topicId: res.topicId,
            languageMode: effLang,
            learningMode: effMode,
            modality: 'voice',
            selectedObjectiveIds: [],
          });
          setBoundSessionId(created.session.id);
          await queryClient.invalidateQueries({ queryKey: ['voice-sessions'] });
          const detailFresh = await fetchVoiceSessionDetail(created.session.id);
          const openingTurn = detailFresh.turns[detailFresh.turns.length - 1];
          if (openingTurn?.ttsAudioPath && openingTurn.speaker === 'tutor') {
            await ctrl.playTurnAudio(openingTurn.id, detailFresh.session.status);
          }
          setTypedInput('');
        } else {
          ctrl.setNoticeMessage(
            res.clarificationQuestion ?? 'Which topic would you like to practice?'
          );
        }
      } catch (err) {
        ctrl.setErrorMessage(
          err instanceof Error ? err.message : 'Unable to resolve topic from your message.'
        );
      } finally {
        setResolvingTypedIntent(false);
      }
      return;
    }

    await ctrl.submitConfirmedTurn({
      text: trimmed,
      autoCreateContext:
        resolvedContext.courseId && resolvedContext.topicId
          ? {
              courseId: resolvedContext.courseId,
              topicId: resolvedContext.topicId,
              languageMode: effLang,
              learningMode: effMode,
            }
          : null,
      generateSpeech: ctrl.micPermission !== 'denied',
      overrideLanguage: effLang,
      learningMode: effMode,
    });
    setTypedInput('');
  }, [
    typedInput,
    actor,
    resolvedContext.status,
    resolvedContext.courseId,
    resolvedContext.topicId,
    effectiveSessionId,
    ctrl,
    effLang,
    effMode,
    setActiveLearningContext,
    queryClient,
  ]);

  // Status label + accessible descriptions strictly synced with orb state (never relying on color alone)
  const statusDisplay = useMemo(() => {
    if (!actor) {
      return {
        label: 'Sign in to start speaking',
        a11yLabel: 'Sign in to use Arete Voice',
        a11yHint: 'Opens student sign-in screen',
      };
    }
    if (resolvedContext.status === 'no_courses' && !effectiveSessionId) {
      return {
        label: 'Join a course to start',
        a11yLabel: 'Join a course first',
        a11yHint: 'Opens Courses tab to redeem a class code',
      };
    }
    switch (ctrl.interactionState) {
      case 'requesting_permission':
        return {
          label: 'Starting microphone...',
          a11yLabel: 'Starting microphone',
          a11yHint: 'Waiting for microphone permission',
        };
      case 'recording':
        return {
          label: `Listening · ${formatClock(ctrl.elapsedMs)}${
            ctrl.hasLiveMicMetering ? ' · Live audio' : ''
          } · Tap to send`,
          a11yLabel: 'Listening. Tap to stop recording and send.',
          a11yHint: 'Stops recording and sends your spoken response to Arete',
        };
      case 'uploading':
      case 'transcribing':
        return {
          label: 'Understanding speech...',
          a11yLabel: 'Transcribing your speech',
          a11yHint: 'Please wait while Arete processes your voice',
        };
      case 'analysing':
      case 'generating_speech':
        return {
          label: 'Thinking...',
          a11yLabel: 'Arete is thinking',
          a11yHint: 'Generating spoken response',
        };
      case 'playing_response':
        return {
          label: 'Speaking · Tap orb to interrupt',
          a11yLabel: 'Arete is speaking. Tap orb to interrupt and respond.',
          a11yHint: 'Interrupts AI playback and starts listening immediately',
        };
      case 'paused':
        return {
          label: 'Paused · Tap orb to resume',
          a11yLabel: 'Session paused. Tap orb to resume.',
          a11yHint: 'Resumes the voice session',
        };
      case 'completed':
        return {
          label: 'Session complete · Tap for new',
          a11yLabel: 'Session complete. Tap orb to start a new conversation.',
          a11yHint: 'Starts a fresh voice conversation',
        };
      case 'error':
        return {
          label: 'Tap orb to try again',
          a11yLabel: 'Voice error occurred. Tap orb to retry speaking.',
          a11yHint: 'Retries recording or use typing below',
        };
      default:
        return {
          label:
            resolvedContext.status === 'ambiguous' && !effectiveSessionId
              ? 'Tap orb and say a topic'
              : 'Tap to speak',
          a11yLabel: 'Tap to speak',
          a11yHint: 'Starts listening using your microphone',
        };
    }
  }, [
    actor,
    resolvedContext.status,
    effectiveSessionId,
    ctrl.interactionState,
    ctrl.elapsedMs,
    ctrl.hasLiveMicMetering,
  ]);

  const contextChipText = useMemo(() => {
    if (detail) {
      return `${detail.course.code} · ${detail.topic.title}`;
    }
    if (resolvedContext.status === 'resolved' && resolvedContext.courseCode) {
      return `${resolvedContext.courseCode} · ${resolvedContext.topicTitle ?? ''}`;
    }
    if (resolvedContext.status === 'ambiguous') {
      return resolvedContext.courseCode ? `${resolvedContext.courseCode} · Choose topic` : 'Choose topic';
    }
    return 'Voice';
  }, [detail, resolvedContext]);

  // Visible AI caption text (never cluttered chat history)
  const captionText = useMemo(() => {
    if (!actor) return null;
    if (ctrl.gracefulPromptText) {
      return ctrl.gracefulPromptText;
    }
    if (detail?.report && ctrl.interactionState === 'completed') {
      return detail.report.overallSummary;
    }
    if (latestTutorTurn?.assistantResponseText) {
      return latestTutorTurn.assistantResponseText;
    }
    if (resolvedContext.status === 'ambiguous' && resolvedContext.clarificationPrompt) {
      return resolvedContext.clarificationPrompt;
    }
    if (resolvedContext.status === 'resolved' && resolvedContext.topicTitle) {
      return `Ready on ${resolvedContext.topicTitle}. Tap the orb whenever you want to speak.`;
    }
    return null;
  }, [
    actor,
    ctrl.gracefulPromptText,
    detail?.report,
    ctrl.interactionState,
    latestTutorTurn?.assistantResponseText,
    resolvedContext.status,
    resolvedContext.clarificationPrompt,
    resolvedContext.topicTitle,
  ]);

  const ttsError = latestTutorTurn ? ctrl.ttsFailedTurnIds[latestTutorTurn.id] : undefined;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Minimal Top Navigation */}
        <View style={styles.topBar}>
          <View style={styles.topLeft}>
            {showBackButton ? (
              <Pressable
                onPress={() => router.back()}
                style={styles.iconCircle}
                accessibilityRole="button"
                accessibilityLabel="Back"
              >
                <Ionicons name="chevron-back" size={18} color={colors.ink} />
              </Pressable>
            ) : null}

            {actor && enrolledCourses.length > 0 ? (
              <Pressable
                onPress={() => setShowContextSheet(true)}
                style={styles.contextPill}
                accessibilityRole="button"
                accessibilityLabel={`Learning context: ${contextChipText}. Tap to change.`}
              >
                <Text numberOfLines={1} style={styles.contextPillText}>
                  {contextChipText}
                </Text>
                <Ionicons name="chevron-down" size={13} color={colors.mute} />
              </Pressable>
            ) : (
              <Text style={styles.brandMark}>Arete</Text>
            )}
          </View>

          <View style={styles.topRight}>
            {actor ? (
              <Pressable
                onPress={() => setShowHistorySheet(true)}
                style={styles.iconCircle}
                accessibilityRole="button"
                accessibilityLabel="View conversation history and learning goals"
                testID="voice-history-button"
              >
                <Ionicons name="chatbubble-ellipses-outline" size={16} color={colors.ink} />
              </Pressable>
            ) : null}
            <ThemeToggleButton />
          </View>
        </View>

        {/* Immersive Center Stage: Animated Orb + Status + Synced Captions */}
        <View style={styles.centerStage}>
          <VoiceOrb
            interactionState={ctrl.interactionState}
            micLevel={ctrl.micLevel}
            hasLiveMicMetering={ctrl.hasLiveMicMetering}
            playbackLevel={ctrl.playbackLevel}
            hasLivePlaybackSamples={ctrl.hasLivePlaybackSamples}
            isPlaybackPlaying={ctrl.playbackProgress.playing}
            disabled={busyProcessing && ctrl.interactionState !== 'recording'}
            accessibilityLabel={statusDisplay.a11yLabel}
            accessibilityHint={statusDisplay.a11yHint}
            onPress={() => void handleOrbPress()}
          />

          <Text style={styles.statusLabel} accessibilityLiveRegion="polite">
            {statusDisplay.label}
          </Text>

          {ctrl.errorMessage ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle-outline" size={15} color={colors.errorDeep} />
              <Text style={styles.errorText}>{ctrl.errorMessage}</Text>
              <Pressable onPress={() => setShowTextComposer(true)}>
                <Text style={styles.errorAction}>Type</Text>
              </Pressable>
            </View>
          ) : ctrl.noticeMessage ? (
            <Text style={styles.noticeLine}>{ctrl.noticeMessage}</Text>
          ) : null}

          <View style={styles.captionSpacer}>
            <VoiceCaptionArea
              text={captionText}
              isPlaying={ctrl.interactionState === 'playing_response' || ctrl.playbackProgress.playing}
              playbackCurrentTime={ctrl.playbackProgress.currentTime}
              playbackDuration={ctrl.playbackProgress.duration}
              ttsUnavailableNotice={ttsError ? 'Voice audio unavailable right now.' : null}
              canReplayAudio={Boolean(latestTutorTurn?.ttsAudioPath)}
              canRetryTts={Boolean(ttsError && latestTutorTurn)}
              onReplayAudio={
                latestTutorTurn ? () => void ctrl.playTurnAudio(latestTutorTurn.id) : undefined
              }
              onRetryTts={
                latestTutorTurn ? () => void ctrl.retrySpeechForTurn(latestTutorTurn.id) : undefined
              }
              citations={latestCitations}
              onOpenCitation={(docId, page) => router.push(`/materials/${docId}?page=${page}`)}
            />
          </View>
        </View>

        {/* Minimal Secondary Bottom Controls */}
        {actor ? (
          <View style={styles.bottomBar}>
            {showTextComposer ? (
              <View style={styles.composerRow}>
                <TextInput
                  value={typedInput}
                  onChangeText={setTypedInput}
                  placeholder={
                    resolvedContext.status === 'ambiguous' && !effectiveSessionId
                      ? 'Type topic or question...'
                      : 'Type your response...'
                  }
                  placeholderTextColor={colors.mute}
                  editable={!busyProcessing}
                  returnKeyType="send"
                  onSubmitEditing={() => void handleTypedSubmit()}
                  style={styles.textInput}
                  accessibilityLabel="Type response fallback"
                />
                <Pressable
                  onPress={() => void handleTypedSubmit()}
                  disabled={busyProcessing || !typedInput.trim()}
                  style={[
                    styles.sendCircle,
                    (!typedInput.trim() || busyProcessing) && styles.disabledBtn,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Send typed response"
                >
                  <Ionicons name="arrow-up" size={17} color={colors.onPrimary} />
                </Pressable>
                <Pressable
                  onPress={() => setShowTextComposer(false)}
                  style={styles.iconCircle}
                  accessibilityRole="button"
                  accessibilityLabel="Hide text input"
                >
                  <Ionicons name="close" size={16} color={colors.ink} />
                </Pressable>
              </View>
            ) : (
              <View style={styles.controlsRow}>
                <Pressable
                  onPress={() => setShowTextComposer(true)}
                  disabled={busyProcessing}
                  style={styles.secondaryPill}
                  accessibilityRole="button"
                  accessibilityLabel="Type instead of speaking"
                  testID="voice-type-toggle"
                >
                  <Ionicons name="create-outline" size={15} color={colors.ink} />
                  <Text style={styles.secondaryPillText}>Type</Text>
                </Pressable>

                {ctrl.interactionState === 'recording' ? (
                  <Pressable
                    onPress={() => void ctrl.cancelRecording()}
                    style={styles.secondaryPill}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel recording"
                  >
                    <Ionicons name="close" size={15} color={colors.errorDeep} />
                    <Text style={[styles.secondaryPillText, { color: colors.errorDeep }]}>
                      Cancel
                    </Text>
                  </Pressable>
                ) : ctrl.interactionState === 'playing_response' ? (
                  <Pressable
                    onPress={ctrl.stopPlayback}
                    style={styles.secondaryPill}
                    accessibilityRole="button"
                    accessibilityLabel="Stop AI speech"
                  >
                    <Ionicons name="volume-mute-outline" size={15} color={colors.ink} />
                    <Text style={styles.secondaryPillText}>Stop audio</Text>
                  </Pressable>
                ) : session && session.status !== 'completed' && session.turnCount > 0 ? (
                  <Pressable
                    onPress={() => void ctrl.handleComplete('student_completed')}
                    disabled={busyProcessing}
                    style={styles.secondaryPill}
                    accessibilityRole="button"
                    accessibilityLabel="End session and view report"
                  >
                    <Ionicons name="checkmark-done-outline" size={15} color={colors.ink} />
                    <Text style={styles.secondaryPillText}>Finish</Text>
                  </Pressable>
                ) : null}
              </View>
            )}
          </View>
        ) : null}

        {/* Optional Context & History Drawers */}
        <VoiceContextSheet
          visible={showContextSheet}
          onClose={() => setShowContextSheet(false)}
          enrolledCourses={enrolledCourses}
          selectedCourseId={activeCourseId}
          topics={activeTopics}
          selectedTopicId={activeTopicId}
          learningMode={effMode}
          languageMode={effLang}
          sessionActive={Boolean(session && session.status !== 'completed')}
          sessionPaused={session?.status === 'paused'}
          onSelectCourse={(courseId) => {
            const ec = enrolledCourses.find((c) => c.course.id === courseId);
            setActiveLearningContext({
              source: 'manual',
              courseId,
              courseCode: ec?.course.code,
              courseTitle: ec?.course.title,
              topicId: null,
              updatedAt: Date.now(),
            });
            if (effectiveSessionId) {
              ctrl.resetActiveSessionBinding();
              setBoundSessionId(undefined);
            }
          }}
          onSelectTopic={(courseId, topicId) => {
            const ec = enrolledCourses.find((c) => c.course.id === courseId);
            const topic = courseDetailsById[courseId]?.topics.find((t) => t.id === topicId);
            setActiveLearningContext({
              source: 'manual',
              courseId,
              courseCode: ec?.course.code,
              courseTitle: ec?.course.title,
              topicId,
              topicTitle: topic?.title,
              updatedAt: Date.now(),
            });
            ctrl.resetActiveSessionBinding();
            setBoundSessionId(undefined);
            if (routeSessionId) {
              router.replace('/(tabs)/voice');
            }
          }}
          onChangeMode={(mode) => {
            setSelectedMode(mode);
            if (session) void ctrl.handleSwitchMode(mode);
          }}
          onChangeLanguage={async (lang) => {
            setSelectedLang(lang);
            if (actor) {
              try {
                await updateStudentProfile({ preferredLanguage: lang });
                await refreshSessionActor();
              } catch {
                // Keep UI responsive
              }
            }
          }}
          onTogglePause={() => {
            if (!session) return;
            if (session.status === 'paused') void ctrl.handleResume();
            else void ctrl.handlePause();
          }}
          onFinishSession={() => void ctrl.handleComplete('student_completed')}
          onStartFreshSession={() => {
            ctrl.resetActiveSessionBinding();
            setBoundSessionId(undefined);
            if (routeSessionId) {
              router.replace('/(tabs)/voice');
            }
          }}
        />

        <VoiceHistorySheet
          visible={showHistorySheet}
          onClose={() => setShowHistorySheet(false)}
          turns={detail?.turns ?? []}
          objectives={detail?.objectives ?? []}
          masteryStates={detail?.masteryStates ?? []}
          report={detail?.report ?? null}
          recentSessions={allSessions}
          onOpenSession={(sid) => {
            setBoundSessionId(sid);
          }}
          onReplayTurn={(tid) => void ctrl.playTurnAudio(tid)}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: colors.canvas,
    },
    root: {
      flex: 1,
      backgroundColor: colors.canvas,
      justifyContent: 'space-between',
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: DESIGN_TOKENS.spacing.md,
      paddingTop: DESIGN_TOKENS.spacing.sm,
      paddingBottom: DESIGN_TOKENS.spacing.xs,
      gap: 10,
    },
    topLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flex: 1,
      minWidth: 0,
    },
    topRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    brandMark: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.ink,
    },
    contextPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      maxWidth: '100%',
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: DESIGN_TOKENS.rounded.full,
      borderWidth: 1,
      borderColor: colors.hairline,
      backgroundColor: colors.canvasElevated,
    },
    contextPillText: {
      fontSize: 13,
      fontWeight: '500',
      color: colors.ink,
      flexShrink: 1,
    },
    iconCircle: {
      width: 38,
      height: 38,
      borderRadius: 9999,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.hairline,
      backgroundColor: colors.canvasElevated,
    },
    centerStage: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: DESIGN_TOKENS.spacing.lg,
      gap: 14,
    },
    statusLabel: {
      fontSize: 14,
      fontWeight: '500',
      color: colors.body,
      textAlign: 'center',
      letterSpacing: -0.1,
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      maxWidth: 420,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: DESIGN_TOKENS.rounded.sm,
      borderWidth: 1,
      borderColor: `${colors.error}40`,
      backgroundColor: colors.errorSoft,
    },
    errorText: {
      flex: 1,
      fontSize: 13,
      color: colors.errorDeep,
    },
    errorAction: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.errorDeep,
      textDecorationLine: 'underline',
    },
    noticeLine: {
      fontSize: 13,
      color: colors.mute,
      textAlign: 'center',
      maxWidth: 380,
    },
    captionSpacer: {
      width: '100%',
      alignItems: 'center',
      marginTop: 4,
      minHeight: 72,
    },
    bottomBar: {
      paddingHorizontal: DESIGN_TOKENS.spacing.md,
      paddingBottom: DESIGN_TOKENS.spacing.md,
      paddingTop: DESIGN_TOKENS.spacing.xs,
    },
    controlsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      minHeight: 44,
    },
    secondaryPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 42,
      paddingHorizontal: 16,
      borderRadius: DESIGN_TOKENS.rounded.full,
      borderWidth: 1,
      borderColor: colors.hairline,
      backgroundColor: colors.canvasElevated,
    },
    secondaryPillText: {
      fontSize: 13,
      fontWeight: '500',
      color: colors.ink,
    },
    composerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      maxWidth: 520,
      width: '100%',
      alignSelf: 'center',
    },
    textInput: {
      flex: 1,
      minHeight: 42,
      borderWidth: 1,
      borderColor: colors.hairline,
      borderRadius: DESIGN_TOKENS.rounded.full,
      backgroundColor: colors.canvasElevated,
      color: colors.ink,
      paddingHorizontal: 16,
      paddingVertical: 9,
      fontSize: 14,
    },
    sendCircle: {
      width: 40,
      height: 40,
      borderRadius: 9999,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary,
    },
    disabledBtn: {
      opacity: 0.4,
    },
  });
