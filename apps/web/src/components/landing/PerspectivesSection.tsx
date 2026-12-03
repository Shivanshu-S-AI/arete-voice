'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  Mic,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  TrendingUp,
} from 'lucide-react';
import { usePrefersReducedMotion } from '@/components/landing/useReducedMotion';
import { useWebTheme } from '@/components/ThemeProvider';

interface PerspectivesSectionProps {
  isStaff: boolean;
  isStudent: boolean;
  studentAppUrl: string;
}

type HoveredCard = 'student' | 'educator' | null;

interface TiltState {
  nx: number;
  ny: number;
  px: number;
  py: number;
}

interface MotionConfig {
  distance: number;
  duration: number;
  stagger: number;
  blur: number;
}

const DEFAULT_MOTION_CONFIG: MotionConfig = {
  distance: 64,
  duration: 950,
  stagger: 140,
  blur: 4,
};

const ZERO_TILT: TiltState = { nx: 0, ny: 0, px: 50, py: 50 };

function StudentInterfacePreview({ innerParallax }: { innerParallax: { x: number; y: number } }) {
  return (
    <div className="flex flex-col justify-between">
      {/* Minimal window / app header */}
      <div className="flex items-center justify-between gap-3 border-b border-[var(--color-hairline)] pb-3.5">
        <span className="inline-flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--color-link)]">
          <Mic className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Student Voice</span>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--color-mute)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#10b981]" />
          Concept Check
        </span>
      </div>

      {/* Elevated inner curriculum surface for subtle depth layering */}
      <div
        className="mt-4 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4 transition-transform duration-300 ease-out"
        style={{
          transform: `translate3d(${innerParallax.x}px, ${innerParallax.y}px, 14px)`,
        }}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[var(--color-hairline)] pb-3">
          <div className="flex min-w-0 items-center gap-2">
            <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--color-link)]" aria-hidden="true" />
            <span className="truncate text-xs font-semibold text-[var(--color-ink)]">
              Newton&apos;s Laws of Motion
            </span>
          </div>
          <span className="shrink-0 font-mono text-[10px] text-[var(--color-mute)]">Physics</span>
        </div>

        <div className="divide-y divide-[var(--color-hairline)]">
          <div className="flex items-center justify-between gap-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 text-[#ef4444]" aria-hidden="true" />
              <span className="truncate text-xs text-[var(--color-ink)]">
                Inertia during motion change
              </span>
            </div>
            <span className="shrink-0 rounded-full border border-[#ef4444]/35 bg-[#ef4444]/10 px-2 py-0.5 text-[11px] font-medium text-[#ef4444]">
              Needs Check
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <TrendingUp className="h-4 w-4 shrink-0 text-[#f5a623]" aria-hidden="true" />
              <span className="truncate text-xs text-[var(--color-ink)]">
                Mass and acceleration relation
              </span>
            </div>
            <span className="shrink-0 rounded-full border border-[#f5a623]/35 bg-[#f5a623]/10 px-2 py-0.5 text-[11px] font-medium text-[#f5a623]">
              Growing
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-link)]" aria-hidden="true" />
              <span className="truncate text-xs text-[var(--color-ink)]">
                Action-reaction force pairs
              </span>
            </div>
            <span className="shrink-0 rounded-full border border-[var(--color-link)]/35 bg-[var(--color-link)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--color-link)]">
              Clear
            </span>
          </div>
        </div>
      </div>

      {/* Subtle footer line */}
      <div className="mt-4 flex items-center justify-between gap-2 text-xs text-[var(--color-body)]">
        <span>Explain concepts. Find gaps.</span>
        <span className="font-mono text-[11px] text-[var(--color-mute)]">EN · HI</span>
      </div>
    </div>
  );
}

