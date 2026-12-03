'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Play, RotateCcw, Sparkles } from 'lucide-react';
import { AreteOrb, type AreteOrbPhase } from '@/components/landing/AreteOrb';
import { usePrefersReducedMotion } from '@/components/landing/useReducedMotion';

interface DialogueTurn {
  id: string;
  speaker: 'Student' | 'Arete';
  text: string;
  phaseAfter: AreteOrbPhase;
}

const CONVERSATION_TURNS: DialogueTurn[] = [
  {
    id: 't1',
    speaker: 'Student',
    text: 'I think acceleration means an object is moving faster.',
    phaseAfter: 'listening',
  },
  {
    id: 't2',
    speaker: 'Arete',
    text: 'What happens when an object slows down? Is it still accelerating?',
    phaseAfter: 'speaking',
  },
  {
    id: 't3',
    speaker: 'Student',
    text: 'I guess not, because its speed is decreasing.',
    phaseAfter: 'listening',
  },
  {
    id: 't4',
    speaker: 'Arete',
    text: "Let's explore the difference between speed and acceleration.",
    phaseAfter: 'speaking',
  },
];

const LANGUAGE_BADGES = [
  { code: 'EN' },
  { code: 'HI' },
  { code: 'Hinglish' },
] as const;

type DemoLangCode = (typeof LANGUAGE_BADGES)[number]['code'];

const WAVE_BAR_WEIGHTS = [
  0.28, 0.52, 0.85, 0.62, 0.96, 0.44, 0.78, 0.92, 0.55, 0.84, 0.42, 0.68, 0.95, 0.58, 0.76, 0.34,
  0.64, 0.88, 0.48, 0.72, 0.36, 0.54, 0.3,
];

