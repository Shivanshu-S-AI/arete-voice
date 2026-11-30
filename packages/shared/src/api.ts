import type { LanguagePreference, UserRole } from './auth.js';
import type {
  AssessmentEvidence,
  Chapter,
  Course,
  CourseEnrollment,
  CourseEnrollmentCode,
  CurriculumDraft,
  CurriculumDraftPayload,
  CurriculumReviewEvent,
  DiagnosticReport,
  DocumentPageRecord,
  DocumentRecord,
  DocumentScope,
  DocumentStatus,
  EnrolledCourseSummary,
  EvidenceClassification,
  FacultyInterventionRecommendation,
  FacultyInterventionStatus,
  IngestionJobRecord,
  Institution,
  InstitutionMembership,
  InteractionModality,
  LearnerRecommendation,
  LearnerRecommendationStatus,
  LearningMode,
  LearningObjective,
  MisconceptionCluster,
  ObjectiveMasteryState,
  ObjectiveMasteryStateValue,
  ObjectiveStateHistoryRecord,
  Profile,
  Programme,
  SessionTurn,
  StudentTopicActivity,
  Subject,
  Topic,
  TopicPrerequisite,
  VoiceSession,
} from './domain.js';

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
  requestId?: string;
}

export interface ApiResponse<T> {
  ok: boolean;
  data: T | null;
  error: ApiError | null;
}

export interface ServiceCapabilities {
  supabaseConfigured: boolean;
  sarvamConfigured: boolean;
  llmConfigured: boolean;
  embeddingConfigured: boolean;
  ocrEngine: string;
  devAuthFallback: boolean;
  localDevFallbackActive?: boolean;
  pymupdfAvailable: boolean;
  tesseractAvailable: boolean;
  docxAvailable?: boolean;
  pptxAvailable?: boolean;
}

export interface ServiceHealthResponse {
  service: string;
  status: 'healthy' | 'degraded';
  phase: 'phase-1' | 'phase-2' | 'phase-3' | 'phase-4' | 'phase-5' | 'phase-6';
  version: string;
  timestamp: string;
  capabilities: ServiceCapabilities;
}

export interface AuthenticatedActorResponse {
  userId: string;
  email: string | null;
  institutionId: string | null;
  role: UserRole | null;
}

export interface CreateInstitutionRequest {
  name: string;
  slug: string;
  code: string;
  domain?: string | null;
}

export interface CreateCourseRequest {
  institutionId: string;
  programmeId?: string | null;
  code: string;
  title: string;
  description?: string | null;
  academicTerm?: string | null;
}

export interface CreateSubjectRequest {
  courseId: string;
  title: string;
  description?: string | null;
  sortOrder?: number;
}

export interface CreateChapterRequest {
  subjectId: string;
  courseId: string;
  title: string;
  description?: string | null;
  sortOrder?: number;
}

export interface EnqueueDocumentIngestionRequest {
  documentId: string;
  courseId: string;
  scope: DocumentScope;
  forceOcr?: boolean;
  extractCurriculum?: boolean;
}

export interface EnqueueDocumentIngestionResponse {
  jobId: string;
  documentId: string;
  status: DocumentStatus;
}

export interface DocumentUploadResponse {
  document: DocumentRecord;
  job: IngestionJobRecord | null;
  duplicateOfDocumentId: string | null;
}

export interface DocumentDetailResponse {
  document: DocumentRecord;
  latestJob: IngestionJobRecord | null;
  pages: DocumentPageRecord[];
  draft: CurriculumDraft | null;
  reviewEvents: CurriculumReviewEvent[];
}

export interface UpdateCurriculumDraftRequest {
  editedPayload: CurriculumDraftPayload;
  reviewNotes?: string | null;
}

export interface ReviewDecisionRequest {
  notes?: string | null;
}

export interface CourseCurriculumSnapshot {
  course: Course;
  programmes: Programme[];
  subjects: Subject[];
  chapters: Chapter[];
  topics: Topic[];
  learningObjectives: LearningObjective[];
  prerequisites: TopicPrerequisite[];
  documents: DocumentRecord[];
  drafts: CurriculumDraft[];
}

