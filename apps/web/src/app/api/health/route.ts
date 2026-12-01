import { NextResponse } from 'next/server';
import type { ServiceHealthResponse } from '@arete/shared';
import { getWebPublicEnv, getWebServerAiApiUrl } from '@/lib/env';

export async function GET() {
  const env = getWebPublicEnv();
  const upstreamBaseUrl = getWebServerAiApiUrl();

  let aiProcessorStatus: 'reachable' | 'unreachable' = 'unreachable';
  let aiProcessorHealth: ServiceHealthResponse | null = null;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${upstreamBaseUrl}/api/v1/health`, {
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timeout);
    if (res.ok) {
      const json = await res.json();
      if (json?.ok && json?.data) {
        aiProcessorStatus = 'reachable';
        aiProcessorHealth = json.data as ServiceHealthResponse;
      }
    }
  } catch {
    aiProcessorStatus = 'unreachable';
  }

  return NextResponse.json({
    ok: true,
    data: {
      service: 'arete-web-dashboard',
      phase: 'phase-6',
      appEnv: env.appEnv,
      supabaseConfigured: env.supabaseConfigured,
      aiApiUrl: env.aiApiUrl,
      aiProcessorStatus,
      aiProcessorHealth,
      timestamp: new Date().toISOString(),
    },
    error: null,
  });
}
