from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.auth import AuthenticatedActor, get_current_actor
from app.core.deps import get_repo
from app.schemas.contracts import (
    ApiResponse,
    ReviewDecisionRequest,
    UpdateCurriculumDraftRequest,
)
from app.services.repository import AreteRepository

router = APIRouter(prefix="/curriculum", tags=["curriculum"])


async def _require_draft_access(
    draft_id: str, actor: AuthenticatedActor, repo: AreteRepository
) -> dict[str, Any]:
    draft = await repo.get_draft(draft_id)
    if not draft:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Curriculum draft not found.")
    if not await repo.can_manage_course(actor.user_id, draft["courseId"]):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Caller is not authorized to review or publish this curriculum draft.",
        )
    return draft


@router.put("/drafts/{draft_id}", response_model=ApiResponse[dict[str, Any]])
async def update_curriculum_draft(
    draft_id: str,
    payload: UpdateCurriculumDraftRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    await _require_draft_access(draft_id, actor, repo)
    updated = await repo.update_draft_edits(
        draft_id=draft_id,
        edited_payload=payload.edited_payload,
        review_notes=payload.review_notes,
        actor_id=actor.user_id,
    )
    return ApiResponse(ok=True, data=updated, error=None)


@router.post("/drafts/{draft_id}/approve", response_model=ApiResponse[dict[str, Any]])
async def approve_curriculum_draft(
    draft_id: str,
    payload: ReviewDecisionRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    await _require_draft_access(draft_id, actor, repo)
    updated = await repo.set_draft_review_decision(
        draft_id=draft_id,
        status="approved",
        action="approved",
        notes=payload.notes,
        actor_id=actor.user_id,
    )
    return ApiResponse(ok=True, data=updated, error=None)


@router.post("/drafts/{draft_id}/reject", response_model=ApiResponse[dict[str, Any]])
async def reject_curriculum_draft(
    draft_id: str,
    payload: ReviewDecisionRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    await _require_draft_access(draft_id, actor, repo)
    updated = await repo.set_draft_review_decision(
        draft_id=draft_id,
        status="draft",
        action="rejected",
        notes=payload.notes,
        actor_id=actor.user_id,
    )
    return ApiResponse(ok=True, data=updated, error=None)


@router.post("/drafts/{draft_id}/publish", response_model=ApiResponse[dict[str, Any]])
async def publish_curriculum_draft(
    draft_id: str,
    payload: ReviewDecisionRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    await _require_draft_access(draft_id, actor, repo)
    published = await repo.publish_draft(
        draft_id=draft_id,
        actor_id=actor.user_id,
        notes=payload.notes,
    )
    return ApiResponse(ok=True, data=published, error=None)
