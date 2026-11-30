import type { LanguagePreference, MembershipStatus, UserRole } from './auth.js';

export type CourseStatus = 'draft' | 'published' | 'archived';
export type EnrollmentStatus = 'active' | 'completed' | 'dropped';
export type DocumentScope = 'institutional' | 'student_supplementary';
export type DocumentStatus =
  | 'uploaded'
  | 'queued'
  | 'extracting'
  | 'ocr_processing'
  | 'structuring'
  | 'ready_for_review'
  | 'published'
  | 'failed';

export type DocumentDisplayStage =
  | 'Uploaded'
  | 'Queued'
  | 'Processing'
  | 'Awaiting Review'
  | 'Published'
  | 'Failed';

export const DOCUMENT_STATUS_DISPLAY: Record<DocumentStatus, DocumentDisplayStage> = {
  uploaded: 'Uploaded',
  queued: 'Queued',
  extracting: 'Processing',
  ocr_processing: 'Processing',
  structuring: 'Processing',
  ready_for_review: 'Awaiting Review',
  published: 'Published',
  failed: 'Failed',
};

export type CurriculumReviewStatus = 'draft' | 'needs_review' | 'approved' | 'published';

export type ObjectiveMasteryStateValue =
  | 'not_yet_assessed'
  | 'uncertain'
  | 'emerging'
  | 'demonstrated';

export type VoiceSessionStatus =
  | 'active'
  | 'paused'
  | 'completed'
  | 'abandoned'
  | 'error_fallback';

export type LearningMode = 'teaching' | 'diagnostic';

export type VoiceInteractionState =
  | 'idle'
  | 'requesting_permission'
  | 'recording'
  | 'uploading'
  | 'transcribing'
  | 'awaiting_confirmation'
  | 'analysing'
  | 'generating_speech'
  | 'playing_response'
  | 'waiting_for_student'
  | 'paused'
  | 'completed'
  | 'error';

export type TurnProcessingStatus =
  | 'transcribing'
  | 'awaiting_confirmation'
  | 'analysing'
  | 'completed'
  | 'failed';

export type InteractionModality = 'voice' | 'text_fallback' | 'mixed';

export type EvidenceClassification =
  | 'demonstrated'
  | 'incomplete_reasoning'
  | 'uncertain'
  | 'possible_misconception'
  | 'insufficient_evidence';

