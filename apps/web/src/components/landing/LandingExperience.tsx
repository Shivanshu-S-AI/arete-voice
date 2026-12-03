'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDown,
  ArrowRight,
  BarChart3,
  BookOpen,
  GraduationCap,
  Smartphone,
} from 'lucide-react';
import type { AuthContext } from '@arete/shared';
import { AreteOrb } from '@/components/landing/AreteOrb';
import { KnowledgeGraphViz } from '@/components/landing/KnowledgeGraphViz';
import { LandingNavbar } from '@/components/landing/LandingNavbar';
import { PerspectivesSection } from '@/components/landing/PerspectivesSection';
import { VoiceConversationDemo } from '@/components/landing/VoiceConversationDemo';
import { usePrefersReducedMotion } from '@/components/landing/useReducedMotion';

interface LandingExperienceProps {
  actor: AuthContext | null;
  studentAppUrl: string;
}

function RevealSection({
  id,
  children,
  className = '',
}: {
  id: string;
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (reducedMotion) return;
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.08 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [reducedMotion]);

  const isShown = visible || reducedMotion;

  return (
    <section
      id={id}
      ref={ref}
      className={`scroll-mt-20 transition-all duration-700 ease-out ${
        isShown ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'
      } ${className}`}
    >
      {children}
    </section>
  );
}