export interface InstitutionWorkspaceResponse {
  institutions: Institution[];
  activeInstitution: Institution | null;
  programmes: Programme[];
  courses: Course[];
}

export interface StartVoiceSessionRequest {
  courseId: string;
  topicId: string;
  languageMode: LanguagePreference;
  learningMode?: LearningMode;
  modality: InteractionModality;
  selectedObjectiveIds?: string[];
  maxTurns?: number;
}

export interface SubmitVoiceTurnRequest {
  sessionId: string;
  clientTurnId?: string;
  turnId?: string;
  modality: 'voice' | 'text';
  transcriptText?: string;
  editedTranscript?: string;
  languageHint?: LanguagePreference;
  learningMode?: LearningMode;
  durationMs?: number;
  generateSpeech?: boolean;
}

export interface VoiceSourceReference {
  documentId: string;
  documentTitle?: string;
  scope?: DocumentScope;
  page: number;
  unitLabel?: string;
  excerpt?: string;
}

export interface TranscribeAudioResponse {
  turnId: string;
  sessionId: string;
  rawTranscript: string;
  detectedLanguage: LanguagePreference | null;
  confidence: number | null;
  sttProvider: string;
  sttModel: string;
  isFallback: boolean;
  unclearAudio: boolean;
  warnings: string[];
  audioDeleted: boolean;
  keytermsUsed: string[];
}

export interface StructuredDiagnosticTurnResult {
  studentResponseText: string;
  responseLanguage: LanguagePreference;
  conversationIntent: 'explain' | 'probe' | 'clarify_noise' | 'confirm_concept' | 'switch_mode' | 'wrap_up';
  learningMode: LearningMode;
  questionRequired: boolean;
  nextQuestion: string | null;
  relevantObjectiveIds: string[];
  candidateEvidence: Array<{
    objectiveId: string;
    classification: EvidenceClassification;
    confidenceScore: number;
    reasoningSummary: string;
    quoteExcerpt?: string | null;
    misconceptionLabel?: string | null;
  }>;
  supportingResponseRefs: string[];
  sourceReferences: VoiceSourceReference[];
  sufficientEvidenceToEnd: boolean;
  stoppingReason?: string | null;
  providerMetadata: {
    aiProvider: string;
    aiModel: string;
    isFallback: boolean;
  };
}

export interface VoiceSessionDetailResponse {
  session: VoiceSession;
  course: Pick<Course, 'id' | 'code' | 'title'>;
  topic: Pick<Topic, 'id' | 'title' | 'summary' | 'sourceDocumentId' | 'sourcePages'>;
  objectives: LearningObjective[];
  turns: SessionTurn[];
  masteryStates: ObjectiveMasteryState[];
  report: DiagnosticReport | null;
}

export interface SubmitVoiceTurnResponse {
  session: VoiceSession;
  studentTurn: SessionTurn;
  tutorTurn: SessionTurn;
  structuredResponse: StructuredDiagnosticTurnResult;
  ttsAvailable: boolean;
  ttsAudioUrl: string | null;
  ttsError: string | null;
  masteryStates: ObjectiveMasteryState[];
  autoCompletedReport: DiagnosticReport | null;
}

export interface CompleteVoiceSessionResponse {
  session: VoiceSession;
  report: DiagnosticReport;
  masteryStates: ObjectiveMasteryState[];
}

export interface CreateEnrollmentCodeRequest {
  courseId: string;
  code?: string | null;
  maxUses?: number | null;
  expiresAt?: string | null;
}

export interface EnrollStudentByEmailRequest {
  email: string;
}

export interface CourseEnrollmentRosterItem {
  enrollment: CourseEnrollment;
  student: Pick<Profile, 'id' | 'email' | 'fullName'> | null;
}

export interface CourseRosterResponse {
  codes: CourseEnrollmentCode[];
  enrollments: CourseEnrollmentRosterItem[];
}

export interface RedeemEnrollmentCodeRequest {
  code: string;
}

export interface RedeemEnrollmentCodeResponse {
  enrollmentId: string;
  institutionId: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
}

