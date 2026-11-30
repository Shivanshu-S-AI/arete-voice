import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
  useAudioSampleListener,
} from 'expo-audio';
import type {
  LanguagePreference,
  LearningMode,
  ResolveVoiceIntentResponse,
  VoiceInteractionState,
  VoiceSessionDetailResponse,
} from '@arete/shared';
import {
  completeVoiceSession,
  fetchAuthenticatedTurnAudioUri,
  fetchSpokenPromptAudioUri,
  fetchVoiceSessionDetail,
  pauseVoiceSession,
  resolveVoiceSpokenIntent,
  resumeVoiceSession,
  retryTurnTts,
  startVoiceSession,
  submitVoiceTurn,
  switchVoiceSessionMode,
  transcribeVoiceAudio,
} from '@/src/lib/api';

function buildGracefulNextQuestionText(
  objectives: Array<{ statement: string }>,
  stepIdx: number,
  topicTitle?: string | null
): string {
  const cleanObjs = objectives.filter((o) => o.statement?.trim());
  if (cleanObjs.length > 0) {
    const picked = cleanObjs[stepIdx % cleanObjs.length].statement.trim().replace(/[.?!]+$/, '');
    const lowerFirst = picked.charAt(0).toLowerCase() + picked.slice(1);
    return `No worries — let's move on to the next question. In your own words, how would you ${lowerFirst}?`;
  }
  const fallbackPool = [
    "No worries — let's move on to the next question. Why do passengers lean forward when a bus stops suddenly?",
    "Alright, let's try the next one. If you push an empty cart and a heavy cart with the same force, which one speeds up faster and why?",
    "No problem, let's move on. When you push against a wall on roller skates, why do you roll backward?",
  ];
  if (topicTitle && !topicTitle.toLowerCase().includes('newton')) {
    return `No worries — let's move on to the next question. Can you share one key example or rule from ${topicTitle}?`;
  }
  return fallbackPool[stepIdx % fallbackPool.length];
}

