from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )


class ApiError(CamelModel):
    code: str
    message: str
    details: dict[str, Any] | None = None
    request_id: str | None = None


class ApiResponse[T](CamelModel):
    ok: bool
    data: T | None = None
    error: ApiError | None = None


class ServiceCapabilities(CamelModel):
    supabase_configured: bool
    sarvam_configured: bool
    llm_configured: bool
    embedding_configured: bool
    ocr_engine: str
    dev_auth_fallback: bool
    local_dev_fallback_active: bool = False
    pymupdf_available: bool
    tesseract_available: bool
    docx_available: bool = False
    pptx_available: bool = False


class ServiceHealthResponse(CamelModel):
    service: str
    status: Literal["healthy", "degraded"]
    phase: Literal["phase-1", "phase-2", "phase-3", "phase-4", "phase-5", "phase-6"]
    version: str
    timestamp: str
    capabilities: ServiceCapabilities


class AuthenticatedActorResponse(CamelModel):
    user_id: str
    email: str | None = None
    institution_id: str | None = None
    role: str | None = None


# ----------------------------------------------------------------------------
# Phase 2: Institutional, Curriculum, Ingestion & Review Contracts
# ----------------------------------------------------------------------------
class CreateInstitutionRequest(CamelModel):
    name: str = Field(min_length=2, max_length=160)
    slug: str = Field(min_length=2, max_length=80, pattern=r"^[a-z0-9-]+$")
    code: str = Field(min_length=3, max_length=32)
    domain: str | None = None


class CreateProgrammeRequest(CamelModel):
    institution_id: str
    code: str = Field(min_length=2, max_length=32)
    title: str = Field(min_length=2, max_length=160)
    description: str | None = None
    degree_level: str | None = None


class CreateCourseRequest(CamelModel):
    institution_id: str
    programme_id: str | None = None
    code: str = Field(min_length=2, max_length=32)
    title: str = Field(min_length=2, max_length=160)
    description: str | None = None
    academic_term: str | None = None


class CreateSubjectRequest(CamelModel):
    course_id: str
    title: str = Field(min_length=2, max_length=160)
    description: str | None = None
    sort_order: int = 0


class CreateChapterRequest(CamelModel):
    subject_id: str
    course_id: str
    title: str = Field(min_length=2, max_length=160)
    description: str | None = None
    sort_order: int = 0


class CreateTopicRequest(CamelModel):
    subject_id: str
    chapter_id: str | None = None
    course_id: str
    title: str = Field(min_length=2, max_length=200)
    summary: str | None = None
    estimated_minutes: int | None = None
    sort_order: int = 0


class EnqueueDocumentIngestionRequest(CamelModel):
    document_id: str
    course_id: str
    scope: Literal["institutional", "student_supplementary"] = "institutional"
    force_ocr: bool = False
    extract_curriculum: bool = True


class DraftLearningObjective(CamelModel):
    temp_id: str
    code: str | None = None
    statement: str = Field(min_length=3)
    bloom_level: str | None = None
    key_concepts: list[str] = Field(default_factory=list)
    common_misconceptions: list[str] = Field(default_factory=list)
    source_pages: list[int] = Field(default_factory=list)


class DraftPrerequisite(CamelModel):
    topic_title: str
    prerequisite_topic_title: str
    rationale: str | None = None


class DraftTopic(CamelModel):
    temp_id: str
    title: str = Field(min_length=2)
    summary: str | None = None
    estimated_minutes: int | None = None
    source_pages: list[int] = Field(default_factory=list)
    learning_objectives: list[DraftLearningObjective] = Field(default_factory=list)


class DraftChapter(CamelModel):
    temp_id: str
    title: str = Field(min_length=2)
    description: str | None = None
    source_pages: list[int] = Field(default_factory=list)
    topics: list[DraftTopic] = Field(default_factory=list)


class DraftSubject(CamelModel):
    temp_id: str
    title: str = Field(min_length=2)
    description: str | None = None
    source_pages: list[int] = Field(default_factory=list)
    chapters: list[DraftChapter] = Field(default_factory=list)


class CurriculumDraftPayload(CamelModel):
    subjects: list[DraftSubject] = Field(default_factory=list)
    prerequisites: list[DraftPrerequisite] = Field(default_factory=list)


class UpdateCurriculumDraftRequest(CamelModel):
    edited_payload: CurriculumDraftPayload
    review_notes: str | None = None


class ReviewDecisionRequest(CamelModel):
    notes: str | None = None


class StartVoiceSessionRequest(CamelModel):
    course_id: str
    topic_id: str
    language_mode: Literal["en", "hi", "hi-en"] = "en"
    learning_mode: Literal["teaching", "diagnostic"] = "diagnostic"
    modality: Literal["voice", "text_fallback", "mixed"] = "voice"
    selected_objective_ids: list[str] = Field(default_factory=list)
    max_turns: int = Field(default=10, ge=2, le=30)