export interface JoinInstitutionResponse {
  institutionId: string;
  institutionCode: string;
  institutionName: string;
  role: UserRole;
  alreadyMember: boolean;
}

export interface RecentLearningActivityItem {
  activity: StudentTopicActivity;
  topic: Pick<Topic, 'id' | 'title' | 'summary' | 'courseId' | 'subjectId' | 'chapterId' | 'estimatedMinutes'>;
  course: Pick<Course, 'id' | 'code' | 'title'>;
  subject: Pick<Subject, 'id' | 'title'> | null;
  lastDocument: Pick<DocumentRecord, 'id' | 'title' | 'originalFilename' | 'scope'> | null;
}

export interface StudentRecommendationItem {
  topic: Pick<Topic, 'id' | 'title' | 'summary' | 'courseId'>;
  course: Pick<Course, 'id' | 'code' | 'title'>;
  reason: string;
  objectiveCount: number;
  prerequisiteTitle: string | null;
}

export interface StudentMasterySummaryCounts {
  demonstrated: number;
  emerging: number;
  uncertain: number;
  notYetAssessed: number;
}

export interface StudentDashboardResponse {
  profile: Profile | null;
  memberships: Array<{
    membership: InstitutionMembership;
    institution: Pick<Institution, 'id' | 'name' | 'code' | 'slug'> | null;
  }>;
  enrolledCourses: EnrolledCourseSummary[];
  continueLearning: RecentLearningActivityItem | null;
  recentActivity: RecentLearningActivityItem[];
  recommendations: StudentRecommendationItem[];
  supplementaryDocumentCount: number;
  sessionCount: number;
  masteryCounts: StudentMasterySummaryCounts;
}

export interface StudentCourseDetailResponse {
  course: Course;
  institution: Pick<Institution, 'id' | 'name' | 'code' | 'slug'> | null;
  programme: Pick<Programme, 'id' | 'code' | 'title'> | null;
  subjects: Subject[];
  chapters: Chapter[];
  topics: Topic[];
  learningObjectives: LearningObjective[];
  prerequisites: TopicPrerequisite[];
  institutionalDocuments: DocumentRecord[];
  supplementaryDocuments: DocumentRecord[];
  masteryStates: ObjectiveMasteryState[];
}

export interface StudentTopicDetailResponse {
  course: Course;
  subject: Subject | null;
  chapter: Chapter | null;
  topic: Topic;
  prerequisites: Array<{
    prerequisite: TopicPrerequisite;
    topic: Pick<Topic, 'id' | 'title' | 'summary'> | null;
  }>;
  learningObjectives: LearningObjective[];
  sourceDocument: DocumentRecord | null;
  sourcePages: DocumentPageRecord[];
  institutionalDocuments: DocumentRecord[];
  supplementaryDocuments: DocumentRecord[];
  masteryStates: ObjectiveMasteryState[];
  recentSessions: VoiceSession[];
  recentReports: DiagnosticReport[];
}

export interface DocumentSignedAccessResponse {
  document: DocumentRecord;
  accessUrl: string;
  expiresInSeconds: number | null;
  pages: DocumentPageRecord[];
}

export interface HonestProgressMetrics {
  totalPublishedObjectives: number;
  assessedObjectives: number;
  unassessedObjectives: number;
  coveragePercentage: number;
  demonstratedAmongAssessedPercentage: number | null;
  explanation: string;
}

export interface StudentObjectiveProgressEntry {
  objective: LearningObjective;
  state: ObjectiveMasteryState | null;
  effectiveState: ObjectiveMasteryStateValue;
  attemptCount: number;
  reassessmentCount: number;
  hasConflictingEvidence: boolean;
  lastAssessedAt: string | null;
  lastStateChangeReason: string | null;
}

export interface StudentTopicProgressNode {
  topic: Pick<Topic, 'id' | 'title' | 'summary' | 'subjectId' | 'chapterId' | 'courseId' | 'sourceDocumentId' | 'sourcePages'>;
  counts: StudentMasterySummaryCounts;
  objectives: StudentObjectiveProgressEntry[];
}

