import type {
  ApiResponse,
  CompleteVoiceSessionResponse,
  DocumentDetailResponse,
  DocumentRecord,
  DocumentSignedAccessResponse,
  DocumentUploadResponse,
  JoinInstitutionResponse,
  LanguagePreference,
  LearnerRecommendation,
  LearnerRecommendationStatus,
  LearningMode,
  Profile,
  RedeemEnrollmentCodeResponse,
  ResolveVoiceIntentResponse,
  ServiceHealthResponse,
  SessionTurn,
  StartVoiceSessionRequest,
  StudentCourseDetailResponse,
  StudentDashboardResponse,
  StudentObjectiveInsightResponse,
  StudentProfileResponse,
  StudentProgressResponse,
  StudentTopicDetailResponse,
  SubmitVoiceTurnRequest,
  SubmitVoiceTurnResponse,
  TranscribeAudioResponse,
  UpdateStudentProfileRequest,
  VoiceSession,
  VoiceSessionDetailResponse,
} from '@arete/shared';
import { Platform } from 'react-native';
import { getMobilePublicEnv } from '@/src/lib/env';
import { DEV_TOKEN_STORAGE_KEY, getSupabaseMobileClient, mobileAuthStorage } from '@/src/lib/supabase';

export class MobileApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function getBearerToken(): Promise<string> {
  const supabase = getSupabaseMobileClient();
  if (!supabase) {
    const devToken = await mobileAuthStorage.getItem(DEV_TOKEN_STORAGE_KEY);
    if (!devToken) {
      throw new MobileApiError('Please sign in to continue.', 401, 'UNAUTHORIZED');
    }
    return devToken;
  }
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || !session?.access_token) {
    throw new MobileApiError('Session expired. Please sign in again.', 401, 'UNAUTHORIZED');
  }
  return session.access_token;
}