export function VoiceConversationDemo() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [visibleCount, setVisibleCount] = useState(1);
  const [phase, setPhase] = useState<AreteOrbPhase>('listening');
  const [playing, setPlaying] = useState(true);
  const [hasEntered, setHasEntered] = useState(false);
  const [selectedLang, setSelectedLang] = useState<DemoLangCode>('EN');
  const [waveTick, setWaveTick] = useState(0);

  const effectiveCount = reducedMotion ? CONVERSATION_TURNS.length : visibleCount;
  const effectivePhase: AreteOrbPhase = reducedMotion ? 'speaking' : phase;
  const isPlaying = reducedMotion ? false : playing;

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setHasEntered(true);
        }
      },
      { threshold: 0.2 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Progressive conversation timeline: Listening -> Thinking -> Responding
  useEffect(() => {
    if (!hasEntered || !playing || reducedMotion) return;

    const timer = window.setTimeout(() => {
      if (visibleCount < CONVERSATION_TURNS.length) {
        const nextTurn = CONVERSATION_TURNS[visibleCount];
        if (nextTurn.speaker === 'Arete' && phase !== 'thinking') {
          setPhase('thinking');
          return;
        }
        setVisibleCount((c) => c + 1);
        setPhase(nextTurn.phaseAfter);
      } else {
        setPhase('idle');
        setPlaying(false);
      }
    }, phase === 'thinking' ? 1150 : 2100);

    return () => window.clearTimeout(timer);
  }, [hasEntered, playing, reducedMotion, visibleCount, phase]);

  // Smooth audio waveform animation synced to listening / thinking / speaking
  useEffect(() => {
    if (reducedMotion || !hasEntered || effectivePhase === 'idle') return;
    let rafId = 0;
    let last = 0;
    const step = (now: number) => {
      if (now - last > 55) {
        setWaveTick(now * 0.004);
        last = now;
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [reducedMotion, hasEntered, effectivePhase]);

  function handleReplay() {
    setVisibleCount(1);
    setPhase('listening');
    setPlaying(true);
  }

  function handleTogglePlay() {
    if (!isPlaying && effectiveCount >= CONVERSATION_TURNS.length) {
      handleReplay();
      return;
    }
    setPlaying((p) => !p);
  }

  const phaseLabel =
    effectivePhase === 'listening'
      ? 'Listening'
      : effectivePhase === 'thinking'
      ? 'Thinking'
      : effectivePhase === 'speaking'
      ? 'Responding'
      : 'Ready';

  const phaseToneClass =
    effectivePhase === 'thinking'
      ? 'border-[#c4b5fd]/40 bg-[#c4b5fd]/10 text-[#6d28d9] dark:text-[#e9d5ff]'
      : effectivePhase === 'speaking'
      ? 'border-[#8b5cf6]/40 bg-[#8b5cf6]/10 text-[#6d28d9] dark:text-[#c4b5fd]'
      : effectivePhase === 'listening'
      ? 'border-[#10b981]/35 bg-[#10b981]/10 text-[#10b981]'
      : 'border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[var(--color-mute)]';

  const orbEnergy =
    effectivePhase === 'speaking'
      ? 0.8
      : effectivePhase === 'listening'
      ? 0.65
      : effectivePhase === 'thinking'
      ? 0.45
      : 0.16;

  return (
    <div
      ref={sectionRef}
      className="rounded-[16px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)]"
    >
      {/* Top Voice Console Bar: Mini Orb + State + Waveform + Language Badges */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--color-hairline)] px-5 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <AreteOrb
            size={44}
            phase={effectivePhase}
            energy={orbEnergy}
            interactive={false}
            showRings={false}
          />
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${phaseToneClass}`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {phaseLabel}
          </span>
        </div>

        {/* Animated Audio Waveform */}
        <div className="flex w-full items-center justify-between gap-3 sm:w-auto sm:justify-end sm:gap-4">
          <div
            aria-hidden="true"
            className="flex h-7 items-center gap-[3px] pr-1 sm:h-8 sm:px-2"
          >
            {WAVE_BAR_WEIGHTS.map((weight, idx) => {
              const amp =
                effectivePhase === 'idle' || reducedMotion
                  ? 0.25
                  : effectivePhase === 'thinking'
                  ? 0.35 + Math.abs(Math.sin(waveTick * 0.9 + idx * 0.45)) * 0.3
                  : 0.25 + Math.abs(Math.sin(waveTick * 1.45 + idx * 0.55)) * 0.75;
              const hPct = Math.round(Math.max(18, Math.min(100, weight * amp * 100)));
              const barColor =
                effectivePhase === 'thinking'
                  ? 'bg-[#c4b5fd]'
                  : effectivePhase === 'speaking'
                  ? 'bg-[#8b5cf6] dark:bg-[#a78bfa]'
                  : effectivePhase === 'listening'
                  ? 'bg-[#10b981]'
                  : 'bg-[var(--color-hairline-strong)]';
              return (
                <span
                  key={idx}
                  className={`${
                    idx > 14 ? 'hidden sm:inline-block' : 'inline-block'
                  } w-[2.5px] rounded-full transition-[height,background-color] duration-150 ${barColor}`}
                  style={{ height: `${hPct}%` }}
                />
              );
            })}
          </div>

          {/* Language indicator pills */}
          <div
            role="group"
            aria-label="Supported voice languages"
            className="inline-flex items-center rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-0.5"
          >
            {LANGUAGE_BADGES.map((lang) => {
              const active = selectedLang === lang.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => setSelectedLang(lang.code)}
                  className={`rounded-[6px] px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                      : 'text-[var(--color-body)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  {lang.code}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Progressive Dialogue Stream */}
      <div className="space-y-4 px-5 py-6 sm:px-8 sm:py-7">
        {CONVERSATION_TURNS.slice(0, effectiveCount).map((turn) => {
          const isArete = turn.speaker === 'Arete';
          return (
            <div
              key={turn.id}
              className={`flex flex-col gap-1.5 transition-opacity duration-300 ${
                isArete ? 'items-start' : 'items-end'
              }`}
            >
              <div className="flex items-center gap-2 px-1">
                {isArete ? (
                  <Sparkles className="h-3 w-3 text-[#8b5cf6]" aria-hidden="true" />
                ) : (
                  <Mic className="h-3 w-3 text-[var(--color-link)]" aria-hidden="true" />
                )}
                <span className="font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--color-mute)]">
                  {turn.speaker}
                </span>
              </div>

              <div
                className={`max-w-[540px] rounded-[12px] border px-4 py-3 text-[15px] leading-6 ${
                  isArete
                    ? 'border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[var(--color-ink)]'
                    : 'border-[var(--color-link)]/25 bg-[var(--color-link)]/8 text-[var(--color-ink)]'
                }`}
              >
                “{turn.text}”
              </div>
            </div>
          );
        })}

        {effectivePhase === 'thinking' ? (
          <div className="flex items-center gap-2.5 pt-1 text-xs text-[var(--color-mute)]">
            <span className="inline-flex gap-1" aria-hidden="true">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#8b5cf6]" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#8b5cf6] [animation-delay:150ms]" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#8b5cf6] [animation-delay:300ms]" />
            </span>
            <span className="font-mono text-[11px]">Checking response...</span>
          </div>
        ) : null}
      </div>

      {/* Minimal Playback Bar */}
      <div className="flex items-center justify-between gap-3 border-t border-[var(--color-hairline)] bg-[var(--color-canvas)]/60 px-5 py-3 sm:px-6">
        <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--color-mute)]">
          Sample dialogue
        </span>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 pr-1">
            {CONVERSATION_TURNS.map((turn, idx) => (
              <button
                key={turn.id}
                type="button"
                aria-label={`Show turn ${idx + 1}`}
                onClick={() => {
                  setPlaying(false);
                  setVisibleCount(idx + 1);
                  setPhase(turn.phaseAfter);
                }}
                className={`h-1.5 rounded-full transition-all ${
                  idx < effectiveCount
                    ? 'w-4 bg-[var(--color-ink)]'
                    : 'w-1.5 bg-[var(--color-hairline-strong)]'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={handleTogglePlay}
            className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-2.5 text-xs font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-hairline-soft)]"
          >
            {isPlaying ? (
              <>
                <Pause className="h-3 w-3" aria-hidden="true" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3" aria-hidden="true" />
                <span>{effectiveCount >= CONVERSATION_TURNS.length ? 'Play again' : 'Play'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleReplay}
            aria-label="Replay conversation"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] text-[var(--color-body)] transition-colors hover:bg-[var(--color-hairline-soft)] hover:text-[var(--color-ink)]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