export interface StudentCourseHierarchyProgress {
  course: Pick<Course, 'id' | 'code' | 'title' | 'institutionId' | 'programmeId'>;
  institutionName: string | null;
  metrics: HonestProgressMetrics;
  counts: StudentMasterySummaryCounts;
  subjects: Array<{
    subject: Pick<Subject, 'id' | 'title'>;
    chapters: Array<{
      chapter: Pick<Chapter, 'id' | 'title'> | null;
      topics: StudentTopicProgressNode[];
    }>;
  }>;
}

export interface StudentProgressResponse {
  masteryCounts: StudentMasterySummaryCounts;
  honestMetrics?: HonestProgressMetrics;
  hierarchy?: StudentCourseHierarchyProgress[];
  stateHistory?: Array<{
    history: ObjectiveStateHistoryRecord;
    objectiveStatement: string;
    objectiveCode: string | null;
    topicTitle: string;
    courseCode: string;
  }>;
  recommendations?: LearnerRecommendation[];
  objectiveStates: Array<{
    state: ObjectiveMasteryState;
    objective: LearningObjective;
    topic: Pick<Topic, 'id' | 'title' | 'courseId'>;
    course: Pick<Course, 'id' | 'code' | 'title'>;
  }>;
  sessions: Array<{
    session: VoiceSession;
    topic: Pick<Topic, 'id' | 'title'> | null;
    course: Pick<Course, 'id' | 'code' | 'title'> | null;
  }>;
  reports: Array<{
    report: DiagnosticReport;
    topic: Pick<Topic, 'id' | 'title'> | null;
    course: Pick<Course, 'id' | 'code' | 'title'> | null;
  }>;
  revisionSuggestions: StudentRecommendationItem[];
}

export interface StudentObjectiveInsightResponse {
  course: Pick<Course, 'id' | 'code' | 'title'>;
  subject: Pick<Subject, 'id' | 'title'> | null;
  chapter: Pick<Chapter, 'id' | 'title'> | null;
  topic: Pick<Topic, 'id' | 'title' | 'summary' | 'sourceDocumentId' | 'sourcePages'>;
  objective: LearningObjective;
  masteryState: ObjectiveMasteryState | null;
  effectiveState: ObjectiveMasteryStateValue;
  stateHistory: ObjectiveStateHistoryRecord[];
  evidence: AssessmentEvidence[];
  recommendations: LearnerRecommendation[];
  prerequisites: Array<{
    topicId: string;
    topicTitle: string;
    rationale: string | null;
    objectiveStates: Array<{
      objectiveId: string;
      statement: string;
      state: ObjectiveMasteryStateValue;
    }>;
  }>;
  sourceDocument: Pick<DocumentRecord, 'id' | 'title' | 'originalFilename'> | null;
  sourcePages: DocumentPageRecord[];
}

export type AnalyticsPeriodFilter = '7d' | '30d' | '90d' | 'all';

export interface CohortDistributionCounts {
  totalStudents: number;
  assessedStudents: number;
  notYetAssessedStudents: number;
  demonstrated: number;
  emerging: number;
  uncertain: number;
  notYetAssessed: number;
}

export interface CohortObjectiveAnalyticsRow {
  objectiveId: string;
  objectiveCode: string | null;
  objectiveStatement: string;
  topicId: string;
  topicTitle: string;
  subjectId: string;
  subjectTitle: string;
  chapterId: string | null;
  chapterTitle: string | null;
  totalEnrolledStudents: number;
  assessedStudents: number;
  demonstratedCount: number;
  emergingCount: number;
  uncertainCount: number;
  notYetAssessedCount: number;
  difficultyIndex: number | null;
  reassessmentCount: number;
  conflictingStudentCount: number;
  privacySuppressed: boolean;
}

export interface TopicUnderstandingBreakdown {
  topicId: string;
  topicTitle: string;
  subjectId: string;
  subjectTitle: string;
  chapterId: string | null;
  chapterTitle: string | null;
  objectiveCount: number;
  assessedObjectiveObservations: number;
  demonstratedCount: number;
  emergingCount: number;
  uncertainCount: number;
  notYetAssessedCount: number;
  incompleteReasoningCount: number;
  privacySuppressed: boolean;
}