class SubmitVoiceTurnRequest(CamelModel):
    session_id: str
    client_turn_id: str | None = Field(default=None, max_length=120)
    turn_id: str | None = None
    modality: Literal["voice", "text"] = "text"
    transcript_text: str | None = None
    edited_transcript: str | None = None
    language_hint: Literal["en", "hi", "hi-en"] | None = None
    learning_mode: Literal["teaching", "diagnostic"] | None = None
    duration_ms: int | None = Field(default=None, ge=0, le=7200000)
    generate_speech: bool = True


class SwitchSessionModeRequest(CamelModel):
    learning_mode: Literal["teaching", "diagnostic"]


class CompleteVoiceSessionRequest(CamelModel):
    reason: str | None = Field(default="student_completed", max_length=120)


class CandidateAssessmentEvidenceModel(CamelModel):
    objective_id: str
    classification: Literal[
        "demonstrated",
        "incomplete_reasoning",
        "uncertain",
        "possible_misconception",
        "insufficient_evidence",
    ]
    confidence_score: float = Field(ge=0.0, le=1.0)
    reasoning_summary: str = Field(min_length=3, max_length=600)
    quote_excerpt: str | None = None
    misconception_label: str | None = None


class StructuredDiagnosticLLMOutput(CamelModel):
    student_response_text: str = Field(min_length=3, max_length=1800)
    response_language: Literal["en", "hi", "hi-en"] = "en"
    conversation_intent: Literal[
        "explain",
        "probe",
        "clarify_noise",
        "confirm_concept",
        "switch_mode",
        "wrap_up",
    ] = "probe"
    learning_mode: Literal["teaching", "diagnostic"] = "diagnostic"
    question_required: bool = True
    next_question: str | None = Field(default=None, max_length=500)
    relevant_objective_ids: list[str] = Field(default_factory=list)
    candidate_evidence: list[CandidateAssessmentEvidenceModel] = Field(default_factory=list)
    supporting_response_refs: list[str] = Field(default_factory=list)
    source_pages: list[int] = Field(default_factory=list)
    sufficient_evidence_to_end: bool = False
    stopping_reason: str | None = None


# ----------------------------------------------------------------------------
# Phase 3: Student Enrolment Codes, Activity, Profile & Learning Workspace
# ----------------------------------------------------------------------------
class CreateEnrollmentCodeRequest(CamelModel):
    course_id: str
    code: str | None = Field(default=None, min_length=4, max_length=32)
    max_uses: int | None = Field(default=None, ge=1, le=5000)
    expires_at: str | None = None


class EnrollStudentByEmailRequest(CamelModel):
    email: str = Field(min_length=3, max_length=254)


class RedeemEnrollmentCodeRequest(CamelModel):
    code: str = Field(min_length=4, max_length=32)


class JoinInstitutionRequest(CamelModel):
    code: str = Field(min_length=2, max_length=64)


class RecordStudentActivityRequest(CamelModel):
    course_id: str
    topic_id: str
    document_id: str | None = None


class UpdateStudentProfileRequest(CamelModel):
    full_name: str | None = Field(default=None, max_length=160)
    preferred_language: Literal["en", "hi", "hi-en"] | None = None
    onboarding_completed: bool | None = None


# ----------------------------------------------------------------------------
# Phase 5: Learner Intelligence & Faculty Analytics Requests / Outputs
# ----------------------------------------------------------------------------
class UpdateRecommendationStatusRequest(CamelModel):
    status: Literal["active", "completed", "dismissed"]


class UpdateFacultyInterventionStatusRequest(CamelModel):
    status: Literal["suggested", "acknowledged", "applied", "dismissed"]


class UpdateInstitutionAnalyticsSettingsRequest(CamelModel):
    analytics_min_cohort_size: int = Field(ge=5, le=50)


class CandidateMisconceptionClusterLLMItem(CamelModel):
    cluster_key: str = Field(min_length=2, max_length=80)
    canonical_label: str = Field(min_length=3, max_length=160)
    category: str = Field(default="conceptual_gap", min_length=2, max_length=60)
    evidence_summary: str = Field(min_length=5, max_length=400)
    matched_evidence_ids: list[str] = Field(default_factory=list)


class StructuredMisconceptionClusterOutput(CamelModel):
    clusters: list[CandidateMisconceptionClusterLLMItem] = Field(default_factory=list)
    recommended_intervention_type: Literal[
        "re_explain",
        "add_examples",
        "revisit_prerequisite",
        "classroom_discussion",
        "follow_up_diagnostic",
    ] = "re_explain"
    intervention_title: str | None = Field(default=None, max_length=180)
    intervention_rationale: str | None = Field(default=None, max_length=500)
