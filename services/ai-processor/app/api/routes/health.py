import shutil
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.config import Settings, get_settings
from app.schemas.contracts import (
    ApiResponse,
    ServiceCapabilities,
    ServiceHealthResponse,
)

router = APIRouter(tags=["health"])


def _check_import(module_name: str) -> bool:
    try:
        __import__(module_name)
        return True
    except ImportError:
        return False


def _check_tesseract() -> bool:
    return shutil.which("tesseract") is not None


@router.get("/health", response_model=ApiResponse[ServiceHealthResponse])
async def get_health(
    settings: Annotated[Settings, Depends(get_settings)],
) -> ApiResponse[ServiceHealthResponse]:
    pymupdf_ok = _check_import("pymupdf")
    docx_ok = _check_import("docx")
    pptx_ok = _check_import("pptx")
    tesseract_ok = _check_tesseract()

    payload = ServiceHealthResponse(
        service=settings.service_name,
        status="healthy" if pymupdf_ok else "degraded",
        phase="phase-6",
        version=settings.version,
        timestamp=datetime.now(UTC).isoformat(),
        capabilities=ServiceCapabilities(
            supabase_configured=settings.supabase_configured,
            sarvam_configured=settings.sarvam_configured,
            llm_configured=settings.llm_configured,
            embedding_configured=settings.embedding_configured,
            ocr_engine=settings.ocr_engine,
            dev_auth_fallback=settings.dev_auth_fallback,
            local_dev_fallback_active=settings.local_dev_fallback_active,
            pymupdf_available=pymupdf_ok,
            tesseract_available=tesseract_ok,
            docx_available=docx_ok,
            pptx_available=pptx_ok,
        ),
    )
    return ApiResponse(ok=True, data=payload, error=None)