export interface Institution {
  id: string;
  name: string;
  slug: string;
  code: string;
  domain: string | null;
  settings: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface Profile {
  id: string;
  fullName: string | null;
  email: string;
  avatarUrl: string | null;
  preferredLanguage: LanguagePreference;
  onboardingCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InstitutionMembership {
  id: string;
  institutionId: string;
  userId: string;
  role: UserRole;
  status: MembershipStatus;
  department: string | null;
  externalStudentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Programme {
  id: string;
  institutionId: string;
  code: string;
  title: string;
  description: string | null;
  degreeLevel: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Course {
  id: string;
  institutionId: string;
  programmeId: string | null;
  code: string;
  title: string;
  description: string | null;
  academicTerm: string | null;
  status: CourseStatus;
  createdBy: string;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CourseEnrollment {
  id: string;
  courseId: string;
  studentId: string;
  status: EnrollmentStatus;
  enrolledAt: string;
  updatedAt: string;
}

export interface Subject {
  id: string;
  courseId: string;
  title: string;
  description: string | null;
  sortOrder: number;
  reviewStatus: CurriculumReviewStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Chapter {
  id: string;
  subjectId: string;
  courseId: string;
  title: string;
  description: string | null;
  sortOrder: number;
  reviewStatus: CurriculumReviewStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Topic {
  id: string;
  subjectId: string;
  chapterId: string | null;
  courseId: string;
  title: string;
  summary: string | null;
  sortOrder: number;
  estimatedMinutes: number | null;
  reviewStatus: CurriculumReviewStatus;
  sourceDocumentId: string | null;
  sourcePages: number[];
  createdAt: string;
  updatedAt: string;
}

export interface TopicPrerequisite {
  id: string;
  topicId: string;
  prerequisiteTopicId: string;
  rationale: string | null;
  createdAt: string;
}

export interface LearningObjective {
  id: string;
  topicId: string;
  courseId: string;
  code: string | null;
  statement: string;
  bloomLevel: string | null;
  keyConcepts: string[];
  commonMisconceptions: string[];
  assessmentCriteria: Record<string, unknown>;
  sortOrder: number;
  reviewStatus: CurriculumReviewStatus;
  sourcePages: number[];
  createdAt: string;
  updatedAt: string;
}

export interface DocumentRecord {
  id: string;
  institutionId: string;
  courseId: string;
  subjectId: string | null;
  topicId: string | null;
  uploadedBy: string;
  scope: DocumentScope;
  title: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Hash: string | null;
  storageBucket: string;
  storagePath: string;
  pageCount: number | null;
  status: DocumentStatus;
  ocrUsed: boolean;
  extractionMetadata: Record<string, unknown>;
  errorMessage: string | null;
  processedAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VoiceSession {
  id: string;
  studentId: string;
  institutionId: string;
  courseId: string;
  topicId: string;
  status: VoiceSessionStatus;
  learningMode: LearningMode;
  selectedObjectiveIds: string[];
  maxTurns: number;
  stopReason: string | null;
  modality: InteractionModality;
  languageMode: LanguagePreference;
  startedAt: string;
  endedAt: string | null;
  lastActiveAt: string;
  turnCount: number;
  fallbackReason: string | null;
  contextSummary: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionTurn {
  id: string;
  sessionId: string;
  turnIndex: number;
  clientTurnId: string | null;
  speaker: 'student' | 'tutor';
  modality: 'voice' | 'text';
  learningMode: LearningMode | null;
  durationMs: number | null;
  processingStatus: TurnProcessingStatus;
  errorDetail: string | null;
  audioStoragePath: string | null;
  audioDeletedAt: string | null;
  rawTranscript: string | null;
  editedTranscript: string | null;
  transcriptConfidence: number | null;
  detectedLanguage: LanguagePreference | null;
  assistantResponseText: string | null;
  ttsAudioPath: string | null;
  citedChunkIds: string[];
  citedPages: Array<{ documentId: string; documentTitle?: string; scope?: DocumentScope; page: number }>;
  targetObjectiveId: string | null;
  diagnosticSignal: Record<string, unknown>;
  latencyMs: number | null;
  createdAt: string;
}

export interface DiagnosticReport {
  id: string;
  sessionId: string;
  studentId: string;
  courseId: string;
  topicId: string;
  overallSummary: string;
  strengths: Array<{
    objectiveId?: string;
    statement?: string;
    summary?: string;
    masteryState?: ObjectiveMasteryStateValue;
    evidenceSummary?: string;
  }>;
  gaps: Array<{
    objectiveId?: string;
    statement?: string;
    summary?: string;
    masteryState?: ObjectiveMasteryStateValue;
    reason?: string;
  }>;
  suspectedMisconceptions: Array<{
    objectiveId?: string;
    label: string;
    rationale?: string;
    summary?: string;
    quoteExcerpt?: string | null;
    confidence?: number;
  }>;
  recommendedNextSteps: Array<
    string | { action?: string; objectiveId?: string; description: string }
  >;
  confidenceLevel: number;
  insufficientEvidenceFlag: boolean;
  modelMetadata: Record<string, unknown>;
  createdAt: string;
}

export interface AssessmentEvidence {
  id: string;
  reportId: string | null;
  sessionId: string;
  turnId: string | null;
  studentId: string;
  courseId: string;
  topicId: string;
  objectiveId: string;
  classification: EvidenceClassification;
  confidenceScore: number;
  reasoningSummary: string;
  quoteExcerpt: string | null;
  misconceptionLabel: string | null;
  assessmentVersion: string;
  createdAt: string;
}

export interface ObjectiveMasteryState {
  id: string;
  studentId: string;
  courseId: string;
  topicId: string;
  objectiveId: string;
  state: ObjectiveMasteryStateValue;
  confidenceScore: number;
  evidenceCount: number;
  attemptCount?: number;
  reassessmentCount?: number;
  hasConflictingEvidence?: boolean;
  lastStateChangeReason?: string | null;
  lastUpdatedSessionId?: string | null;
  lastStateChangedAt?: string | null;
  lastAssessedAt: string | null;
  lastEvidenceId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ObjectiveStateHistoryRecord {
  id: string;
  studentId: string;
  courseId: string;
  topicId: string;
  objectiveId: string;
  sessionId: string | null;
  turnId: string | null;
  evidenceId: string | null;
  previousState: ObjectiveMasteryStateValue;
  newState: ObjectiveMasteryStateValue;
  triggerClassification: EvidenceClassification;
  confidenceScore: number;
  reason: string;
  policyVersion: string;
  conflictingSignal: boolean;
  isReassessment: boolean;
  createdAt: string;
}

export type LearnerRecommendationType = 'revision' | 'reassessment' | 'prerequisite_review';
export type LearnerRecommendationStatus = 'active' | 'completed' | 'dismissed';

export interface LearnerRecommendation {
  id: string;
  studentId: string;
  courseId: string;
  topicId: string;
  objectiveId: string | null;
  prerequisiteTopicId: string | null;
  recommendationType: LearnerRecommendationType;
  priority: 'high' | 'medium' | 'low';
  title: string;
  rationale: string;
  sourceDocumentId: string | null;
  sourcePages: number[];
  status: LearnerRecommendationStatus;
  evidenceSnapshot: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  topicTitle?: string | null;
  courseCode?: string | null;
  prerequisiteTopicTitle?: string | null;
}

export type FacultyInterventionType =
  | 're_explain'
  | 'add_examples'
  | 'revisit_prerequisite'
  | 'classroom_discussion'
  | 'follow_up_diagnostic';

export type FacultyInterventionStatus = 'suggested' | 'acknowledged' | 'applied' | 'dismissed';

export interface MisconceptionCluster {
  id: string;
  institutionId: string;
  courseId: string;
  topicId: string;
  objectiveId: string;
  clusterKey: string;
  canonicalLabel: string;
  category: string;
  evidenceSummary: string;
  observationCount: number;
  affectedStudentCount: number;
  sampleQuotes: string[];
  latestObservedAt: string | null;
  aiAssisted: boolean;
  modelMetadata: Record<string, unknown>;
  topicTitle?: string | null;
  objectiveCode?: string | null;
  objectiveStatement?: string | null;
}

export interface FacultyInterventionRecommendation {
  id: string;
  institutionId: string;
  courseId: string;
  topicId: string;
  objectiveId: string | null;
  clusterId: string | null;
  interventionType: FacultyInterventionType;
  title: string;
  rationale: string;
  supportingMetrics: Record<string, unknown>;
  aiAssisted: boolean;
  status: FacultyInterventionStatus;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  topicTitle?: string | null;
  objectiveCode?: string | null;
  objectiveStatement?: string | null;
}

export interface CohortObjectiveSummary {
  courseId: string;
  topicId: string;
  objectiveId: string;
  objectiveStatement: string;
  totalStudents: number;
  demonstratedCount: number;
  emergingCount: number;
  uncertainCount: number;
  notYetAssessedCount: number;
  topMisconceptions: Array<{ label: string; count: number }>;
}

export interface DocumentPageRecord {
  id: string;
  documentId: string;
  pageNumber: number;
  unitLabel: string;
  heading: string | null;
  extractedText: string;
  extractionMethod: 'pymupdf' | 'ocr' | 'hybrid';
  ocrConfidence: number | null;
  createdAt: string;
}

export interface IngestionJobRecord {
  id: string;
  documentId: string;
  batchId: string | null;
  status: DocumentStatus;
  attemptCount: number;
  startedAt: string | null;
  finishedAt: string | null;
  errorDetail: string | null;
  workerId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DraftLearningObjective {
  tempId: string;
  code: string | null;
  statement: string;
  bloomLevel: string | null;
  keyConcepts: string[];
  commonMisconceptions: string[];
  sourcePages: number[];
}

export interface DraftPrerequisite {
  topicTitle: string;
  prerequisiteTopicTitle: string;
  rationale: string | null;
}

export interface DraftTopic {
  tempId: string;
  title: string;
  summary: string | null;
  estimatedMinutes: number | null;
  sourcePages: number[];
  learningObjectives: DraftLearningObjective[];
}

export interface DraftChapter {
  tempId: string;
  title: string;
  description: string | null;
  sourcePages: number[];
  topics: DraftTopic[];
}

export interface DraftSubject {
  tempId: string;
  title: string;
  description: string | null;
  sourcePages: number[];
  chapters: DraftChapter[];
}

export interface CurriculumDraftPayload {
  subjects: DraftSubject[];
  prerequisites: DraftPrerequisite[];
}

export interface CurriculumDraft {
  id: string;
  institutionId: string;
  courseId: string;
  documentId: string;
  jobId: string | null;
  status: CurriculumReviewStatus;
  aiProvider: string;
  aiModel: string;
  isFallback: boolean;
  structuredPayload: CurriculumDraftPayload;
  editedPayload: CurriculumDraftPayload | null;
  reviewNotes: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CurriculumReviewEvent {
  id: string;
  draftId: string;
  courseId: string;
  actorId: string;
  action: 'generated' | 'edited' | 'approved' | 'rejected' | 'published';
  notes: string | null;
  createdAt: string;
}

export interface CourseEnrollmentCode {
  id: string;
  institutionId: string;
  courseId: string;
  code: string;
  createdBy: string;
  maxUses: number | null;
  useCount: number;
  expiresAt: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudentTopicActivity {
  id: string;
  studentId: string;
  courseId: string;
  topicId: string;
  lastDocumentId: string | null;
  openCount: number;
  lastOpenedAt: string;
}

export interface EnrolledCourseSummary {
  enrollment: CourseEnrollment;
  course: Course;
  institution: Pick<Institution, 'id' | 'name' | 'code' | 'slug'> | null;
  programme: Pick<Programme, 'id' | 'code' | 'title'> | null;
  publishedSubjectCount: number;
  publishedTopicCount: number;
  publishedObjectiveCount: number;
  publishedMaterialCount: number;
  supplementaryDocumentCount: number;
}