function makeClientTurnId(): string {
  return `turn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface PendingTranscriptDraft {
  turnId?: string;
  clientTurnId: string;
  rawTranscript: string;
  editedTranscript: string;
  confidence: number | null;
  detectedLanguage: LanguagePreference;
  durationMs: number;
  unclearAudio: boolean;
  sttProvider: string;
  sttModel: string;
  isFallback: boolean;
  warnings: string[];
  keytermsUsed: string[];
}

export interface PlaybackProgressInfo {
  playing: boolean;
  currentTime: number;
  duration: number;
}

const RECORDING_OPTIONS = {
  ...RecordingPresets.HIGH_QUALITY,
  isMeteringEnabled: true,
};

export function useVoiceSessionController(
  externalSessionId: string | undefined,
  options?: {
    onSessionCreated?: (sessionId: string) => void;
    preferredLanguage?: LanguagePreference;
  }
) {
  const queryClient = useQueryClient();
  const [internalSessionId, setInternalSessionId] = useState<string | undefined>(externalSessionId);

  useEffect(() => {
    setInternalSessionId(externalSessionId);
  }, [externalSessionId]);

  const sessionId = externalSessionId ?? internalSessionId;

  const detailQuery = useQuery<VoiceSessionDetailResponse>({
    queryKey: ['voice-session', sessionId],
    queryFn: () => fetchVoiceSessionDetail(String(sessionId)),
    enabled: Boolean(sessionId),
  });

  const detail = detailQuery.data ?? null;
  const session = detail?.session ?? null;

  const recorder = useAudioRecorder(RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 75);
  const player = useAudioPlayer(null);
  const playerStatus = useAudioPlayerStatus(player);

  const [interactionState, setInteractionState] = useState<VoiceInteractionState>('idle');
  const [micPermission, setMicPermission] = useState<'unknown' | 'granted' | 'denied' | 'unavailable'>(
    'unknown'
  );
  const [pendingDraft, setPendingDraft] = useState<PendingTranscriptDraft | null>(null);
  const [playingTurnId, setPlayingTurnId] = useState<string | null>(null);
  const [ttsFailedTurnIds, setTtsFailedTurnIds] = useState<Record<string, string>>({});
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [recordStartedAt, setRecordStartedAt] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [playbackLevel, setPlaybackLevel] = useState(0);
  const [hasLivePlaybackSamples, setHasLivePlaybackSamples] = useState(false);
  const [gracefulPromptText, setGracefulPromptText] = useState<string | null>(null);

  const objectUrlsRef = useRef<string[]>([]);
  const mountedRef = useRef(true);
  const opSeqRef = useRef(0);
  const pendingSessionPromiseRef = useRef<Promise<string> | null>(null);
  const lastSampleTsRef = useRef(0);
  const gracefulQuestionIdxRef = useRef(0);
  const onSessionCreatedRef = useRef(options?.onSessionCreated);
  onSessionCreatedRef.current = options?.onSessionCreated;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      opSeqRef.current += 1;
      for (const u of objectUrlsRef.current) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // Ignore cleanup errors on non-web runtimes
        }
      }
      objectUrlsRef.current = [];
    };
  }, []);

  // Capture real playback audio sample amplitude cleanly when platform supports sampling
  useAudioSampleListener(player, (sample) => {
    if (!mountedRef.current || !playerStatus.playing) return;
    const now = Date.now();
    if (now - lastSampleTsRef.current < 65) return;
    lastSampleTsRef.current = now;

    const frames = sample?.channels?.[0]?.frames;
    if (!frames || frames.length === 0) return;

    let sumSq = 0;
    const step = Math.max(1, Math.floor(frames.length / 128));
    let count = 0;
    for (let i = 0; i < frames.length; i += step) {
      const v = frames[i] ?? 0;
      sumSq += v * v;
      count += 1;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    // Typical speech RMS ranges 0.01..0.35 -> normalize gently into 0..1
    const normalized = Math.max(0, Math.min(1, rms * 3.4));
    setHasLivePlaybackSamples(true);
    setPlaybackLevel(normalized);
  });

  useEffect(() => {
    if (!playerStatus.playing) {
      setPlaybackLevel(0);
    }
  }, [playerStatus.playing]);

  // Check mic permission once on mount
  useEffect(() => {
    let active = true;
    async function checkPerm() {
      try {
        const res = await getRecordingPermissionsAsync();
        if (!active) return;
        setMicPermission(res.granted ? 'granted' : res.status === 'denied' ? 'denied' : 'unknown');
      } catch {
        if (active) setMicPermission('unavailable');
      }
    }
    void checkPerm();
    return () => {
      active = false;
    };
  }, []);

  // Synchronize top-level session status transitions without clobbering active recording/processing states
  useEffect(() => {
    if (!session || !detail) return;
    const busyStates: VoiceInteractionState[] = [
      'requesting_permission',
      'recording',
      'uploading',
      'transcribing',
      'analysing',
      'generating_speech',
      'playing_response',
    ];
    if (busyStates.includes(interactionState)) return;

    if (session.status === 'completed') {
      setInteractionState('completed');
    } else if (session.status === 'paused') {
      setInteractionState('paused');
    } else if (
      interactionState === 'paused' ||
      interactionState === 'completed' ||
      interactionState === 'idle'
    ) {
      setInteractionState(session.turnCount > 0 ? 'waiting_for_student' : 'idle');
    }
  }, [session?.status, session?.turnCount, detail?.turns.length]);

  // Live elapsed timer fallback while recording
  useEffect(() => {
    if (interactionState !== 'recording' || !recordStartedAt) {
      setElapsedMs(0);
      return;
    }
    const timer = setInterval(() => {
      const liveRecorderMs = recorderState.durationMillis ?? 0;
      setElapsedMs(Math.max(liveRecorderMs, Date.now() - recordStartedAt));
    }, 150);
    return () => clearInterval(timer);
  }, [interactionState, recordStartedAt, recorderState.durationMillis]);

  // Move out of playing_response cleanly when audio finishes
  useEffect(() => {
    if (interactionState === 'playing_response' && playerStatus.didJustFinish) {
      setPlayingTurnId(null);
      setPlaybackLevel(0);
      setInteractionState(session?.status === 'completed' ? 'completed' : 'waiting_for_student');
    }
  }, [interactionState, playerStatus.didJustFinish, session?.status]);

  const invalidateProgressCaches = useCallback(
    async (topicId?: string, overrideSessionId?: string) => {
      const targetSid = overrideSessionId ?? sessionId;
      await Promise.all([
        ...(targetSid ? [queryClient.invalidateQueries({ queryKey: ['voice-session', targetSid] })] : []),
        queryClient.invalidateQueries({ queryKey: ['voice-sessions'] }),
        queryClient.invalidateQueries({ queryKey: ['student-dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['student-progress'] }),
        ...(topicId ? [queryClient.invalidateQueries({ queryKey: ['student-topic', topicId] })] : []),
      ]);
    },
    [queryClient, sessionId]
  );

  const stopPlayback = useCallback(() => {
    try {
      player.pause();
      void player.seekTo(0);
    } catch {
      // Safe no-op if player is not yet loaded
    }
    setPlayingTurnId(null);
    setPlaybackLevel(0);
    if (interactionState === 'playing_response') {
      setInteractionState(
        session?.status === 'completed'
          ? 'completed'
          : session?.status === 'paused'
          ? 'paused'
          : 'waiting_for_student'
      );
    }
  }, [player, interactionState, session?.status]);

  const playTurnAudio = useCallback(
    async (turnId: string, overrideSessionStatus?: string) => {
      setErrorMessage(null);
      const myOp = ++opSeqRef.current;
      try {
        try {
          await setAudioModeAsync({
            allowsRecording: false,
            playsInSilentMode: true,
          });
        } catch {
          // Ignore on Web runtimes without native audio mode support
        }
        const { uri, isObjectUrl } = await fetchAuthenticatedTurnAudioUri(turnId);
        if (isObjectUrl) {
          objectUrlsRef.current.push(uri);
        }
        if (!mountedRef.current || opSeqRef.current !== myOp) return;
        player.replace({ uri });
        player.play();
        setPlayingTurnId(turnId);
        setInteractionState('playing_response');
      } catch (err) {
        if (!mountedRef.current || opSeqRef.current !== myOp) return;
        setPlayingTurnId(null);
        setPlaybackLevel(0);
        setNoticeMessage(
          err instanceof Error
            ? `Audio playback unavailable (${err.message}). Read response below.`
            : 'Audio playback unavailable right now. Read response below.'
        );
        const effStatus = overrideSessionStatus ?? session?.status;
        setInteractionState(effStatus === 'completed' ? 'completed' : 'waiting_for_student');
      }
    },
    [player, session?.status]
  );

  const ensureSessionReady = useCallback(
    async (ctx: {
      courseId: string;
      topicId: string;
      languageMode?: LanguagePreference;
      learningMode?: LearningMode;
    }): Promise<string> => {
      if (sessionId) return sessionId;
      if (pendingSessionPromiseRef.current) {
        return pendingSessionPromiseRef.current;
      }
      const p = (async () => {
        const created = await startVoiceSession({
          courseId: ctx.courseId,
          topicId: ctx.topicId,
          languageMode: ctx.languageMode ?? options?.preferredLanguage ?? 'en',
          learningMode: ctx.learningMode ?? 'diagnostic',
          modality: 'voice',
          selectedObjectiveIds: [],
        });
        const newId = created.session.id;
        if (mountedRef.current) {
          setInternalSessionId(newId);
          onSessionCreatedRef.current?.(newId);
          await queryClient.invalidateQueries({ queryKey: ['voice-sessions'] });
        }
        return newId;
      })();
      pendingSessionPromiseRef.current = p;
      try {
        return await p;
      } finally {
        if (pendingSessionPromiseRef.current === p) {
          pendingSessionPromiseRef.current = null;
        }
      }
    },
    [sessionId, options?.preferredLanguage, queryClient]
  );

  const startRecording = useCallback(
    async (autoCreateContext?: {
      courseId: string;
      topicId: string;
      languageMode?: LanguagePreference;
      learningMode?: LearningMode;
    } | null) => {
      if (session?.status === 'completed') return;
      if (
        interactionState === 'uploading' ||
        interactionState === 'transcribing' ||
        interactionState === 'analysing' ||
        interactionState === 'generating_speech' ||
        interactionState === 'requesting_permission'
      ) {
        return;
      }

      setErrorMessage(null);
      setNoticeMessage(null);
      setGracefulPromptText(null);
      setPendingDraft(null);

      // Interrupt active AI playback seamlessly when student taps to speak
      if (interactionState === 'playing_response' || playingTurnId) {
        stopPlayback();
      }

      const myOp = ++opSeqRef.current;
      setInteractionState('requesting_permission');

      try {
        const perm = await requestRecordingPermissionsAsync();
        if (!mountedRef.current || opSeqRef.current !== myOp) return;

        if (!perm.granted) {
          setMicPermission('denied');
          setErrorMessage('Microphone permission denied. Type your message instead.');
          setInteractionState('error');
          return;
        }
        setMicPermission('granted');

        // Start session concurrently in background while student begins speaking immediately
        if (!sessionId && autoCreateContext) {
          void ensureSessionReady(autoCreateContext).catch(() => {
            // Surface failure cleanly upon stopAndSubmit
          });
        }

        try {
          await setAudioModeAsync({
            allowsRecording: true,
            playsInSilentMode: true,
          });
        } catch {
          // Ignore on Web runtimes without native audio mode support
        }
        await recorder.prepareToRecordAsync();
        if (!mountedRef.current || opSeqRef.current !== myOp) return;

        recorder.record();
        setRecordStartedAt(Date.now());
        setInteractionState('recording');
      } catch (err) {
        if (!mountedRef.current || opSeqRef.current !== myOp) return;
        setMicPermission('unavailable');
        setErrorMessage(
          err instanceof Error
            ? `Microphone unavailable (${err.message}). Try typing below.`
            : 'Microphone unavailable on this device. Use typing below.'
        );
        setInteractionState('error');
      }
    },
    [
      session?.status,
      sessionId,
      interactionState,
      playingTurnId,
      stopPlayback,
      ensureSessionReady,
      recorder,
    ]
  );

  const cancelRecording = useCallback(async () => {
    opSeqRef.current += 1;
    try {
      await recorder.stop();
    } catch {
      // Ignore if recorder had already stopped
    }
    setRecordStartedAt(null);
    setElapsedMs(0);
    setInteractionState(session && session.turnCount > 0 ? 'waiting_for_student' : 'idle');
  }, [recorder, session]);

  const triggerGracefulNextQuestion = useCallback(
    async (opts?: {
      objectives?: Array<{ statement: string }>;
      topicTitle?: string | null;
      languageMode?: LanguagePreference;
    }) => {
      const myOp = ++opSeqRef.current;
      const idx = ++gracefulQuestionIdxRef.current;
      const effObjectives =
        opts?.objectives && opts.objectives.length > 0
          ? opts.objectives
          : detail?.objectives ?? [];
      const nextText = buildGracefulNextQuestionText(
        effObjectives,
        idx,
        opts?.topicTitle ?? detail?.topic.title
      );
      const effLang = opts?.languageMode ?? session?.languageMode ?? options?.preferredLanguage ?? 'en';

      setErrorMessage(null);
      setNoticeMessage(null);
      setGracefulPromptText(nextText);
      setInteractionState('generating_speech');

      try {
        try {
          await setAudioModeAsync({
            allowsRecording: false,
            playsInSilentMode: true,
          });
        } catch {
          // Ignore on Web
        }
        const { uri, isObjectUrl } = await fetchSpokenPromptAudioUri(nextText, effLang);
        if (isObjectUrl) {
          objectUrlsRef.current.push(uri);
        }
        if (!mountedRef.current || opSeqRef.current !== myOp) return;
        player.replace({ uri });
        player.play();
        setPlayingTurnId(null);
        setInteractionState('playing_response');
      } catch {
        if (!mountedRef.current || opSeqRef.current !== myOp) return;
        // Seamless browser SpeechSynthesis fallback if TTS audio request fails
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          try {
            window.speechSynthesis.cancel();
            const utter = new window.SpeechSynthesisUtterance(nextText);
            window.speechSynthesis.speak(utter);
          } catch {
            // Ignore speech synthesis restrictions
          }
        }
        setInteractionState(session?.status === 'completed' ? 'completed' : 'waiting_for_student');
      }
    },
    [detail?.objectives, detail?.topic.title, session?.languageMode, session?.status, options?.preferredLanguage, player]
  );

  const stopAndSubmit = useCallback(
    async (opts?: {
      autoCreateContext?: {
        courseId: string;
        topicId: string;
        languageMode?: LanguagePreference;
        learningMode?: LearningMode;
      } | null;
      fallbackObjectives?: Array<{ statement: string }>;
      topicTitle?: string | null;
      ambiguousMode?: boolean;
      onResolvedIntent?: (res: ResolveVoiceIntentResponse) => Promise<void> | void;
    }) => {
      if (interactionState !== 'recording') return;
      const myOp = ++opSeqRef.current;
      setErrorMessage(null);
      setNoticeMessage(null);

      const capturedDuration = Math.max(
        elapsedMs,
        recorderState.durationMillis ?? 0,
        recordStartedAt ? Date.now() - recordStartedAt : 0
      );

      setInteractionState('uploading');
      try {
        await recorder.stop();
        setRecordStartedAt(null);
        const uri = recorder.uri;
        if (!uri) {
          await triggerGracefulNextQuestion({
            objectives: opts?.fallbackObjectives,
            topicTitle: opts?.topicTitle,
            languageMode: opts?.autoCreateContext?.languageMode,
          });
          return;
        }

        // Branch A: Spoken intention resolution when context was ambiguous
        if (opts?.ambiguousMode && !sessionId) {
          setInteractionState('transcribing');
          const intentRes = await resolveVoiceSpokenIntent({
            uri,
            durationMs: capturedDuration,
            languageHint: options?.preferredLanguage ?? 'en',
          });
          if (!mountedRef.current || opSeqRef.current !== myOp) return;
          if (intentRes.status === 'resolved' && intentRes.courseId && intentRes.topicId) {
            setInteractionState('analysing');
            const newSid = await ensureSessionReady({
              courseId: intentRes.courseId,
              topicId: intentRes.topicId,
              languageMode: options?.preferredLanguage ?? 'en',
              learningMode: 'diagnostic',
            });
            await opts.onResolvedIntent?.(intentRes);
            await invalidateProgressCaches(intentRes.topicId, newSid);
            const detailFresh = await fetchVoiceSessionDetail(newSid);
            const openingTurn = detailFresh.turns[detailFresh.turns.length - 1];
            if (openingTurn?.ttsAudioPath && openingTurn.speaker === 'tutor') {
              await playTurnAudio(openingTurn.id, detailFresh.session.status);
            } else {
              setInteractionState('waiting_for_student');
            }
          } else {
            await opts.onResolvedIntent?.(intentRes);
            setNoticeMessage(
              intentRes.clarificationQuestion ||
                'Which course or topic would you like to practice?'
            );
            setInteractionState('idle');
          }
          return;
        }

        // Branch B: Normal voice turn against active/ensured session
        let activeSid = sessionId;
        if (!activeSid) {
          if (!opts?.autoCreateContext) {
            await triggerGracefulNextQuestion({
              objectives: opts?.fallbackObjectives,
              topicTitle: opts?.topicTitle,
            });
            return;
          }
          activeSid = await ensureSessionReady(opts.autoCreateContext);
        }

        setInteractionState('transcribing');
        const clientTurnId = makeClientTurnId();
        const effLang =
          session?.languageMode ??
          opts?.autoCreateContext?.languageMode ??
          options?.preferredLanguage ??
          'en';

        let sttRes;
        try {
          sttRes = await transcribeVoiceAudio(activeSid, {
            uri,
            durationMs: capturedDuration,
            languageHint: effLang,
            clientTurnId,
          });
        } catch {
          if (!mountedRef.current || opSeqRef.current !== myOp) return;
          await triggerGracefulNextQuestion({
            objectives: opts?.fallbackObjectives,
            topicTitle: opts?.topicTitle,
            languageMode: effLang,
          });
          return;
        }
        if (!mountedRef.current || opSeqRef.current !== myOp) return;

        const cleaned = (sttRes.rawTranscript || '').trim();
        if (!cleaned || sttRes.unclearAudio) {
          await triggerGracefulNextQuestion({
            objectives: opts?.fallbackObjectives,
            topicTitle: opts?.topicTitle,
            languageMode: effLang,
          });
          return;
        }

        setInteractionState('analysing');
        const turnRes = await submitVoiceTurn({
          sessionId: activeSid,
          clientTurnId,
          turnId: sttRes.turnId,
          modality: 'voice',
          transcriptText: sttRes.rawTranscript,
          editedTranscript: cleaned,
          languageHint: (sttRes.detectedLanguage ?? effLang) as LanguagePreference,
          learningMode:
            session?.learningMode ?? opts?.autoCreateContext?.learningMode ?? 'diagnostic',
          durationMs: capturedDuration,
          generateSpeech: true,
        });
        if (!mountedRef.current || opSeqRef.current !== myOp) return;

        setGracefulPromptText(null);
        setPendingDraft(null);
        await invalidateProgressCaches(
          session?.topicId ?? opts?.autoCreateContext?.topicId,
          activeSid
        );

        if (turnRes.ttsAvailable && turnRes.tutorTurn.id) {
          setInteractionState('generating_speech');
          await playTurnAudio(turnRes.tutorTurn.id, turnRes.session.status);
        } else {
          if (!turnRes.ttsAvailable && turnRes.ttsError) {
            setTtsFailedTurnIds((prev) => ({
              ...prev,
              [turnRes.tutorTurn.id]: turnRes.ttsError || 'Voice playback unavailable.',
            }));
          }
          setInteractionState(
            turnRes.session.status === 'completed' ? 'completed' : 'waiting_for_student'
          );
        }
      } catch {
        if (!mountedRef.current || opSeqRef.current !== myOp) return;
        setRecordStartedAt(null);
        await triggerGracefulNextQuestion({
          objectives: opts?.fallbackObjectives,
          topicTitle: opts?.topicTitle,
          languageMode: opts?.autoCreateContext?.languageMode,
        });
      }
    },
    [
      interactionState,
      elapsedMs,
      recorderState.durationMillis,
      recordStartedAt,
      recorder,
      sessionId,
      options?.preferredLanguage,
      ensureSessionReady,
      session?.languageMode,
      session?.learningMode,
      session?.topicId,
      invalidateProgressCaches,
      playTurnAudio,
      triggerGracefulNextQuestion,
    ]
  );

  const submitTextTurn = useCallback(
    async (opts: {
      text: string;
      autoCreateContext?: {
        courseId: string;
        topicId: string;
        languageMode?: LanguagePreference;
        learningMode?: LearningMode;
      } | null;
      generateSpeech?: boolean;
      overrideLanguage?: LanguagePreference;
      learningMode?: LearningMode;
    }) => {
      const trimmed = opts.text.trim();
      if (!trimmed) {
        setErrorMessage('Enter a short response before sending.');
        return;
      }
      if (interactionState === 'playing_response' || playingTurnId) {
        stopPlayback();
      }

      const myOp = ++opSeqRef.current;
      setErrorMessage(null);
      setNoticeMessage(null);
      setInteractionState('analysing');

      const draft = pendingDraft;
      const clientTurnId = draft?.clientTurnId ?? makeClientTurnId();
      const shouldSpeak = opts.generateSpeech ?? session?.modality !== 'text_fallback';

      try {
        const activeSid =
          sessionId ??
          (opts.autoCreateContext ? await ensureSessionReady(opts.autoCreateContext) : null);
        if (!activeSid) {
          throw new Error('Pick a course or topic before sending.');
        }

        const effLang =
          opts.overrideLanguage ??
          draft?.detectedLanguage ??
          session?.languageMode ??
          opts.autoCreateContext?.languageMode ??
          options?.preferredLanguage ??
          'en';

        const res = await submitVoiceTurn({
          sessionId: activeSid,
          clientTurnId,
          turnId: draft?.turnId,
          modality: draft ? 'voice' : 'text',
          transcriptText: draft?.rawTranscript ?? trimmed,
          editedTranscript: trimmed,
          languageHint: effLang,
          learningMode:
            opts.learningMode ??
            session?.learningMode ??
            opts.autoCreateContext?.learningMode ??
            'diagnostic',
          durationMs: draft?.durationMs,
          generateSpeech: shouldSpeak,
        });
        if (!mountedRef.current || opSeqRef.current !== myOp) return;

        setPendingDraft(null);
        await invalidateProgressCaches(
          session?.topicId ?? opts.autoCreateContext?.topicId,
          activeSid
        );

        if (shouldSpeak && res.ttsAvailable && res.tutorTurn.id) {
          setInteractionState('generating_speech');
          await playTurnAudio(res.tutorTurn.id, res.session.status);
        } else {
          if (shouldSpeak && !res.ttsAvailable && res.ttsError) {
            setTtsFailedTurnIds((prev) => ({
              ...prev,
              [res.tutorTurn.id]: res.ttsError || 'Speech synthesis failed.',
            }));
            setNoticeMessage('Voice audio unavailable right now. Read the reply below.');
          }
          setInteractionState(
            res.session.status === 'completed' ? 'completed' : 'waiting_for_student'
          );
        }
      } catch (err) {
        if (!mountedRef.current || opSeqRef.current !== myOp) return;
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Unable to send response right now. Please try again.'
        );
        setInteractionState('error');
      }
    },
    [
      interactionState,
      playingTurnId,
      stopPlayback,
      pendingDraft,
      session?.modality,
      session?.languageMode,
      session?.learningMode,
      session?.topicId,
      sessionId,
      ensureSessionReady,
      options?.preferredLanguage,
      invalidateProgressCaches,
      playTurnAudio,
    ]
  );

  const retrySpeechForTurn = useCallback(
    async (turnId: string) => {
      setErrorMessage(null);
      setNoticeMessage(null);
      try {
        const res = await retryTurnTts(turnId);
        if (res.ttsAvailable) {
          setTtsFailedTurnIds((prev) => {
            const next = { ...prev };
            delete next[turnId];
            return next;
          });
          await invalidateProgressCaches(session?.topicId);
          await playTurnAudio(turnId);
        } else {
          const msg = res.ttsError || 'Voice synthesis remained unavailable.';
          setTtsFailedTurnIds((prev) => ({ ...prev, [turnId]: msg }));
          setNoticeMessage(msg);
        }
      } catch (err) {
        setNoticeMessage(err instanceof Error ? err.message : 'Unable to retry speech generation.');
      }
    },
    [invalidateProgressCaches, session?.topicId, playTurnAudio]
  );

  const handlePause = useCallback(async () => {
    if (!session) return;
    stopPlayback();
    try {
      await pauseVoiceSession(session.id);
      await invalidateProgressCaches(session.topicId);
      setInteractionState('paused');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to pause session.');
    }
  }, [session, stopPlayback, invalidateProgressCaches]);

  const handleResume = useCallback(async () => {
    if (!session) return;
    setErrorMessage(null);
    try {
      await resumeVoiceSession(session.id);
      await invalidateProgressCaches(session.topicId);
      setInteractionState(session.turnCount > 0 ? 'waiting_for_student' : 'idle');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to resume session.');
    }
  }, [session, invalidateProgressCaches]);

  const handleSwitchMode = useCallback(
    async (mode: LearningMode) => {
      if (!session || session.learningMode === mode || session.status === 'completed') return;
      setErrorMessage(null);
      try {
        await switchVoiceSessionMode(session.id, mode);
        await invalidateProgressCaches(session.topicId);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to switch learning mode.');
      }
    },
    [session, invalidateProgressCaches]
  );

  const handleComplete = useCallback(
    async (reason = 'student_completed') => {
      if (!session) return;
      stopPlayback();
      setErrorMessage(null);
      try {
        await completeVoiceSession(session.id, reason);
        await invalidateProgressCaches(session.topicId);
        setPendingDraft(null);
        setInteractionState('completed');
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to complete session.');
      }
    },
    [session, stopPlayback, invalidateProgressCaches]
  );

  const resetActiveSessionBinding = useCallback(() => {
    stopPlayback();
    opSeqRef.current += 1;
    pendingSessionPromiseRef.current = null;
    setInternalSessionId(undefined);
    setPendingDraft(null);
    setErrorMessage(null);
    setNoticeMessage(null);
    setInteractionState('idle');
  }, [stopPlayback]);

  // Real metering normalized (0..1) ONLY when hardware/browser actually reports dBFS metering
  const rawMetering = recorderState.metering;
  const hasLiveMicMetering =
    interactionState === 'recording' &&
    typeof rawMetering === 'number' &&
    Number.isFinite(rawMetering);
  const micLevel = hasLiveMicMetering
    ? Math.max(0, Math.min(1, (rawMetering + 55) / 48))
    : 0;

  const playbackProgress: PlaybackProgressInfo = {
    playing: playerStatus.playing,
    currentTime: Number.isFinite(playerStatus.currentTime) ? playerStatus.currentTime : 0,
    duration: Number.isFinite(playerStatus.duration) ? playerStatus.duration : 0,
  };

  return {
    sessionId,
    detailQuery,
    detail,
    session,
    interactionState,
    micPermission,
    elapsedMs,
    micLevel,
    hasLiveMicMetering,
    playbackLevel,
    hasLivePlaybackSamples,
    playbackProgress,
    pendingDraft,
    playingTurnId,
    ttsFailedTurnIds,
    noticeMessage,
    errorMessage,
    gracefulPromptText,
    setNoticeMessage,
    setErrorMessage,
    startRecording,
    cancelRecording,
    stopAndSubmit,
    submitConfirmedTurn: submitTextTurn,
    playTurnAudio,
    stopPlayback,
    retrySpeechForTurn,
    handlePause,
    handleResume,
    handleSwitchMode,
    handleComplete,
    resetActiveSessionBinding,
    updateDraftText: (nextText: string) =>
      setPendingDraft((prev) => (prev ? { ...prev, editedTranscript: nextText } : prev)),
    discardPendingDraft: () => {
      setPendingDraft(null);
      setInteractionState(session && session.turnCount > 0 ? 'waiting_for_student' : 'idle');
    },
    clearMessages: () => {
      setErrorMessage(null);
      setNoticeMessage(null);
      if (interactionState === 'error') {
        setInteractionState(session && session.turnCount > 0 ? 'waiting_for_student' : 'idle');
      }
    },
  };
}
