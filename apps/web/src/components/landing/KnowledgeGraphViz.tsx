'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, HelpCircle } from 'lucide-react';
import { usePrefersReducedMotion } from '@/components/landing/useReducedMotion';

type ConceptState = 'established' | 'partial' | 'gap';

interface ConceptNode {
  id: string;
  label: string;
  state: ConceptState;
  observation: string;
  // Coordinates inside SVG 760x320 viewBox for desktop/tablet
  x: number;
  y: number;
}

const CONCEPT_NODES: ConceptNode[] = [
  {
    id: 'velocity',
    label: 'Speed vs. Velocity',
    state: 'established',
    observation: 'Separates speed from direction.',
    x: 130,
    y: 88,
  },
  {
    id: 'net-force',
    label: 'Net Force & Inertia',
    state: 'established',
    observation: 'Links unbalanced force to motion change.',
    x: 150,
    y: 234,
  },
  {
    id: 'rate-change',
    label: 'Rate of Change',
    state: 'partial',
    observation: 'Connects velocity change to time, not slowdown.',
    x: 380,
    y: 160,
  },
  {
    id: 'accel-speed',
    label: 'Acceleration vs. Speed',
    state: 'gap',
    observation: 'Links acceleration only to higher speed.',
    x: 615,
    y: 92,
  },
  {
    id: 'decel-sign',
    label: 'Slowing Down (Deceleration)',
    state: 'gap',
    observation: 'Needs check on negative acceleration.',
    x: 605,
    y: 236,
  },
];

const EDGES: Array<[string, string]> = [
  ['velocity', 'rate-change'],
  ['net-force', 'rate-change'],
  ['rate-change', 'accel-speed'],
  ['rate-change', 'decel-sign'],
  ['accel-speed', 'decel-sign'],
];

const STATE_STYLES: Record<
  ConceptState,
  {
    badge: string;
    dot: string;
    ring: string;
    bg: string;
    text: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  established: {
    badge: 'Established',
    dot: 'bg-[#3b9eff]',
    ring: 'border-[#3b9eff]/45',
    bg: 'bg-[#3b9eff]/10',
    text: 'text-[#3b9eff]',
    icon: CheckCircle2,
  },
  partial: {
    badge: 'Partial',
    dot: 'bg-[#f5a623]',
    ring: 'border-[#f5a623]/45',
    bg: 'bg-[#f5a623]/10',
    text: 'text-[#f5a623]',
    icon: HelpCircle,
  },
  gap: {
    badge: 'Gap Detected',
    dot: 'bg-[#ef4444]',
    ring: 'border-[#ef4444]/45',
    bg: 'bg-[#ef4444]/10',
    text: 'text-[#ef4444]',
    icon: AlertCircle,
  },
};

