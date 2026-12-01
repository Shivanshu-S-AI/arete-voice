import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getWebPublicEnv, getWebServerAiApiUrl } from '@/lib/env';

const DEV_COOKIE_NAME = 'arete_dev_token';

export async function GET() {
  const cookieStore = await cookies();
  const token = cookieStore.get(DEV_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ ok: true, data: null, error: null });
  }

  const aiBaseUrl = getWebServerAiApiUrl();
  try {
    const res = await fetch(`${aiBaseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    const json = await res.json();
    if (!res.ok || !json?.ok) {
      return NextResponse.json({ ok: true, data: null, error: null });
    }
    return NextResponse.json({ ok: true, data: json.data, error: null });
  } catch {
    return NextResponse.json({ ok: true, data: null, error: null });
  }
}

export async function POST(request: Request) {
  const env = getWebPublicEnv();
  if (env.supabaseConfigured) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: { code: 'FORBIDDEN', message: 'Dev session is disabled when Supabase is configured.' },
      },
      { status: 403 }
    );
  }

  const aiBaseUrl = getWebServerAiApiUrl();
  const body = (await request.json()) as { persona?: string };
  const upstream = await fetch(`${aiBaseUrl}/api/v1/dev-auth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ persona: body.persona ?? 'faculty-a', seedDemo: true }),
    cache: 'no-store',
  });
  const json = await upstream.json();
  if (!upstream.ok || !json?.ok || !json?.data?.accessToken) {
    return NextResponse.json(json, { status: upstream.status });
  }

  const response = NextResponse.json({
    ok: true,
    data: {
      accessToken: json.data.accessToken,
      userId: json.data.userId,
      email: json.data.email,
      fullName: json.data.fullName,
      role: json.data.role,
    },
    error: null,
  });
  response.cookies.set(DEV_COOKIE_NAME, json.data.accessToken as string, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 12,
  });
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true, data: { signedOut: true }, error: null });
  response.cookies.delete(DEV_COOKIE_NAME);
  return response;
}
