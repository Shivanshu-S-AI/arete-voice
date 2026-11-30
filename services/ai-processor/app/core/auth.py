from collections.abc import Callable
from typing import Annotated

import httpx
import jwt
from fastapi import Depends, Header, HTTPException, status
from pydantic import BaseModel

from app.core.config import Settings, get_settings

VALID_ROLES = {"institution_admin", "faculty", "student"}


class AuthenticatedActor(BaseModel):
    user_id: str
    email: str | None = None
    full_name: str | None = None
    institution_id: str | None = None
    role: str | None = None


def _extract_bearer_token(authorization: str | None) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or malformed Authorization Bearer token",
        )
    token = authorization[len("Bearer ") :].strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Empty Authorization Bearer token",
        )
    return token


def _actor_from_jwt_payload(payload: dict) -> AuthenticatedActor:
    app_meta = payload.get("app_metadata") or {}
    user_meta = payload.get("user_metadata") or {}
    role = app_meta.get("role") or user_meta.get("role")
    if role not in VALID_ROLES:
        role = None
    return AuthenticatedActor(
        user_id=str(payload.get("sub", "")),
        email=payload.get("email"),
        full_name=user_meta.get("full_name"),
        institution_id=app_meta.get("institution_id") or user_meta.get("institution_id"),
        role=role,
    )


async def get_current_actor(
    settings: Annotated[Settings, Depends(get_settings)],
    authorization: str | None = Header(default=None),
) -> AuthenticatedActor:
    """Validate Supabase (or local dev HS256) JWT and return caller identity."""
    token = _extract_bearer_token(authorization)

    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Malformed JWT header: {exc}",
        ) from exc

    token_alg = str(header.get("alg") or "")

    # 1. Local HS256 verification when token uses HS256 and SUPABASE_JWT_SECRET is configured
    if settings.supabase_jwt_secret and token_alg == "HS256":
        try:
            payload = jwt.decode(
                token,
                settings.supabase_jwt_secret,
                algorithms=["HS256"],
                options={"verify_aud": False},
            )
        except jwt.PyJWTError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Invalid JWT: {exc}",
            ) from exc
        return _actor_from_jwt_payload(payload)

    # 2. Supabase Auth introspection (supports ES256/RS256 JWKS and live session checks)
    if settings.supabase_configured:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(
                f"{settings.supabase_url.rstrip('/')}/auth/v1/user",
                headers={
                    "Authorization": f"Bearer {token}",
                    "apikey": settings.supabase_anon_key,
                },
            )
        if resp.status_code != 200:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Supabase rejected caller token",
            )
        user_data = resp.json()
        app_meta = user_data.get("app_metadata") or {}
        user_meta = user_data.get("user_metadata") or {}
        role = app_meta.get("role") if app_meta.get("role") in VALID_ROLES else None
        return AuthenticatedActor(
            user_id=str(user_data.get("id", "")),
            email=user_data.get("email"),
            full_name=user_meta.get("full_name"),
            institution_id=app_meta.get("institution_id"),
            role=role,
        )

    # 3. Local dev HS256 fallback when Supabase is unconfigured in development
    if settings.local_dev_fallback_active:
        try:
            payload = jwt.decode(
                token,
                settings.dev_jwt_secret,
                algorithms=["HS256"],
                options={"verify_aud": False},
            )
        except jwt.PyJWTError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Invalid dev JWT: {exc}",
            ) from exc
        return _actor_from_jwt_payload(payload)

    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="Authentication verification unavailable: configure SUPABASE_JWT_SECRET or SUPABASE_URL",
    )


def require_roles(*allowed_roles: str) -> Callable[..., object]:
    """Role guard dependency enforcing institutional RBAC."""

    async def _guard(
        actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    ) -> AuthenticatedActor:
        if actor.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{actor.role}' is not permitted; required one of {sorted(allowed_roles)}",
            )
        return actor

    return _guard