export function KnowledgeGraphViz() {
  const rootRef = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [revealed, setRevealed] = useState(false);
  const [illuminatedStep, setIlluminatedStep] = useState(0);
  const [selectedId, setSelectedId] = useState<string>('accel-speed');

  const isRevealed = revealed || reducedMotion;
  const activeStep = reducedMotion ? CONCEPT_NODES.length : illuminatedStep;

  useEffect(() => {
    if (reducedMotion) return;
    const el = rootRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setRevealed(true);
        }
      },
      { threshold: 0.25 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [reducedMotion]);

  useEffect(() => {
    if (!isRevealed || reducedMotion || illuminatedStep >= CONCEPT_NODES.length) return;
    const t = window.setTimeout(() => {
      setIlluminatedStep((s) => s + 1);
    }, 220);
    return () => window.clearTimeout(t);
  }, [isRevealed, reducedMotion, illuminatedStep]);

  const selectedNode = CONCEPT_NODES.find((n) => n.id === selectedId) ?? CONCEPT_NODES[3];
  const selectedStyle = STATE_STYLES[selectedNode.state];
  const SelectedIcon = selectedStyle.icon;

  return (
    <div ref={rootRef} className="space-y-5">
      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--color-body)]">
        {(['established', 'partial', 'gap'] as const).map((st) => (
          <span key={st} className="inline-flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${STATE_STYLES[st].dot}`} />
            <span>{STATE_STYLES[st].badge}</span>
          </span>
        ))}
      </div>

      {/* Desktop / Tablet SVG + Positioned Interactive Concept Graph */}
      <div className="relative hidden overflow-hidden rounded-[16px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-6 md:block">
        <div className="relative mx-auto h-[320px] w-full max-w-[760px]">
          <svg
            viewBox="0 0 760 320"
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            {EDGES.map(([fromId, toId], i) => {
              const from = CONCEPT_NODES.find((n) => n.id === fromId)!;
              const to = CONCEPT_NODES.find((n) => n.id === toId)!;
              const isHighlighted = selectedId === fromId || selectedId === toId;
              return (
                <line
                  key={`${fromId}-${toId}`}
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                  stroke={isHighlighted ? 'var(--color-link)' : 'var(--color-hairline-strong)'}
                  strokeOpacity={isHighlighted ? 0.65 : 0.7}
                  strokeWidth={isHighlighted ? 1.75 : 1.25}
                  strokeDasharray="320"
                  strokeDashoffset={isRevealed ? 0 : 320}
                  style={{
                    transition: `stroke-dashoffset 700ms cubic-bezier(0.22, 1, 0.36, 1) ${i * 110}ms, stroke 200ms ease`,
                  }}
                />
              );
            })}
          </svg>

          {CONCEPT_NODES.map((node, idx) => {
            const st = STATE_STYLES[node.state];
            const Icon = st.icon;
            const isLit = idx < activeStep;
            const isSelected = selectedId === node.id;

            return (
              <button
                key={node.id}
                type="button"
                onClick={() => setSelectedId(node.id)}
                onMouseEnter={() => setSelectedId(node.id)}
                style={{
                  left: `${(node.x / 760) * 100}%`,
                  top: `${(node.y / 320) * 100}%`,
                  transform: 'translate(-50%, -50%)',
                }}
                className={`absolute flex items-center gap-2 rounded-[10px] border px-3.5 py-2.5 text-left transition-all duration-300 ${
                  isSelected
                    ? `${st.ring} bg-[var(--color-canvas)] shadow-sm`
                    : 'border-[var(--color-hairline)] bg-[var(--color-canvas)]/95 hover:border-[var(--color-hairline-strong)]'
                } ${isLit ? 'opacity-100 scale-100' : 'opacity-25 scale-95'}`}
              >
                <span
                  className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] ${st.bg} ${st.text}`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span className="whitespace-nowrap text-[13px] font-medium text-[var(--color-ink)]">
                  {node.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Mobile Simplified Concept Hierarchy */}
      <div className="space-y-0 rounded-[14px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-4 md:hidden">
        {CONCEPT_NODES.map((node, idx) => {
          const st = STATE_STYLES[node.state];
          const Icon = st.icon;
          const isSelected = selectedId === node.id;
          const isLast = idx === CONCEPT_NODES.length - 1;
          return (
            <div key={node.id} className="relative pl-6">
              {!isLast ? (
                <span
                  aria-hidden="true"
                  className="absolute left-[11px] top-6 h-[calc(100%-8px)] w-px bg-[var(--color-hairline)]"
                />
              ) : null}
              <span
                aria-hidden="true"
                className={`absolute left-[7px] top-4 h-2.5 w-2.5 rounded-full ${st.dot}`}
              />
              <button
                type="button"
                onClick={() => setSelectedId(node.id)}
                className={`w-full rounded-[8px] px-3 py-2.5 text-left transition-colors ${
                  isSelected ? 'bg-[var(--color-canvas)]' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-[var(--color-ink)]">{node.label}</span>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium ${st.text}`}
                  >
                    <Icon className="h-3 w-3" aria-hidden="true" />
                    {st.badge}
                  </span>
                </div>
              </button>
            </div>
          );
        })}
      </div>

      {/* Concise Qualitative Observation Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-5 py-3.5">
        <div className="flex items-center gap-3">
          <span
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] ${selectedStyle.bg} ${selectedStyle.text}`}
          >
            <SelectedIcon className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-medium text-[var(--color-ink)]">{selectedNode.label}</p>
            <p className="text-xs text-[var(--color-body)]">{selectedNode.observation}</p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${selectedStyle.ring} ${selectedStyle.bg} ${selectedStyle.text}`}
        >
          {selectedStyle.badge}
        </span>
      </div>
    </div>
  );
}
