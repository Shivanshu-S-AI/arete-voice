from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.auth import AuthenticatedActor, get_current_actor
from app.core.deps import get_repo
from app.schemas.contracts import (
    ApiResponse,
    CreateEnrollmentCodeRequest,
    EnrollStudentByEmailRequest,
    JoinInstitutionRequest,
    RecordStudentActivityRequest,
    RedeemEnrollmentCodeRequest,
    UpdateRecommendationStatusRequest,
    UpdateStudentProfileRequest,
)
from app.services.learner_intelligence import LearnerIntelligenceService
from app.services.repository import AreteRepository
from app.services.student_repository import StudentDataService

router = APIRouter(tags=["student-and-enrolments"])


def _svc(repo: AreteRepository) -> StudentDataService:
    return StudentDataService(repo)


# ----------------------------------------------------------------------------
# Faculty / Institution Admin Course Roster & Enrolment Codes
# ----------------------------------------------------------------------------
@router.get("/courses/{course_id}/enrollments", response_model=ApiResponse[dict[str, Any]])
async def get_course_roster(
    course_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    if not await repo.can_manage_course(actor.user_id, course_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only course faculty or institution admins can view roster and enrolment codes.",
        )
    roster = await _svc(repo).list_course_roster(course_id)
    return ApiResponse(ok=True, data=roster, error=None)


@router.post("/courses/{course_id}/enrollment-codes", response_model=ApiResponse[dict[str, Any]], status_code=201)
async def create_enrollment_code(
    course_id: str,
    payload: CreateEnrollmentCodeRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    if not await repo.can_manage_course(actor.user_id, course_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only course faculty or institution admins can issue enrolment codes.",
        )
    code_row = await _svc(repo).create_course_enrollment_code(
        course_id=course_id,
        actor_id=actor.user_id,
        custom_code=payload.code,
        max_uses=payload.max_uses,
        expires_at=payload.expires_at,
    )
    return ApiResponse(ok=True, data=code_row, error=None)


@router.delete("/courses/{course_id}/enrollment-codes/{code_id}", response_model=ApiResponse[dict[str, Any]])
async def revoke_enrollment_code(
    course_id: str,
    code_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    if not await repo.can_manage_course(actor.user_id, course_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only course faculty or institution admins can revoke enrolment codes.",
        )
    updated = await _svc(repo).revoke_course_enrollment_code(course_id, code_id)
    return ApiResponse(ok=True, data=updated, error=None)


@router.post("/courses/{course_id}/enrollments", response_model=ApiResponse[dict[str, Any]], status_code=201)
async def enroll_student_by_email(
    course_id: str,
    payload: EnrollStudentByEmailRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    if not await repo.can_manage_course(actor.user_id, course_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only course faculty or institution admins can enroll students.",
        )
    enr = await _svc(repo).enroll_student_by_email(course_id, payload.email)
    return ApiResponse(ok=True, data=enr, error=None)


# ----------------------------------------------------------------------------
# Student Enrolment, Dashboard, Published Curriculum, Progress & Profile
# ----------------------------------------------------------------------------
@router.post("/student/institutions/join", response_model=ApiResponse[dict[str, Any]])
async def join_institution_by_code(
    payload: JoinInstitutionRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    result = await _svc(repo).join_institution_by_code(
        user_id=actor.user_id,
        email=actor.email or f"{actor.user_id}@arete.local",
        full_name=actor.full_name,
        code=payload.code,
    )
    return ApiResponse(ok=True, data=result, error=None)


@router.post("/student/enrollments/redeem", response_model=ApiResponse[dict[str, Any]])
async def redeem_enrollment_code(
    payload: RedeemEnrollmentCodeRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    result = await _svc(repo).redeem_enrollment_code(
        user_id=actor.user_id,
        email=actor.email or f"{actor.user_id}@arete.local",
        full_name=actor.full_name,
        code=payload.code,
    )
    return ApiResponse(ok=True, data=result, error=None)


@router.get("/student/dashboard", response_model=ApiResponse[dict[str, Any]])
async def get_student_dashboard(
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    dash = await _svc(repo).get_student_dashboard(
        actor.user_id,
        email=actor.email or f"{actor.user_id}@arete.local",
        full_name=actor.full_name,
    )
    return ApiResponse(ok=True, data=dash, error=None)


@router.get("/student/courses/{course_id}", response_model=ApiResponse[dict[str, Any]])
async def get_student_course_detail(
    course_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    detail = await _svc(repo).get_student_course_detail(actor.user_id, course_id)
    return ApiResponse(ok=True, data=detail, error=None)


@router.get("/student/topics/{topic_id}", response_model=ApiResponse[dict[str, Any]])
async def get_student_topic_detail(
    topic_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    detail = await _svc(repo).get_student_topic_detail(actor.user_id, topic_id)
    return ApiResponse(ok=True, data=detail, error=None)


@router.post("/student/activity", response_model=ApiResponse[dict[str, Any]])
async def record_student_activity(
    payload: RecordStudentActivityRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    act = await _svc(repo).record_student_topic_activity(
        user_id=actor.user_id,
        course_id=payload.course_id,
        topic_id=payload.topic_id,
        document_id=payload.document_id,
    )
    return ApiResponse(ok=True, data=act, error=None)


@router.get("/student/documents", response_model=ApiResponse[list[dict[str, Any]]])
async def list_student_supplementary_documents(
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    course_id: Annotated[str | None, Query()] = None,
) -> ApiResponse[list[dict[str, Any]]]:
    docs = await _svc(repo).list_student_supplementary_documents(actor.user_id, course_id=course_id)
    return ApiResponse(ok=True, data=docs, error=None)


@router.get("/student/progress", response_model=ApiResponse[dict[str, Any]])
async def get_student_progress(
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    progress = await _svc(repo).get_student_progress(actor.user_id)
    return ApiResponse(ok=True, data=progress, error=None)


@router.get("/student/objectives/{objective_id}/history", response_model=ApiResponse[dict[str, Any]])
async def get_student_objective_history(
    objective_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    if actor.role in {"faculty", "institution_admin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Individual objective intelligence profiles are restricted to enrolled student accounts.",
        )
    insight = await LearnerIntelligenceService(repo).get_student_objective_insight(
        student_id=actor.user_id,
        objective_id=objective_id,
    )
    return ApiResponse(ok=True, data=insight, error=None)


@router.post("/student/recommendations/{recommendation_id}/status", response_model=ApiResponse[dict[str, Any]])
async def update_student_recommendation_status(
    recommendation_id: str,
    payload: UpdateRecommendationStatusRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    if actor.role in {"faculty", "institution_admin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Learner recommendations belong exclusively to individual student accounts.",
        )
    updated = await LearnerIntelligenceService(repo).update_recommendation_status(
        student_id=actor.user_id,
        recommendation_id=recommendation_id,
        status=payload.status,
    )
    return ApiResponse(ok=True, data=updated, error=None)


@router.get("/student/profile", response_model=ApiResponse[dict[str, Any]])
async def get_student_profile(
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    profile = await _svc(repo).get_student_profile(
        actor.user_id,
        actor.email or f"{actor.user_id}@arete.local",
        actor.full_name,
    )
    return ApiResponse(ok=True, data=profile, error=None)


@router.patch("/student/profile", response_model=ApiResponse[dict[str, Any]])
async def update_student_profile(
    payload: UpdateStudentProfileRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    updated = await _svc(repo).update_student_profile(
        user_id=actor.user_id,
        email=actor.email or f"{actor.user_id}@arete.local",
        full_name=payload.full_name,
        preferred_language=payload.preferred_language,
        onboarding_completed=payload.onboarding_completed,
    )
    return ApiResponse(ok=True, data=updated, error=None)
