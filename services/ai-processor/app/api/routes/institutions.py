from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.auth import AuthenticatedActor, get_current_actor
from app.core.deps import get_repo
from app.schemas.contracts import (
    ApiResponse,
    CreateChapterRequest,
    CreateCourseRequest,
    CreateInstitutionRequest,
    CreateProgrammeRequest,
    CreateSubjectRequest,
    CreateTopicRequest,
)
from app.services.repository import AreteRepository

router = APIRouter(tags=["institutions"])


@router.get("/workspace", response_model=ApiResponse[dict[str, Any]])
async def get_workspace(
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    institution_id: str | None = None,
) -> ApiResponse[dict[str, Any]]:
    institutions = await repo.list_user_institutions(actor.user_id)
    active_inst = None
    if institutions:
        if institution_id:
            active_inst = next((i for i in institutions if i["id"] == institution_id), None)
            if active_inst is None:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Caller is not a member of the requested institution.",
                )
        else:
            active_inst = institutions[0]

    programmes = await repo.list_programmes(active_inst["id"]) if active_inst else []
    courses = await repo.list_courses([active_inst["id"]]) if active_inst else []

    return ApiResponse(
        ok=True,
        data={
            "institutions": institutions,
            "activeInstitution": active_inst,
            "programmes": programmes,
            "courses": courses,
        },
        error=None,
    )


@router.post("/institutions", response_model=ApiResponse[dict[str, Any]], status_code=201)
async def create_institution(
    payload: CreateInstitutionRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    inst = await repo.create_institution(
        user_id=actor.user_id,
        email=actor.email or f"{actor.user_id}@arete.local",
        full_name=actor.full_name,
        name=payload.name,
        slug=payload.slug,
        code=payload.code,
        domain=payload.domain,
        role=actor.role if actor.role in {"institution_admin", "faculty"} else "institution_admin",
    )
    return ApiResponse(ok=True, data=inst, error=None)


@router.post("/programmes", response_model=ApiResponse[dict[str, Any]], status_code=201)
async def create_programme(
    payload: CreateProgrammeRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    allowed = await repo.is_institution_member(
        actor.user_id, payload.institution_id, {"institution_admin", "faculty"}
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only institution_admin or faculty members of this institution can create programmes.",
        )
    prog = await repo.create_programme(
        {
            "institution_id": payload.institution_id,
            "code": payload.code,
            "title": payload.title,
            "description": payload.description,
            "degree_level": payload.degree_level,
        }
    )
    return ApiResponse(ok=True, data=prog, error=None)


@router.post("/courses", response_model=ApiResponse[dict[str, Any]], status_code=201)
async def create_course(
    payload: CreateCourseRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    allowed = await repo.is_institution_member(
        actor.user_id, payload.institution_id, {"institution_admin", "faculty"}
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only institution_admin or faculty members of this institution can create courses.",
        )
    await repo.ensure_profile(actor.user_id, actor.email or "", actor.full_name)
    course = await repo.create_course(
        {
            "institution_id": payload.institution_id,
            "programme_id": payload.programme_id,
            "code": payload.code,
            "title": payload.title,
            "description": payload.description,
            "academic_term": payload.academic_term,
            "created_by": actor.user_id,
        }
    )
    return ApiResponse(ok=True, data=course, error=None)


@router.get("/courses/{course_id}/curriculum", response_model=ApiResponse[dict[str, Any]])
async def get_course_curriculum(
    course_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    if not await repo.can_manage_course(actor.user_id, course_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Caller is not authorized to manage this course.",
        )
    snapshot = await repo.get_course_curriculum_snapshot(course_id)
    return ApiResponse(ok=True, data=snapshot, error=None)


@router.post("/subjects", response_model=ApiResponse[dict[str, Any]], status_code=201)
async def create_subject(
    payload: CreateSubjectRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    if not await repo.can_manage_course(actor.user_id, payload.course_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Course permission denied.")
    subj = await repo.create_subject(
        {
            "course_id": payload.course_id,
            "title": payload.title,
            "description": payload.description,
            "sort_order": payload.sort_order,
        }
    )
    return ApiResponse(ok=True, data=subj, error=None)


@router.post("/chapters", response_model=ApiResponse[dict[str, Any]], status_code=201)
async def create_chapter(
    payload: CreateChapterRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    if not await repo.can_manage_course(actor.user_id, payload.course_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Course permission denied.")
    chapter = await repo.create_chapter(
        {
            "subject_id": payload.subject_id,
            "course_id": payload.course_id,
            "title": payload.title,
            "description": payload.description,
            "sort_order": payload.sort_order,
        }
    )
    return ApiResponse(ok=True, data=chapter, error=None)


@router.post("/topics", response_model=ApiResponse[dict[str, Any]], status_code=201)
async def create_topic(
    payload: CreateTopicRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    if not await repo.can_manage_course(actor.user_id, payload.course_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Course permission denied.")
    topic = await repo.create_topic(
        {
            "subject_id": payload.subject_id,
            "chapter_id": payload.chapter_id,
            "course_id": payload.course_id,
            "title": payload.title,
            "summary": payload.summary,
            "estimated_minutes": payload.estimated_minutes,
            "sort_order": payload.sort_order,
        }
    )
    return ApiResponse(ok=True, data=topic, error=None)
