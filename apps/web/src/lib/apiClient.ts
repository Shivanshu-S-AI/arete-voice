import type {
  AnalyticsPeriodFilter,
  ApiResponse,
  Chapter,
  Course,
  CourseAnalyticsDashboardResponse,
  CourseCurriculumSnapshot,
  CourseEnrollment,
  CourseEnrollmentCode,
  CourseRosterResponse,
  CreateChapterRequest,
  CreateCourseRequest,
  CreateEnrollmentCodeRequest,
  CreateInstitutionRequest,
  CreateSubjectRequest,
  CurriculumDraft,
  DocumentDetailResponse,
  DocumentUploadResponse,
  FacultyInterventionRecommendation,
  FacultyInterventionStatus,
  Institution,
  InstitutionAnalyticsOverviewResponse,
  InstitutionWorkspaceResponse,
  Programme,
  Subject,
  Topic,
  UpdateCurriculumDraftRequest,
} from '@arete/shared';

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/proxy/${path.replace(/^\//, '')}`, {
    ...init,
    cache: 'no-store',
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
  });
  const json = (await res.json()) as ApiResponse<T>;
  if (!res.ok || !json.ok || json.data === null) {
    throw new Error(json.error?.message ?? `Request failed with HTTP ${res.status}`);
  }
  return json.data;
}

export function fetchWorkspace(institutionId?: string): Promise<InstitutionWorkspaceResponse> {
  const q = institutionId ? `?institution_id=${encodeURIComponent(institutionId)}` : '';
  return apiRequest<InstitutionWorkspaceResponse>(`workspace${q}`);
}

