import { Platform } from 'react-native';

export interface MobilePublicEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  aiApiUrl: string;
  webAppUrl: string;
  appEnv: string;
  supabaseConfigured: boolean;
}

function isPlaceholderUrl(url: string): boolean {
  return !url || url.includes('your-project-ref.supabase.co');
}

function resolveLoopbackForPlatform(rawUrl: string, fallback: string): string {
  const base = (rawUrl || fallback).replace(/\/$/, '');
  // On Android emulator, 127.0.0.1 / localhost resolves to emulator loopback instead of host machine.
  if (Platform.OS === 'android') {
    return base.replace('127.0.0.1', '10.0.2.2').replace('localhost', '10.0.2.2');
  }
  return base;
}

export function getMobilePublicEnv(): MobilePublicEnv {
  const rawSupabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
  const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
  const rawAiApiUrl = process.env.EXPO_PUBLIC_AI_API_URL ?? 'http://127.0.0.1:8000';
  const runtimeOrigin =
    Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : '';
  const rawWebAppUrl =
    process.env.EXPO_PUBLIC_WEB_APP_URL || runtimeOrigin || 'http://localhost:3000';
  const appEnv = process.env.EXPO_PUBLIC_APP_ENV ?? 'development';

  const supabaseUrl = rawSupabaseUrl
    ? resolveLoopbackForPlatform(rawSupabaseUrl, rawSupabaseUrl)
    : '';

  return {
    supabaseUrl,
    supabaseAnonKey,
    aiApiUrl: resolveLoopbackForPlatform(rawAiApiUrl, 'http://127.0.0.1:8000'),
    webAppUrl: resolveLoopbackForPlatform(rawWebAppUrl, 'http://localhost:3000'),
    appEnv,
    supabaseConfigured:
      !isPlaceholderUrl(supabaseUrl) &&
      Boolean(supabaseAnonKey) &&
      !supabaseAnonKey.includes('your-supabase-anon-key'),
  };
}