async function authedRequest<T>(
  path: string,
  init?: RequestInit,
  timeoutMs = 15000
): Promise<T> {
  const { aiApiUrl } = getMobilePublicEnv();
  const token = await getBearerToken();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${aiApiUrl}/api/v1/${path.replace(/^\//, '')}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(init?.headers ?? {}),
      },
    });
    const json = (await res.json()) as ApiResponse<T>;
    if (!res.ok || !json.ok || json.data === null || json.data === undefined) {
      throw new MobileApiError(
        json.error?.message ?? `Request failed (HTTP ${res.status})`,
        res.status,
        json.error?.code ?? 'API_ERROR'
      );
    }
    return json.data;
  } catch (err) {
    if (err instanceof MobileApiError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new MobileApiError('Request timed out. Check backend connection.', 504, 'TIMEOUT');
    }
    throw new MobileApiError(
      err instanceof Error ? err.message : 'Network error connecting to Arete server.',
      0,
      'NETWORK_ERROR'
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchAiServiceHealth(): Promise<ServiceHealthResponse> {
  const { aiApiUrl } = getMobilePublicEnv();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);

  try {
    const res = await fetch(`${aiApiUrl}/api/v1/health`, {
      signal: controller.signal,
    });
    const json = (await res.json()) as ApiResponse<ServiceHealthResponse>;
    if (!res.ok || !json.ok || !json.data) {
      throw new Error(json.error?.message ?? `HTTP ${res.status}`);
    }
    return json.data;
  } finally {
    clearTimeout(timeout);
  }
}

export function fetchStudentDashboard(): Promise<StudentDashboardResponse> {
  return authedRequest<StudentDashboardResponse>('student/dashboard');
}

export function redeemEnrollmentCode(code: string): Promise<RedeemEnrollmentCodeResponse> {
  return authedRequest<RedeemEnrollmentCodeResponse>('student/enrollments/redeem', {
    method: 'POST',
    body: JSON.stringify({ code: code.trim() }),
  });
}

export function joinInstitutionByCode(code: string): Promise<JoinInstitutionResponse> {
  return authedRequest<JoinInstitutionResponse>('student/institutions/join', {
    method: 'POST',
    body: JSON.stringify({ code: code.trim() }),
  });
}

export function fetchStudentCourseDetail(courseId: string): Promise<StudentCourseDetailResponse> {
  return authedRequest<StudentCourseDetailResponse>(`student/courses/${courseId}`);
}

export function fetchStudentTopicDetail(topicId: string): Promise<StudentTopicDetailResponse> {
  return authedRequest<StudentTopicDetailResponse>(`student/topics/${topicId}`);
}

export function recordStudentTopicActivity(params: {
  courseId: string;
  topicId: string;
  documentId?: string | null;
}): Promise<unknown> {
  return authedRequest('student/activity', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function fetchStudentSupplementaryDocuments(
  courseId?: string
): Promise<DocumentRecord[]> {
  const qs = courseId ? `?course_id=${encodeURIComponent(courseId)}` : '';
  return authedRequest<DocumentRecord[]>(`student/documents${qs}`);
}

export function fetchDocumentDetail(documentId: string): Promise<DocumentDetailResponse> {
  return authedRequest<DocumentDetailResponse>(`documents/${documentId}`);
}

export function fetchDocumentAccess(documentId: string): Promise<DocumentSignedAccessResponse> {
  return authedRequest<DocumentSignedAccessResponse>(`documents/${documentId}/access`);
}

export function retryDocumentIngestion(
  documentId: string
): Promise<{ jobId: string; documentId: string; status: string }> {
  return authedRequest(`documents/${documentId}/retry`, { method: 'POST' });
}

export function deleteSupplementaryDocument(documentId: string): Promise<{ deletedId: string }> {
  return authedRequest(`documents/${documentId}`, { method: 'DELETE' });
}

export function fetchStudentProgress(): Promise<StudentProgressResponse> {
  return authedRequest<StudentProgressResponse>('student/progress');
}

export function fetchStudentProfile(): Promise<StudentProfileResponse> {
  return authedRequest<StudentProfileResponse>('student/profile');
}

export function updateStudentProfile(payload: UpdateStudentProfileRequest): Promise<Profile> {
  return authedRequest<Profile>('student/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function uploadSupplementaryDocumentWithProgress(
  params: {
    courseId: string;
    topicId?: string | null;
    title?: string;
    uri: string;
    name: string;
    mimeType: string;
    webFile?: File;
  },
  onProgress?: (pct: number) => void
): Promise<DocumentUploadResponse> {
  const { aiApiUrl } = getMobilePublicEnv();
  const token = await getBearerToken();

  const formData = new FormData();
  formData.append('course_id', params.courseId);
  formData.append('scope', 'student_supplementary');
  if (params.topicId) {
    formData.append('topic_id', params.topicId);
  }
  if (params.title) {
    formData.append('title', params.title);
  }

  if (Platform.OS === 'web' && params.webFile) {
    formData.append('file', params.webFile, params.name);
  } else if (Platform.OS === 'web') {
    const fetched = await fetch(params.uri);
    const blob = await fetched.blob();
    formData.append('file', blob, params.name);
  } else {
    formData.append('file', {
      uri: params.uri,
      name: params.name,
      type: params.mimeType || 'application/octet-stream',
    } as unknown as Blob);
  }

  return new Promise<DocumentUploadResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${aiApiUrl}/api/v1/documents/upload`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText) as ApiResponse<DocumentUploadResponse>;
        if (xhr.status >= 200 && xhr.status < 300 && json.ok && json.data) {
          onProgress?.(100);
          resolve(json.data);
          return;
        }
        reject(
          new MobileApiError(
            json.error?.message ?? `Upload failed (HTTP ${xhr.status})`,
            xhr.status,
            json.error?.code ?? 'UPLOAD_FAILED'
          )
        );
      } catch {
        reject(new MobileApiError(`Upload failed (HTTP ${xhr.status})`, xhr.status, 'UPLOAD_FAILED'));
      }
    };

    xhr.onerror = () =>
      reject(new MobileApiError('Network error during document upload.', 0, 'NETWORK_ERROR'));
    xhr.ontimeout = () =>
      reject(new MobileApiError('Upload timed out.', 504, 'TIMEOUT'));

    xhr.send(formData);
  });
}

export function resolveAndroidSafeAccessUrl(rawUrl: string): string {
  const { aiApiUrl } = getMobilePublicEnv();
  if (rawUrl.startsWith('/')) {
    return `${aiApiUrl}${rawUrl}`;
  }
  if (Platform.OS === 'android') {
    return rawUrl.replace('127.0.0.1', '10.0.2.2').replace('localhost', '10.0.2.2');
  }
  return rawUrl;
}

// ----------------------------------------------------------------------------
// Phase 4: Voice Tutoring & Diagnostic API
// ----------------------------------------------------------------------------
export type StartVoiceSessionPayloadResponse = VoiceSessionDetailResponse & {
  ttsAvailable?: boolean;
  ttsError?: string | null;
};

export function startVoiceSession(
  payload: StartVoiceSessionRequest
): Promise<StartVoiceSessionPayloadResponse> {
  return authedRequest<StartVoiceSessionPayloadResponse>(
    'voice/sessions',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    30000
  );
}

export async function listVoiceSessions(params?: {
  courseId?: string;
  topicId?: string;
}): Promise<VoiceSession[]> {
  const qs = new URLSearchParams();
  if (params?.courseId) qs.set('course_id', params.courseId);
  if (params?.topicId) qs.set('topic_id', params.topicId);
  const query = qs.toString();
  const data = await authedRequest<{ sessions: VoiceSession[] }>(
    query ? `voice/sessions?${query}` : 'voice/sessions'
  );
  return data.sessions ?? [];
}

export function fetchVoiceSessionDetail(sessionId: string): Promise<VoiceSessionDetailResponse> {
  return authedRequest<VoiceSessionDetailResponse>(`voice/sessions/${sessionId}`);
}

export function pauseVoiceSession(sessionId: string): Promise<VoiceSessionDetailResponse> {
  return authedRequest<VoiceSessionDetailResponse>(`voice/sessions/${sessionId}/pause`, {
    method: 'POST',
  });
}

export function resumeVoiceSession(sessionId: string): Promise<VoiceSessionDetailResponse> {
  return authedRequest<VoiceSessionDetailResponse>(`voice/sessions/${sessionId}/resume`, {
    method: 'POST',
  });
}

export function switchVoiceSessionMode(
  sessionId: string,
  learningMode: LearningMode
): Promise<VoiceSessionDetailResponse> {
  return authedRequest<VoiceSessionDetailResponse>(`voice/sessions/${sessionId}/mode`, {
    method: 'POST',
    body: JSON.stringify({ learningMode }),
  });
}

export function completeVoiceSession(
  sessionId: string,
  reason = 'student_completed'
): Promise<CompleteVoiceSessionResponse> {
  return authedRequest<CompleteVoiceSessionResponse>(
    `voice/sessions/${sessionId}/complete`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
    30000
  );
}

export async function transcribeVoiceAudio(
  sessionId: string,
  params: {
    uri: string;
    name?: string;
    mimeType?: string;
    webFile?: Blob | File;
    durationMs?: number;
    languageHint?: LanguagePreference;
    clientTurnId?: string;
  }
): Promise<TranscribeAudioResponse & { turn?: SessionTurn }> {
  const formData = new FormData();
  const filename = params.name || (Platform.OS === 'web' ? 'recording.webm' : 'recording.m4a');
  const mime = params.mimeType || (Platform.OS === 'web' ? 'audio/webm' : 'audio/m4a');

  if (Platform.OS === 'web' && params.webFile) {
    formData.append('file', params.webFile, filename);
  } else if (Platform.OS === 'web') {
    const fetched = await fetch(params.uri);
    const blob = await fetched.blob();
    const detectedType = (blob.type || mime).split(';')[0].trim().toLowerCase();
    const inferredName = params.name
      ? params.name
      : detectedType.includes('mp4') || detectedType.includes('m4a')
      ? 'recording.m4a'
      : detectedType.includes('ogg')
      ? 'recording.ogg'
      : detectedType.includes('wav')
      ? 'recording.wav'
      : 'recording.webm';
    formData.append('file', blob, inferredName);
  } else {
    formData.append('file', {
      uri: params.uri,
      name: filename,
      type: mime,
    } as unknown as Blob);
  }

  if (typeof params.durationMs === 'number' && params.durationMs > 0) {
    formData.append('duration_ms', String(Math.round(params.durationMs)));
  }
  if (params.languageHint) {
    formData.append('language_hint', params.languageHint);
  }
  if (params.clientTurnId) {
    formData.append('client_turn_id', params.clientTurnId);
  }

  return authedRequest<TranscribeAudioResponse & { turn?: SessionTurn }>(
    `voice/sessions/${sessionId}/transcribe`,
    {
      method: 'POST',
      body: formData,
    },
    60000
  );
}

export function submitVoiceTurn(
  payload: SubmitVoiceTurnRequest
): Promise<SubmitVoiceTurnResponse & { idempotentReplay?: boolean }> {
  return authedRequest<SubmitVoiceTurnResponse & { idempotentReplay?: boolean }>(
    'voice/turns',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    45000
  );
}

export function retryTurnTts(turnId: string): Promise<{
  turnId: string;
  ttsAudioUrl: string | null;
  ttsAvailable: boolean;
  ttsError: string | null;
}> {
  return authedRequest(
    `voice/turns/${turnId}/tts`,
    { method: 'POST' },
    30000
  );
}

export async function fetchAuthenticatedTurnAudioUri(
  turnId: string
): Promise<{ uri: string; isObjectUrl: boolean }> {
  const { aiApiUrl } = getMobilePublicEnv();
  const token = await getBearerToken();

  const res = await fetch(`${aiApiUrl}/api/v1/voice/turns/${turnId}/audio`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new MobileApiError(`Unable to load tutor audio (HTTP ${res.status})`, res.status, 'AUDIO_FETCH_FAILED');
  }
  const blob = await res.blob();
  if (Platform.OS === 'web' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    return { uri: URL.createObjectURL(blob), isObjectUrl: true };
  }

  const dataUri = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed converting audio stream to playback URI.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed reading audio response.'));
    reader.readAsDataURL(blob);
  });
  return { uri: dataUri, isObjectUrl: false };
}

export async function fetchSpokenPromptAudioUri(
  text: string,
  languageMode: LanguagePreference = 'en'
): Promise<{ uri: string; isObjectUrl: boolean }> {
  const { aiApiUrl } = getMobilePublicEnv();
  const token = await getBearerToken();

  const res = await fetch(`${aiApiUrl}/api/v1/voice/speak`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ text, languageMode }),
  });
  if (!res.ok) {
    throw new MobileApiError(`Unable to synthesize speech (HTTP ${res.status})`, res.status, 'TTS_FAILED');
  }
  const blob = await res.blob();
  if (Platform.OS === 'web' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    return { uri: URL.createObjectURL(blob), isObjectUrl: true };
  }
  const dataUri = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed converting speech audio to playback URI.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed reading speech audio response.'));
    reader.readAsDataURL(blob);
  });
  return { uri: dataUri, isObjectUrl: false };
}

// ----------------------------------------------------------------------------
// Phase 5: Learner Intelligence & Objective History API
// ----------------------------------------------------------------------------
export function fetchStudentObjectiveInsight(
  objectiveId: string
): Promise<StudentObjectiveInsightResponse> {
  return authedRequest<StudentObjectiveInsightResponse>(
    `student/objectives/${objectiveId}/history`
  );
}

export function updateLearnerRecommendationStatus(
  recommendationId: string,
  status: LearnerRecommendationStatus
): Promise<LearnerRecommendation> {
  return authedRequest<LearnerRecommendation>(
    `student/recommendations/${recommendationId}/status`,
    {
      method: 'POST',
      body: JSON.stringify({ status }),
    }
  );
}

export async function resolveVoiceSpokenIntent(params: {
  uri?: string;
  utterance?: string;
  durationMs?: number;
  languageHint?: LanguagePreference;
}): Promise<ResolveVoiceIntentResponse> {
  const formData = new FormData();
  if (params.uri) {
    const filename = Platform.OS === 'web' ? 'intent.webm' : 'intent.m4a';
    const mime = Platform.OS === 'web' ? 'audio/webm' : 'audio/m4a';
    if (Platform.OS === 'web') {
      const fetched = await fetch(params.uri);
      const blob = await fetched.blob();
      formData.append('file', blob, filename);
    } else {
      formData.append('file', {
        uri: params.uri,
        name: filename,
        type: mime,
      } as unknown as Blob);
    }
  }
  if (params.utterance) {
    formData.append('utterance', params.utterance);
  }
  if (typeof params.durationMs === 'number' && params.durationMs > 0) {
    formData.append('duration_ms', String(Math.round(params.durationMs)));
  }
  if (params.languageHint) {
    formData.append('language_hint', params.languageHint);
  }
  return authedRequest<ResolveVoiceIntentResponse>(
    'voice/resolve-intent',
    {
      method: 'POST',
      body: formData,
    },
    30000
  );
}
