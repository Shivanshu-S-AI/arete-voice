'use client';

import React, { useEffect, useState } from 'react';
import type { ServiceHealthResponse } from '@arete/shared';
import { Cpu, Database, Globe, RefreshCw } from 'lucide-react';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

interface WebHealthPayload {
  service: string;
  phase: string;
  appEnv: string;
  supabaseConfigured: boolean;
  aiApiUrl: string;
  aiProcessorStatus: 'reachable' | 'unreachable';
  aiProcessorHealth: ServiceHealthResponse | null;
  timestamp: string;
}

async function fetchWebHealth(): Promise<WebHealthPayload> {
  const res = await fetch('/api/health', { cache: 'no-store' });
  const json = await res.json();
  if (!res.ok || !json?.ok) {
    throw new Error(json?.error?.message ?? 'Failed to fetch /api/health');
  }
  return json.data as WebHealthPayload;
}

export function SystemHealthPanel() {
  const [health, setHealth] = useState<WebHealthPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchWebHealth()
      .then((data) => {
        if (!cancelled) {
          setHealth(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to probe service health');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleRefresh() {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchWebHealth();
      setHealth(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to probe service health');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-xs font-medium uppercase leading-4 text-[var(--color-mute)]">
            SYSTEM STATUS
          </p>
          <h2 className="mt-1 text-[20px] font-semibold leading-7 tracking-[-0.4px] text-[var(--color-ink)]">
            Services
          </h2>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleRefresh()}
          disabled={loading}
        >
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          {loading ? 'Checking...' : 'Check Again'}
        </Button>
      </div>

      {error ? (
        <div className="mt-4 rounded-[6px] border border-[var(--color-error)]/30 bg-[var(--color-error-soft)] px-4 py-3 text-sm text-[var(--color-error-deep)]">
          {error}
        </div>
      ) : null}

      {health ? (
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <div className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium uppercase text-[var(--color-mute)]">
                <Globe className="h-3.5 w-3.5 text-[var(--color-ink)]" aria-hidden="true" />
                Web App
              </span>
              <StatusBadge label="Ready" tone="ok" />
            </div>
            <p className="mt-2 text-xs text-[var(--color-body)]">Dashboard and review tools active.</p>
          </div>

          <div className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium uppercase text-[var(--color-mute)]">
                <Database className="h-3.5 w-3.5 text-[var(--color-ink)]" aria-hidden="true" />
                Accounts &amp; Files
              </span>
              <StatusBadge
                label={health.supabaseConfigured ? 'Ready' : 'Setup Needed'}
                tone={health.supabaseConfigured ? 'ok' : 'warn'}
              />
            </div>
            <p className="mt-2 text-xs text-[var(--color-body)]">
              {health.supabaseConfigured ? 'Sign-in and storage connected.' : 'Account setup required.'}
            </p>
          </div>

          <div className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium uppercase text-[var(--color-mute)]">
                <Cpu className="h-3.5 w-3.5 text-[var(--color-ink)]" aria-hidden="true" />
                Study Engine
              </span>
              <StatusBadge
                label={health.aiProcessorStatus === 'reachable' ? 'Ready' : 'Offline'}
                tone={health.aiProcessorStatus === 'reachable' ? 'ok' : 'warn'}
              />
            </div>
            <p className="mt-2 text-xs text-[var(--color-body)]">
              {health.aiProcessorHealth
                ? 'Document scan and voice checks ready.'
                : 'Study engine offline.'}
            </p>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