function EducatorInterfacePreview({ innerParallax }: { innerParallax: { x: number; y: number } }) {
  return (
    <div className="flex flex-col justify-between">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--color-hairline)] pb-3.5">
        <span className="inline-flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-[#8b5cf6]">
          <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Educator Insights</span>
        </span>
        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--color-mute)]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#10b981]" aria-hidden="true" />
          Private
        </span>
      </div>

      {/* Inner aggregated understanding panel */}
      <div
        className="mt-4 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4 transition-transform duration-300 ease-out"
        style={{
          transform: `translate3d(${innerParallax.x}px, ${innerParallax.y}px, 12px)`,
        }}
      >
        <div className="flex items-center gap-2 border-b border-[var(--color-hairline)] pb-3">
          <BarChart3 className="h-3.5 w-3.5 shrink-0 text-[#8b5cf6]" aria-hidden="true" />
          <span className="truncate text-xs font-semibold text-[var(--color-ink)]">
            Cohort Understanding
          </span>
        </div>

        {/* Distribution Bar */}
        <div className="mt-3.5">
          <div className="flex h-2.5 w-full overflow-hidden rounded-full border border-[var(--color-hairline)] bg-[var(--color-hairline-soft)]">
            <div className="h-full w-[42%] bg-[var(--color-link)]" />
            <div className="h-full w-[28%] bg-[#f5a623]" />
            <div className="h-full w-[18%] bg-[#ef4444]" />
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-4 text-[11px] text-[var(--color-body)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[var(--color-link)]" />
              Clear
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#f5a623]" />
              Growing
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#ef4444]" />
              Shared Gap
            </span>
          </div>
        </div>

        {/* Shared Gap Intervention */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-hairline)] pt-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--color-ink)]">
              Common gap: Acceleration vs. Speed
            </p>
            <p className="text-[11px] text-[var(--color-mute)]">Transcripts stay private.</p>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--color-body)]">
              Worked Examples
            </span>
            <span className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--color-body)]">
              Re-explain
            </span>
          </div>
        </div>
      </div>

      {/* Subtle footer line */}
      <div className="mt-4 flex items-center justify-between gap-2 text-xs text-[var(--color-body)]">
        <span>Track class understanding.</span>
      </div>
    </div>
  );
}