export interface CohortPeriodSeriesPoint {
  periodStart: string;
  assessmentEvents: number;
  reassessmentEvents: number;
  demonstratedTransitions: number;
  emergingTransitions: number;
  uncertainTransitions: number;
  improvedOnReassessment: number;
}

export interface CourseAnalyticsDashboardResponse {
  course: Pick<Course, 'id' | 'code' | 'title' | 'academicTerm' | 'status' | 'institutionId' | 'programmeId'>;
  filters: {
    subjectId: string | null;
    topicId: string | null;
    period: AnalyticsPeriodFilter;
  };
  privacy: {
    minCohortSize: number;
    enrolledStudentCount: number;
    assessedStudentCount: number;
    privacySuppressed: boolean;
    suppressionReason: string | null;
    note: string;
  };
  summary: {
    totalPublishedObjectives: number;
    cohortDistribution: CohortDistributionCounts;
    totalEvidenceObservations: number;
    totalReassessments: number;
    reassessmentImprovedCount: number;
    insufficientDataObjectivesCount: number;
  };
  filterOptions: {
    subjects: Array<Pick<Subject, 'id' | 'title'>>;
    topics: Array<Pick<Topic, 'id' | 'title' | 'subjectId' | 'chapterId'>>;
  };
  topicBreakdowns: TopicUnderstandingBreakdown[];
  objectiveBreakdowns: CohortObjectiveAnalyticsRow[];
  hardestObjectives: CohortObjectiveAnalyticsRow[];
  periodSeries: CohortPeriodSeriesPoint[];
  misconceptionClusters: MisconceptionCluster[];
  interventions: FacultyInterventionRecommendation[];
}

export interface InstitutionAnalyticsOverviewResponse {
  institutions: Array<
    Pick<Institution, 'id' | 'name' | 'code' | 'slug'> & {
      analyticsMinCohortSize: number;
      viewerRole?: UserRole | null;
    }
  >;
  activeInstitution:
    | (Pick<Institution, 'id' | 'name' | 'code' | 'slug'> & {
        analyticsMinCohortSize: number;
        viewerRole?: UserRole | null;
      })
    | null;
  programmes: Array<Pick<Programme, 'id' | 'code' | 'title'>>;
  period: AnalyticsPeriodFilter;
  courses: Array<{
    course: Pick<Course, 'id' | 'code' | 'title' | 'academicTerm' | 'status' | 'programmeId'>;
    enrolledStudents: number;
    assessedStudents: number;
    objectiveCount: number;
    demonstratedCount: number;
    emergingCount: number;
    uncertainCount: number;
    notYetAssessedCount: number;
    misconceptionClusterCount: number;
    activeInterventionCount: number;
    privacySuppressed: boolean;
  }>;
}

export interface UpdateRecommendationStatusRequest {
  status: LearnerRecommendationStatus;
}

export interface UpdateFacultyInterventionStatusRequest {
  status: FacultyInterventionStatus;
}

export interface StudentProfileResponse {
  profile: Profile;
  memberships: Array<{
    membership: InstitutionMembership;
    institution: Pick<Institution, 'id' | 'name' | 'code' | 'slug'> | null;
  }>;
  enrolledCourses: EnrolledCourseSummary[];
}

export interface UpdateStudentProfileRequest {
  fullName?: string | null;
  preferredLanguage?: LanguagePreference;
  onboardingCompleted?: boolean;
}

export interface VoiceIntentCandidate {
  courseId: string;
  courseCode: string | null;
  courseTitle: string | null;
  topicId: string;
  topicTitle: string;
  summary?: string | null;
}

export interface ResolveVoiceIntentResponse {
  status: 'resolved' | 'ambiguous';
  transcript: string;
  courseId: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  topicId: string | null;
  topicTitle: string | null;
  clarificationQuestion: string | null;
  candidates: VoiceIntentCandidate[];
}