export function createInstitution(payload: CreateInstitutionRequest): Promise<Institution> {
  return apiRequest<Institution>('institutions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createProgramme(payload: {
  institutionId: string;
  code: string;
  title: string;
  degreeLevel?: string;
}): Promise<Programme> {
  return apiRequest<Programme>('programmes', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createCourse(payload: CreateCourseRequest): Promise<Course> {
  return apiRequest<Course>('courses', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchCourseCurriculum(courseId: string): Promise<CourseCurriculumSnapshot> {
  return apiRequest<CourseCurriculumSnapshot>(`courses/${courseId}/curriculum`);
}

export function createSubject(payload: CreateSubjectRequest): Promise<Subject> {
  return apiRequest<Subject>('subjects', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createChapter(payload: CreateChapterRequest): Promise<Chapter> {
  return apiRequest<Chapter>('chapters', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createTopic(payload: {
  subjectId: string;
  chapterId?: string;
  courseId: string;
  title: string;
  summary?: string;
}): Promise<Topic> {
  return apiRequest<Topic>('topics', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function uploadDocumentWithProgress(
  params: {
    file: File;
    courseId: string;
    title?: string;
    subjectId?: string;
    batchId?: string;
  },
  callbacks: {
    onProgress: (percent: number) => void;
    onRegisterAbort: (abortFn: () => void) => void;
  }
): Promise<DocumentUploadResponse> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', params.file);
    formData.append('course_id', params.courseId);
    if (params.title) formData.append('title', params.title);
    if (params.subjectId) formData.append('subject_id', params.subjectId);
    if (params.batchId) formData.append('batch_id', params.batchId);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/proxy/documents/upload');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const pct = Math.round((event.loaded / event.total) * 100);
        callbacks.onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText) as ApiResponse<DocumentUploadResponse>;
        if (xhr.status >= 200 && xhr.status < 300 && parsed.ok && parsed.data) {
          resolve(parsed.data);
          return;
        }
        reject(new Error(parsed.error?.message ?? `Upload failed (${xhr.status})`));
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during file upload.'));
    xhr.onabort = () => reject(new Error('Upload cancelled by user.'));

    callbacks.onRegisterAbort(() => xhr.abort());
    xhr.send(formData);
  });
}

export function fetchDocumentDetail(documentId: string): Promise<DocumentDetailResponse> {
  return apiRequest<DocumentDetailResponse>(`documents/${documentId}`);
}

export function retryDocumentIngestion(documentId: string): Promise<{ jobId: string; status: string }> {
  return apiRequest<{ jobId: string; status: string }>(`documents/${documentId}/retry`, {
    method: 'POST',
  });
}

export function updateCurriculumDraft(
  draftId: string,
  payload: UpdateCurriculumDraftRequest
): Promise<CurriculumDraft> {
  return apiRequest<CurriculumDraft>(`curriculum/drafts/${draftId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function approveCurriculumDraft(draftId: string, notes?: string): Promise<CurriculumDraft> {
  return apiRequest<CurriculumDraft>(`curriculum/drafts/${draftId}/approve`, {
    method: 'POST',
    body: JSON.stringify({ notes }),
  });
}

export function rejectCurriculumDraft(draftId: string, notes?: string): Promise<CurriculumDraft> {
  return apiRequest<CurriculumDraft>(`curriculum/drafts/${draftId}/reject`, {
    method: 'POST',
    body: JSON.stringify({ notes }),
  });
}

export function publishCurriculumDraft(draftId: string, notes?: string): Promise<CurriculumDraft> {
  return apiRequest<CurriculumDraft>(`curriculum/drafts/${draftId}/publish`, {
    method: 'POST',
    body: JSON.stringify({ notes }),
  });
}

export function fetchCourseRoster(courseId: string): Promise<CourseRosterResponse> {
  return apiRequest<CourseRosterResponse>(`courses/${courseId}/enrollments`);
}

export function createCourseEnrollmentCode(
  payload: CreateEnrollmentCodeRequest
): Promise<CourseEnrollmentCode> {
  return apiRequest<CourseEnrollmentCode>(`courses/${payload.courseId}/enrollment-codes`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function revokeCourseEnrollmentCode(
  courseId: string,
  codeId: string
): Promise<CourseEnrollmentCode> {
  return apiRequest<CourseEnrollmentCode>(`courses/${courseId}/enrollment-codes/${codeId}`, {
    method: 'DELETE',
  });
}

export function enrollStudentByEmail(courseId: string, email: string): Promise<CourseEnrollment> {
  return apiRequest<CourseEnrollment>(`courses/${courseId}/enrollments`, {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

// ----------------------------------------------------------------------------
// Phase 5: Institutional & Faculty Cohort Analytics
// ----------------------------------------------------------------------------
export function fetchInstitutionAnalyticsOverview(params?: {
  institutionId?: string;
  programmeId?: string;
  period?: AnalyticsPeriodFilter;
}): Promise<InstitutionAnalyticsOverviewResponse> {
  const qs = new URLSearchParams();
  if (params?.institutionId) qs.set('institution_id', params.institutionId);
  if (params?.programmeId) qs.set('programme_id', params.programmeId);
  if (params?.period) qs.set('period', params.period);
  const query = qs.toString();
  return apiRequest<InstitutionAnalyticsOverviewResponse>(
    query ? `analytics/overview?${query}` : 'analytics/overview'
  );
}

export function fetchCourseAnalyticsDashboard(
  courseId: string,
  params?: {
    subjectId?: string;
    topicId?: string;
    period?: AnalyticsPeriodFilter;
  }
): Promise<CourseAnalyticsDashboardResponse> {
  const qs = new URLSearchParams();
  if (params?.subjectId) qs.set('subject_id', params.subjectId);
  if (params?.topicId) qs.set('topic_id', params.topicId);
  if (params?.period) qs.set('period', params.period);
  const query = qs.toString();
  return apiRequest<CourseAnalyticsDashboardResponse>(
    query ? `analytics/courses/${courseId}?${query}` : `analytics/courses/${courseId}`
  );
}

export function recomputeCourseAnalytics(
  courseId: string
): Promise<{ clustersCount: number; interventionsCount: number }> {
  return apiRequest<{ clustersCount: number; interventionsCount: number }>(
    `analytics/courses/${courseId}/recompute`,
    { method: 'POST' }
  );
}

export function updateInterventionStatus(
  interventionId: string,
  status: FacultyInterventionStatus
): Promise<FacultyInterventionRecommendation> {
  return apiRequest<FacultyInterventionRecommendation>(
    `analytics/interventions/${interventionId}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }
  );
}

export function updateInstitutionAnalyticsSettings(
  institutionId: string,
  analyticsMinCohortSize: number
): Promise<Institution & { analyticsMinCohortSize: number }> {
  return apiRequest<Institution & { analyticsMinCohortSize: number }>(
    `analytics/institutions/${institutionId}/settings`,
    {
      method: 'PATCH',
      body: JSON.stringify({ analyticsMinCohortSize }),
    }
  );
}
