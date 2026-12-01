import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getWebServerAiApiUrl } from '@/lib/env';
import { getSupabaseServerClient } from '@/lib/supabase/server';

const DEV_COOKIE_NAME = 'arete_dev_token';

async function resolveBearerToken(): Promise<string | null> {
  const supabase = await getSupabaseServerClient();
  if (supabase) {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      return session.access_token;
    }
  }

  const cookieStore = await cookies();
  return cookieStore.get(DEV_COOKIE_NAME)?.value ?? null;
}

async function handleProxy(
  request: Request,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const token = await resolveBearerToken();
  if (!token) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'UNAUTHORIZED', message: 'Sign in required.' } },
      { status: 401 }
    );
  }

  const upstreamBaseUrl = getWebServerAiApiUrl();
  const url = new URL(request.url);
  const targetUrl = `${upstreamBaseUrl}/api/v1/${path.join('/')}${url.search}`;

  const headers = new Headers();
  headers.set('Authorization', `Bearer ${token}`);
  const contentType = request.headers.get('content-type');
  if (contentType) {
    headers.set('Content-Type', contentType);
  }

  const method = request.method.toUpperCase();
  const body = method === 'GET' || method === 'HEAD' ? undefined : await request.arrayBuffer();

  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers,
      body,
      cache: 'no-store',
    });

    const responseHeaders = new Headers();
    const upstreamType = upstream.headers.get('content-type') ?? 'application/json';
    responseHeaders.set('Content-Type', upstreamType);
    const disposition = upstream.headers.get('content-disposition');
    if (disposition) {
      responseHeaders.set('Content-Disposition', disposition);
    }

    const buf = await upstream.arrayBuffer();
    return new NextResponse(buf, { status: upstream.status, headers: responseHeaders });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'AI_SERVICE_UNREACHABLE',
          message: err instanceof Error ? err.message : 'Unable to reach AI processor service.',
        },
      },
      { status: 502 }
    );
  }
}

export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  return handleProxy(request, context);
}

export async function POST(request: Request, context: { params: Promise<{ path: string[] }> }) {
  return handleProxy(request, context);
}

export async function PUT(request: Request, context: { params: Promise<{ path: string[] }> }) {
  return handleProxy(request, context);
}

export async function PATCH(request: Request, context: { params: Promise<{ path: string[] }> }) {
  return handleProxy(request, context);
}

export async function DELETE(request: Request, context: { params: Promise<{ path: string[] }> }) {
  return handleProxy(request, context);
}
