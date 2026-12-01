from datetime import UTC, datetime, timedelta
from typing import Annotated

import jwt
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field

from app.core.config import Settings, get_settings
from app.core.deps import get_repo
from app.schemas.contracts import ApiResponse
from app.services.repository import AreteRepository

router = APIRouter(prefix="/dev-auth", tags=["dev-auth"])

DEV_PERSONAS = {
    "faculty-a": {
        "user_id": "11111111-1111-4111-8111-111111111111",
        "email": "faculty.alpha@arete.local",
        "full_name": "Dr. Asha Verma",
        "role": "faculty",
    },
    "faculty-b": {
        "user_id": "22222222-2222-4222-8222-222222222222",
        "email": "faculty.beta@arete.local",
        "full_name": "Prof. Rohan Nair",
        "role": "faculty",
    },
    "admin-a": {
        "user_id": "33333333-3333-4333-8333-333333333333",
        "email": "admin.alpha@arete.local",
        "full_name": "Dean Meera Iyer",
        "role": "institution_admin",
    },
    "student-a": {
        "user_id": "44444444-4444-4444-8444-444444444444",
        "email": "student@arete.local",
        "full_name": "Aarav Sharma",
        "role": "student",
    },
}


class DevTokenRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    persona: str = "faculty-a"
    seed_demo: bool = Field(default=False, alias="seedDemo")


@router.post("/token", response_model=ApiResponse[dict[str, str]])
async def issue_dev_token(
    payload: DevTokenRequest,
    settings: Annotated[Settings, Depends(get_settings)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, str]]:
    if not settings.local_dev_fallback_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dev auth endpoint is disabled when Supabase is configured or outside development.",
        )

    persona = DEV_PERSONAS.get(payload.persona)
    if not persona:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown dev persona '{payload.persona}'. Choose from {sorted(DEV_PERSONAS)}.",
        )

    await repo.ensure_profile(persona["user_id"], persona["email"], persona["full_name"])
    if payload.seed_demo:
        await repo.seed_local_demo_curriculum_if_empty()
    insts = await repo.list_user_institutions(persona["user_id"])
    inst_id = insts[0]["id"] if insts else None
    exp = datetime.now(UTC) + timedelta(hours=12)
    app_meta: dict[str, str] = {"role": persona["role"]}
    if inst_id:
        app_meta["institution_id"] = str(inst_id)
    token = jwt.encode(
        {
            "sub": persona["user_id"],
            "email": persona["email"],
            "app_metadata": app_meta,
            "user_metadata": {"full_name": persona["full_name"]},
            "exp": exp,
        },
        settings.dev_jwt_secret,
        algorithm="HS256",
    )
    return ApiResponse(
        ok=True,
        data={
            "accessToken": token,
            "userId": persona["user_id"],
            "email": persona["email"],
            "fullName": persona["full_name"],
            "role": persona["role"],
        },
        error=None,
    )
