from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.auth import AuthenticatedActor, get_current_actor
from app.schemas.contracts import ApiResponse, AuthenticatedActorResponse

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/me", response_model=ApiResponse[AuthenticatedActorResponse])
async def get_me(
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
) -> ApiResponse[AuthenticatedActorResponse]:
    return ApiResponse(
        ok=True,
        data=AuthenticatedActorResponse(
            user_id=actor.user_id,
            email=actor.email,
            institution_id=actor.institution_id,
            role=actor.role,
        ),
        error=None,
    )
