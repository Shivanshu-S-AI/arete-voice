export interface WebPublicEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  aiApiUrl: string;
  studentAppUrl: string;
  appEnv: string;
  supabaseConfigured: boolean;
}

function isPlaceholderUrl(url: string): boolean {
  return !url || url.includes('your-project-ref.supabase.co');
}

export function getWebPublicEnv(): WebPublicEnv {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
  const aiApiUrl = process.env.NEXT_PUBLIC_AI_API_URL ?? 'http://127.0.0.1:8000';
  const studentAppUrl = process.env.NEXT_PUBLIC_STUDENT_APP_URL ?? '/student';
  const appEnv = process.env.NEXT_PUBLIC_APP_ENV ?? 'development';

  return {
    supabaseUrl,
    supabaseAnonKey,
    aiApiUrl,
    studentAppUrl,
    appEnv,
    supabaseConfigured:
      !isPlaceholderUrl(supabaseUrl) &&
      Boolean(supabaseAnonKey) &&
      !supabaseAnonKey.includes('your-supabase-anon-key'),
  };
}

/** Resolve the AI processor base URL for server-side Next.js calls (supports Docker internal DNS). */
export function getWebServerAiApiUrl(): string {
  const internalUrl = process.env.AI_API_INTERNAL_URL?.trim();
  const baseUrl = internalUrl || getWebPublicEnv().aiApiUrl;
  return baseUrl.replace(/\/$/, '');
}