export function PerspectivesSection({
  isStaff,
  isStudent,
  studentAppUrl,
}: PerspectivesSectionProps) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);

  const reducedMotion = usePrefersReducedMotion();
  const { isDark } = useWebTheme();

  const [hasEntered, setHasEntered] = useState(false);
  const [canHover, setCanHover] = useState(false);
  const [hoveredCard, setHoveredCard] = useState<HoveredCard>(null);
  const [tilt, setTilt] = useState<TiltState>(ZERO_TILT);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [motionConfig, setMotionConfig] = useState<MotionConfig>(DEFAULT_MOTION_CONFIG);
  const replayTimerRef = useRef<number>(0);

  function triggerReplay() {
    if (reducedMotion) return;
    window.clearTimeout(replayTimerRef.current);
    setHoveredCard(null);
    setTilt(ZERO_TILT);
    setHasEntered(false);
    replayTimerRef.current = window.setTimeout(() => {
      setHasEntered(true);
    }, 60);
  }

  useEffect(() => {
    return () => window.clearTimeout(replayTimerRef.current);
  }, []);

  // Trigger scroll entrance once when section reaches viewport
  useEffect(() => {
    if (reducedMotion) return;
    const el = sectionRef.current;
    if (!el) return;

    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setHasEntered(true);
          obs.disconnect();
        }
      },
      { threshold: 0.16 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [reducedMotion]);

  // Enable pointer-tracking only on pointer-capable devices >= md (768px)
  useEffect(() => {
    if (reducedMotion) return;
    const update = () => {
      const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
      setCanHover(finePointer && window.innerWidth >= 768);
    };
    update();
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      cancelAnimationFrame(rafRef.current);
    };
  }, [reducedMotion]);

  const isRevealed = hasEntered || reducedMotion;
  const interactiveActive = canHover && !reducedMotion;

  function handleCardPointerMove(
    card: 'student' | 'educator',
    e: React.PointerEvent<HTMLDivElement>
  ) {
    if (!interactiveActive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX = e.clientX;
    const clientY = e.clientY;
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const nx = Math.max(-1, Math.min(1, ((clientX - rect.left) / rect.width - 0.5) * 2));
      const ny = Math.max(-1, Math.min(1, ((clientY - rect.top) / rect.height - 0.5) * 2));
      const px = Math.round(((clientX - rect.left) / rect.width) * 100);
      const py = Math.round(((clientY - rect.top) / rect.height) * 100);
      setHoveredCard(card);
      setTilt({ nx, ny, px, py });
    });
  }

  function handleStagePointerLeave() {
    if (!interactiveActive) return;
    cancelAnimationFrame(rafRef.current);
    setHoveredCard(null);
    setTilt(ZERO_TILT);
  }

  // Compute restrained, physically coherent 3D transforms for resting, entrance, and hover states
  const getEducatorTransform = () => {
    if (!isRevealed) {
      return `translate3d(-12px, -${motionConfig.distance}px, 0px) rotateX(4deg) rotateY(-6deg) scale(0.93)`;
    }
    if (hoveredCard === 'educator' && interactiveActive) {
      const rx = 2 - tilt.ny * 4;
      const ry = -3.5 + tilt.nx * 4.5;
      return `translate3d(-4px, -4px, 36px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(0.99)`;
    }
    if (hoveredCard === 'student' && interactiveActive) {
      return 'translate3d(-10px, -6px, 2px) rotateX(3.5deg) rotateY(-5.5deg) scale(0.93)';
    }
    return 'translate3d(0px, 0px, 8px) rotateX(2.5deg) rotateY(-4.5deg) scale(0.95)';
  };

  const getStudentTransform = () => {
    if (!isRevealed) {
      return `translate3d(12px, ${motionConfig.distance}px, 8px) rotateX(3deg) rotateY(-5deg) scale(0.94)`;
    }
    if (hoveredCard === 'student' && interactiveActive) {
      const rx = 1.5 - tilt.ny * 4;
      const ry = -3 + tilt.nx * 4.5;
      return `translate3d(0px, -4px, 52px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(1.015)`;
    }
    if (hoveredCard === 'educator' && interactiveActive) {
      return 'translate3d(14px, 12px, 16px) rotateX(2.5deg) rotateY(-4deg) scale(0.97)';
    }
    return 'translate3d(0px, 0px, 32px) rotateX(1.5deg) rotateY(-3.5deg) scale(1)';
  };

  const educatorParallax =
    hoveredCard === 'educator' && interactiveActive
      ? { x: tilt.nx * 4, y: tilt.ny * 4 }
      : { x: 0, y: 0 };

  const studentParallax =
    hoveredCard === 'student' && interactiveActive
      ? { x: tilt.nx * 4, y: tilt.ny * 4 }
      : { x: 0, y: 0 };

  function renderActions() {
    if (isStaff) {
      return (
        <div className="mt-7 flex flex-wrap items-center gap-3">
          <Link
            href="/dashboard/analytics"
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[100px] bg-[var(--color-primary)] px-6 text-sm font-medium text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)] sm:w-auto"
          >
            <span>Open Class Analytics</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[100px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-6 text-sm font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-hairline-soft)] sm:w-auto"
          >
            <span>Courses Workspace</span>
          </Link>
        </div>
      );
    }

    if (isStudent) {
      return (
        <div className="mt-7 flex flex-wrap items-center gap-3">
          <a
            href={studentAppUrl}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[100px] bg-[var(--color-primary)] px-6 text-sm font-medium text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)] sm:w-auto"
          >
            <Smartphone className="h-4 w-4" aria-hidden="true" />
            <span>Open Student Voice App</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      );
    }

    return (
      <div className="mt-7 flex flex-wrap items-center gap-3">
        <Link
          href="/login"
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[100px] bg-[var(--color-primary)] px-6 text-sm font-medium text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)] sm:w-auto"
        >
          <span>Student Sign In</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <Link
          href="/login?portal=institution"
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[100px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-6 text-sm font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-hairline-soft)] sm:w-auto"
        >
          <GraduationCap className="h-4 w-4" aria-hidden="true" />
          <span>Institution Login</span>
        </Link>
      </div>
    );
  }

  return (
    <div
      ref={sectionRef}
      className="grid items-center gap-12 lg:grid-cols-[0.82fr_1.18fr] lg:gap-12"
    >
      {/* Left Side: Heading + Supporting Description + Student/Institution CTAs */}
      <div
        className={`max-w-[460px] ${
          reducedMotion ? '' : 'transition-all duration-700 ease-out'
        } ${isRevealed ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'}`}
      >
        <h2 className="text-[30px] font-semibold leading-[1.12] tracking-[-0.03em] text-[var(--color-ink)] sm:text-[38px] lg:text-[42px]">
          Built for students and educators.
        </h2>
        <p className="mt-4 text-base leading-7 text-[var(--color-body)]">
          Voice checks for students. Shared class insights for educators.
        </p>

        {renderActions()}

        {/* Temporary compact motion tuning option */}
        {!reducedMotion ? (
          <div className="mt-5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setControlsOpen((o) => !o)}
                aria-expanded={controlsOpen}
                className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-2.5 font-mono text-[11px] text-[var(--color-body)] transition-colors hover:border-[var(--color-hairline-strong)] hover:text-[var(--color-ink)]"
              >
                <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                <span>Motion</span>
              </button>
              <button
                type="button"
                onClick={triggerReplay}
                aria-label="Replay entrance"
                className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-2.5 font-mono text-[11px] text-[var(--color-body)] transition-colors hover:border-[var(--color-hairline-strong)] hover:text-[var(--color-ink)]"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Replay</span>
              </button>
            </div>

            {controlsOpen ? (
              <div className="mt-2.5 grid max-w-[340px] gap-2.5 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-3.5 text-xs">
                <label className="flex items-center justify-between gap-3">
                  <span className="font-mono text-[11px] text-[var(--color-body)]">
                    Distance ({motionConfig.distance}px)
                  </span>
                  <input
                    type="range"
                    min={16}
                    max={140}
                    step={4}
                    value={motionConfig.distance}
                    onChange={(e) =>
                      setMotionConfig((c) => ({ ...c, distance: Number(e.target.value) }))
                    }
                    className="w-32 accent-[var(--color-ink)]"
                  />
                </label>

                <label className="flex items-center justify-between gap-3">
                  <span className="font-mono text-[11px] text-[var(--color-body)]">
                    Duration ({motionConfig.duration}ms)
                  </span>
                  <input
                    type="range"
                    min={350}
                    max={1600}
                    step={50}
                    value={motionConfig.duration}
                    onChange={(e) =>
                      setMotionConfig((c) => ({ ...c, duration: Number(e.target.value) }))
                    }
                    className="w-32 accent-[var(--color-ink)]"
                  />
                </label>

                <label className="flex items-center justify-between gap-3">
                  <span className="font-mono text-[11px] text-[var(--color-body)]">
                    Stagger ({motionConfig.stagger}ms)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    step={20}
                    value={motionConfig.stagger}
                    onChange={(e) =>
                      setMotionConfig((c) => ({ ...c, stagger: Number(e.target.value) }))
                    }
                    className="w-32 accent-[var(--color-ink)]"
                  />
                </label>

                <label className="flex items-center justify-between gap-3">
                  <span className="font-mono text-[11px] text-[var(--color-body)]">
                    Fade blur ({motionConfig.blur}px)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={1}
                    value={motionConfig.blur}
                    onChange={(e) =>
                      setMotionConfig((c) => ({ ...c, blur: Number(e.target.value) }))
                    }
                    className="w-32 accent-[var(--color-ink)]"
                  />
                </label>

                <div className="flex items-center justify-between border-t border-[var(--color-hairline)] pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMotionConfig(DEFAULT_MOTION_CONFIG);
                    }}
                    className="font-mono text-[11px] text-[var(--color-mute)] hover:text-[var(--color-ink)]"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={triggerReplay}
                    className="inline-flex h-7 items-center gap-1 rounded-[6px] bg-[var(--color-primary)] px-2.5 text-[11px] font-medium text-[var(--color-on-primary)]"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Apply &amp; Replay</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Right Side: Overlapping 3D Application Interfaces (Desktop & Tablet) */}
      <div
        ref={stageRef}
        onPointerLeave={handleStagePointerLeave}
        className="relative hidden md:block"
      >
        {/* Soft white/silver ambient surface glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-6 rounded-[24px]"
          style={{
            background: isDark
              ? 'radial-gradient(ellipse 68% 60% at 52% 48%, rgba(255, 255, 255, 0.085) 0%, rgba(212, 212, 216, 0.035) 50%, transparent 78%)'
              : 'radial-gradient(ellipse 68% 60% at 52% 48%, rgba(23, 23, 23, 0.045) 0%, rgba(161, 161, 170, 0.03) 50%, transparent 78%)',
          }}
        />

        {/* Fixed-height 3D perspective stage prevents layout shift during entrance */}
        <div
          className="relative mx-auto h-[500px] w-full max-w-[680px] lg:h-[520px]"
          style={{ perspective: '1350px' }}
        >
          {/* Back Card — Educator Interface */}
          <div
            data-showcase-card="educator"
            onPointerMove={(e) => handleCardPointerMove('educator', e)}
            onPointerEnter={(e) => handleCardPointerMove('educator', e)}
            style={{
              transform: getEducatorTransform(),
              transformStyle: 'preserve-3d',
              filter:
                reducedMotion || isRevealed ? 'blur(0px)' : `blur(${motionConfig.blur}px)`,
              transition: reducedMotion
                ? 'none'
                : hoveredCard === 'educator'
                ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 350ms ease, filter 250ms ease, border-color 250ms ease, box-shadow 300ms ease'
                : `transform ${motionConfig.duration}ms cubic-bezier(0.16, 1, 0.3, 1), opacity ${motionConfig.duration}ms ease-out, filter ${motionConfig.duration}ms ease-out, border-color 300ms ease, box-shadow 400ms ease`,
              boxShadow: isDark
                ? hoveredCard === 'educator'
                  ? '0 32px 68px -20px rgba(0, 0, 0, 0.85), 0 0 0 1px rgba(255, 255, 255, 0.16)'
                  : '0 24px 52px -18px rgba(0, 0, 0, 0.72)'
                : hoveredCard === 'educator'
                ? '0 26px 56px -18px rgba(0, 0, 0, 0.14)'
                : '0 18px 40px -18px rgba(0, 0, 0, 0.08)',
              zIndex: hoveredCard === 'educator' ? 30 : 10,
            }}
            className={`absolute left-0 top-0 w-[76%] max-w-[460px] rounded-[16px] border bg-[var(--color-canvas-elevated)] p-6 lg:w-[74%] ${
              hoveredCard === 'educator'
                ? 'border-[var(--color-hairline-strong)] opacity-100'
                : hoveredCard === 'student'
                ? 'border-[var(--color-hairline)] opacity-85'
                : isRevealed
                ? 'border-[var(--color-hairline)] opacity-95'
                : 'border-[var(--color-hairline)] opacity-0'
            }`}
          >
            {/* Restrained white specular sheen */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-[16px] transition-opacity duration-300"
              style={{
                opacity: hoveredCard === 'educator' ? 1 : 0.4,
                background:
                  hoveredCard === 'educator'
                    ? `radial-gradient(300px circle at ${tilt.px}% ${tilt.py}%, ${
                        isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.55)'
                      }, transparent 70%)`
                    : isDark
                    ? 'linear-gradient(135deg, rgba(255,255,255,0.05) 0%, transparent 45%)'
                    : 'linear-gradient(135deg, rgba(255,255,255,0.6) 0%, transparent 45%)',
              }}
            />

            <div className="relative">
              <EducatorInterfacePreview innerParallax={educatorParallax} />
            </div>
          </div>

          {/* Front Card — Student Interface */}
          <div
            data-showcase-card="student"
            onPointerMove={(e) => handleCardPointerMove('student', e)}
            onPointerEnter={(e) => handleCardPointerMove('student', e)}
            style={{
              transform: getStudentTransform(),
              transformStyle: 'preserve-3d',
              filter:
                reducedMotion || isRevealed ? 'blur(0px)' : `blur(${motionConfig.blur}px)`,
              transition: reducedMotion
                ? 'none'
                : hoveredCard === 'student'
                ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 350ms ease, filter 250ms ease, border-color 250ms ease, box-shadow 300ms ease'
                : `transform ${motionConfig.duration}ms cubic-bezier(0.16, 1, 0.3, 1) ${motionConfig.stagger}ms, opacity ${motionConfig.duration}ms ease-out ${motionConfig.stagger}ms, filter ${motionConfig.duration}ms ease-out ${motionConfig.stagger}ms, border-color 300ms ease, box-shadow 400ms ease`,
              boxShadow: isDark
                ? hoveredCard === 'student'
                  ? '0 38px 80px -20px rgba(0, 0, 0, 0.92), 0 0 0 1px rgba(255, 255, 255, 0.18)'
                  : '0 30px 64px -20px rgba(0, 0, 0, 0.84)'
                : hoveredCard === 'student'
                ? '0 32px 64px -18px rgba(0, 0, 0, 0.16)'
                : '0 24px 48px -18px rgba(0, 0, 0, 0.10)',
              zIndex: hoveredCard === 'educator' ? 15 : 20,
            }}
            className={`absolute bottom-0 right-0 w-[78%] max-w-[465px] rounded-[16px] border bg-[var(--color-canvas-elevated)] p-6 lg:w-[75%] ${
              hoveredCard === 'student'
                ? 'border-[var(--color-hairline-strong)] opacity-100'
                : hoveredCard === 'educator'
                ? 'border-[var(--color-hairline)] opacity-90'
                : isRevealed
                ? 'border-[var(--color-hairline-strong)] opacity-100'
                : 'border-[var(--color-hairline)] opacity-0'
            }`}
          >
            {/* Restrained white specular sheen */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-[16px] transition-opacity duration-300"
              style={{
                opacity: hoveredCard === 'student' ? 1 : 0.45,
                background:
                  hoveredCard === 'student'
                    ? `radial-gradient(300px circle at ${tilt.px}% ${tilt.py}%, ${
                        isDark ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.65)'
                      }, transparent 70%)`
                    : isDark
                    ? 'linear-gradient(135deg, rgba(255,255,255,0.06) 0%, transparent 45%)'
                    : 'linear-gradient(135deg, rgba(255,255,255,0.7) 0%, transparent 45%)',
              }}
            />

            <div className="relative">
              <StudentInterfacePreview innerParallax={studentParallax} />
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Vertical Composition (flat, readable, zero pointer tracking or 3D distortion) */}
      <div className="grid gap-5 md:hidden">
        <div
          style={{
            transform: isRevealed
              ? 'translate3d(0, 0, 0)'
              : `translate3d(0, -${Math.round(motionConfig.distance * 0.55)}px, 0)`,
            filter:
              reducedMotion || isRevealed ? 'blur(0px)' : `blur(${motionConfig.blur}px)`,
            transition: reducedMotion
              ? 'none'
              : `transform ${motionConfig.duration}ms cubic-bezier(0.16, 1, 0.3, 1), opacity ${motionConfig.duration}ms ease-out, filter ${motionConfig.duration}ms ease-out`,
          }}
          className={`rounded-[16px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-5 ${
            isRevealed ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <StudentInterfacePreview innerParallax={{ x: 0, y: 0 }} />
        </div>

        <div
          style={{
            transform: isRevealed
              ? 'translate3d(0, 0, 0)'
              : `translate3d(0, ${Math.round(motionConfig.distance * 0.55)}px, 0)`,
            filter:
              reducedMotion || isRevealed ? 'blur(0px)' : `blur(${motionConfig.blur}px)`,
            transition: reducedMotion
              ? 'none'
              : `transform ${motionConfig.duration}ms cubic-bezier(0.16, 1, 0.3, 1) ${motionConfig.stagger}ms, opacity ${motionConfig.duration}ms ease-out ${motionConfig.stagger}ms, filter ${motionConfig.duration}ms ease-out ${motionConfig.stagger}ms`,
          }}
          className={`rounded-[16px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-5 ${
            isRevealed ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <EducatorInterfacePreview innerParallax={{ x: 0, y: 0 }} />
        </div>
      </div>
    </div>
  );
}
