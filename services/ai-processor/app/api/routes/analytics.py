from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query

from app.core.auth import AuthenticatedActor, get_current_actor
from app.core.config import Settings, get_settings
from app.core.deps import get_repo
from app.schemas.contracts import (
    ApiResponse,
    UpdateFacultyInterventionStatusRequest,
    UpdateInstitutionAnalyticsSettingsRequest,
)
from app.services.faculty_analytics import FacultyAnalyticsService
from app.services.repository import AreteRepository

router = APIRouter(prefix="/analytics", tags=["faculty-analytics"])


def _svc(repo: AreteRepository, settings: Settings) -> FacultyAnalyticsService:
    return FacultyAnalyticsService(repo, settings)


@router.get("/overview", response_model=ApiResponse[dict[str, Any]])
async def get_institution_analytics_overview(
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    settings: Annotated[Settings, Depends(get_settings)],
    institution_id: Annotated[str | None, Query()] = None,
    programme_id: Annotated[str | None, Query()] = None,
    period: Annotated[Literal["7d", "30d", "90d", "all"], Query()] = "all",
) -> ApiResponse[dict[str, Any]]:
    data = await _svc(repo, settings).get_institution_overview(
        actor_id=actor.user_id,
        institution_id=institution_id,
        programme_id=programme_id,
        period=period,
    )
    return ApiResponse(ok=True, data=data, error=None)


@router.get("/courses/{course_id}", response_model=ApiResponse[dict[str, Any]])
async def get_course_analytics_dashboard(
    course_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    settings: Annotated[Settings, Depends(get_settings)],
    subject_id: Annotated[str | None, Query()] = None,
    topic_id: Annotated[str | None, Query()] = None,
    period: Annotated[Literal["7d", "30d", "90d", "all"], Query()] = "all",
) -> ApiResponse[dict[str, Any]]:
    data = await _svc(repo, settings).get_course_analytics_dashboard(
        actor_id=actor.user_id,
        course_id=course_id,
        subject_id=subject_id,
        topic_id=topic_id,
        period=period,
    )
    return ApiResponse(ok=True, data=data, error=None)


@router.post("/courses/{course_id}/recompute", response_model=ApiResponse[dict[str, Any]])
async def recompute_course_analytics(
    course_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ApiResponse[dict[str, Any]]:
    summary = await _svc(repo, settings).recompute_course_clusters_and_interventions(
        actor_id=actor.user_id,
        course_id=course_id,
    )
    return ApiResponse(ok=True, data=summary, error=None)


@router.patch("/interventions/{intervention_id}", response_model=ApiResponse[dict[str, Any]])
async def update_intervention_status(
    intervention_id: str,
    payload: UpdateFacultyInterventionStatusRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ApiResponse[dict[str, Any]]:
    updated = await _svc(repo, settings).update_intervention_status(
        actor_id=actor.user_id,
        intervention_id=intervention_id,
        status=payload.status,
    )
    return ApiResponse(ok=True, data=updated, error=None)


@router.patch("/institutions/{institution_id}/settings", response_model=ApiResponse[dict[str, Any]])
async def update_institution_analytics_settings(
    institution_id: str,
    payload: UpdateInstitutionAnalyticsSettingsRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ApiResponse[dict[str, Any]]:
    updated = await _svc(repo, settings).update_institution_analytics_settings(
        actor_id=actor.user_id,
        institution_id=institution_id,
        min_cohort_size=payload.analytics_min_cohort_size,
    )
    return ApiResponse(ok=True, data=updated, error=None)