function useResponsiveOrbSize(): number {
  const [orbSize, setOrbSize] = useState(372);

  useEffect(() => {
    const update = () => {
      const w = window.innerWidth;
      if (w < 640) {
        setOrbSize(236);
      } else if (w < 1024) {
        setOrbSize(300);
      } else {
        setOrbSize(380);
      }
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  return orbSize;
}

export function LandingExperience({ actor, studentAppUrl }: LandingExperienceProps) {
  const isStaff = actor?.role === 'faculty' || actor?.role === 'institution_admin';
  const isStudent = Boolean(actor && !isStaff);
  const orbSize = useResponsiveOrbSize();

  function renderAuthCtas(size: 'hero' | 'closing' = 'hero') {
    const justify = size === 'closing' ? 'justify-center' : 'justify-start';
    if (isStaff) {
      return (
        <div className={`flex flex-wrap items-center gap-3 ${justify}`}>
          <Link
            href="/dashboard"
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[100px] bg-[var(--color-primary)] px-6 text-sm font-medium text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)] sm:w-auto"
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            <span>Open Courses Workspace</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            href="/dashboard/analytics"
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[100px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-6 text-sm font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-hairline-soft)] sm:w-auto"
          >
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
            <span>Class Analytics</span>
          </Link>
        </div>
      );
    }

    if (isStudent) {
      return (
        <div className={`flex flex-wrap items-center gap-3 ${justify}`}>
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
      <div className={`flex flex-wrap items-center gap-3 ${justify}`}>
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
    <div id="top" className="min-h-screen bg-[var(--color-canvas)] text-[var(--color-ink)]">
      <LandingNavbar initialActor={actor} studentAppUrl={studentAppUrl} />

      <main>
        {/* ==================== SECTION 1: HERO ==================== */}
        <section
          id="hero"
          className="relative overflow-hidden border-b border-[var(--color-hairline)]"
        >
          {/* Subtle atmospheric backdrop behind the hero */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-80"
            style={{
              background:
                'radial-gradient(ellipse 62% 52% at 72% 42%, rgba(255, 255, 255, 0.06) 0%, rgba(196, 181, 253, 0.10) 42%, rgba(139, 92, 246, 0.05) 62%, transparent 78%)',
            }}
          />

          <div className="relative mx-auto max-w-[1200px] px-5 pb-10 pt-8 sm:px-6 sm:pb-16 sm:pt-20 lg:pb-20 lg:pt-24">
            <div className="grid items-center gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:gap-12">
              {/* Left Editorial Headline + CTAs */}
              <div className="order-2 max-w-[640px] lg:order-1">
                <h1 className="text-[34px] font-semibold leading-[1.08] tracking-[-0.035em] text-[var(--color-ink)] sm:text-[48px] sm:leading-[1.04] sm:tracking-[-0.045em] lg:text-[54px]">
                  Learning begins with a voice.{' '}
                  <span className="bg-gradient-to-r from-[#4c1d95] via-[#7c3aed] to-[#a78bfa] bg-clip-text text-transparent dark:from-[#ffffff] dark:via-[#ede9fe] dark:to-[#a78bfa]">
                    Understanding changes everything.
                  </span>
                </h1>

                <p className="mt-5 max-w-[460px] text-base leading-7 text-[var(--color-body)] sm:text-[17px]">
                  Explain concepts by voice. Find what you understand.
                </p>

                <div className="mt-8">{renderAuthCtas('hero')}</div>
              </div>

              {/* Right Visual: The Arete Orb */}
              <div className="order-1 flex items-center justify-center lg:order-2 lg:justify-end">
                <AreteOrb size={orbSize} phase="idle" interactive />
              </div>
            </div>

            {/* Subtle scroll indicator */}
            <div className="mt-8 flex justify-center sm:mt-12 lg:mt-16">
              <a
                href="#how-it-works"
                aria-label="Scroll to next section"
                className="inline-flex items-center justify-center p-2 text-[var(--color-mute)] transition-colors hover:text-[var(--color-ink)]"
              >
                <ArrowDown className="arete-scroll-cue h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          </div>
        </section>

        {/* ==================== SECTION 2: THE EXPERIENCE ==================== */}
        <RevealSection
          id="how-it-works"
          className="mx-auto max-w-[1200px] px-5 py-20 sm:px-6 sm:py-28"
        >
          <div className="mx-auto max-w-[640px] text-center">
            <h2 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.03em] text-[var(--color-ink)] sm:text-[38px]">
              A conversation that checks understanding.
            </h2>
            <p className="mt-3 text-base leading-7 text-[var(--color-body)]">
              Arete listens to your answer and asks follow-up questions.
            </p>
          </div>

          <div className="mx-auto mt-10 max-w-[880px]">
            <VoiceConversationDemo />
          </div>
        </RevealSection>

        {/* Visual continuity connector: Conversation -> Knowledge Graph */}
        <div aria-hidden="true" className="mx-auto flex max-w-[1200px] justify-center px-6">
          <div className="flex flex-col items-center">
            <div className="h-12 w-px bg-gradient-to-b from-[var(--color-hairline-strong)] via-[#c4b5fd]/60 to-[#8b5cf6]/60" />
            <div className="h-2 w-2 rounded-full bg-[#c4b5fd] shadow-[0_0_12px_rgba(196,181,253,0.65)] dark:bg-[#e9d5ff]" />
            <div className="h-10 w-px bg-gradient-to-b from-[#8b5cf6]/60 to-transparent" />
          </div>
        </div>

        {/* ==================== SECTION 3: UNDERSTANDING ==================== */}
        <RevealSection
          id="understanding"
          className="mx-auto max-w-[1200px] px-5 pb-20 pt-4 sm:px-6 sm:pb-28"
        >
          <div className="mx-auto max-w-[640px] text-center">
            <h2 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.03em] text-[var(--color-ink)] sm:text-[38px]">
              Knowing the answer differs from understanding.
            </h2>
            <p className="mt-3 text-base leading-7 text-[var(--color-body)]">
              Each response maps concepts, partial knowledge, and gaps.
            </p>
          </div>

          <div className="mx-auto mt-10 max-w-[880px]">
            <KnowledgeGraphViz />
          </div>
        </RevealSection>

        {/* ==================== SECTION 4: TWO PERSPECTIVES ==================== */}
        <RevealSection
          id="perspectives"
          className="border-t border-[var(--color-hairline)] bg-[var(--color-canvas)]"
        >
          <div className="mx-auto max-w-[1200px] px-5 py-20 sm:px-6 sm:py-28">
            <div className="max-w-[620px]">
              <h2 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.03em] text-[var(--color-ink)] sm:text-[38px]">
                Built for students and educators.
              </h2>
            </div>

            <div className="mt-10">
              <PerspectivesSection
                isStaff={isStaff}
                isStudent={isStudent}
                studentAppUrl={studentAppUrl}
              />
            </div>
          </div>
        </RevealSection>

        {/* ==================== SECTION 5: FINAL CTA & FOOTER ==================== */}
        <RevealSection
          id="get-started"
          className="relative overflow-hidden border-t border-[var(--color-hairline)]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 55% 60% at 50% 0%, rgba(233, 213, 255, 0.11) 0%, rgba(139, 92, 246, 0.06) 45%, transparent 78%)',
            }}
          />

          <div className="relative mx-auto max-w-[1200px] px-5 py-24 text-center sm:px-6 sm:py-32">
            <h2 className="mx-auto max-w-[680px] text-[32px] font-semibold leading-[1.08] tracking-[-0.035em] text-[var(--color-ink)] sm:text-[46px]">
              Go beyond learning. Discover understanding.
            </h2>

            <div className="mt-8">{renderAuthCtas('closing')}</div>
          </div>
        </RevealSection>
      </main>

      {/* Minimal Footer — Existing project routes only */}
      <footer className="border-t border-[var(--color-hairline)] bg-[var(--color-canvas)]">
        <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-6 px-5 py-10 sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] bg-[var(--color-primary)] text-[var(--color-on-primary)]">
              <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="text-sm font-semibold tracking-[-0.2px] text-[var(--color-ink)]">
              Arete
            </span>
          </div>

          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-5 text-xs">
            <a
              href="#hero"
              className="text-[var(--color-body)] transition-colors hover:text-[var(--color-ink)]"
            >
              Home
            </a>
            <a
              href="#how-it-works"
              className="text-[var(--color-body)] transition-colors hover:text-[var(--color-ink)]"
            >
              How It Works
            </a>
            <a
              href="#perspectives"
              className="text-[var(--color-body)] transition-colors hover:text-[var(--color-ink)]"
            >
              For Educators
            </a>
            <Link
              href="/login"
              className="text-[var(--color-body)] transition-colors hover:text-[var(--color-ink)]"
            >
              Student Sign In
            </Link>
            <Link
              href="/login?portal=institution"
              className="text-[var(--color-body)] transition-colors hover:text-[var(--color-ink)]"
            >
              Institution Login
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
