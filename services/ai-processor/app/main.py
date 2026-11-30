import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import (
    analytics,
    auth,
    curriculum,
    dev_auth,
    documents,
    health,
    institutions,
    student,
    voice,
)
from app.core.config import Settings, get_settings
from app.schemas.contracts import ApiError, ApiResponse
from app.services.repository import RepositoryError, create_repository
from app.services.worker import IngestionWorker


def create_app(custom_settings: Settings | None = None) -> FastAPI:
    settings = custom_settings or get_settings()
    repo = create_repository(settings)
    worker = IngestionWorker(settings, repo)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        await worker.start()
        try:
            yield
        finally:
            await worker.stop()

    app = FastAPI(
        title="Arete AI & Document Processor",
        version=settings.version,
        description="Server-side document ingestion, OCR, pgvector retrieval, Sarvam speech proxy, and diagnostic reasoning API.",
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.repo = repo
    app.state.worker = worker
    if custom_settings is not None:
        app.dependency_overrides[get_settings] = lambda: custom_settings

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins_list,
        allow_origin_regex=r"^https?://.*" if settings.ai_processor_cors_allow_any_origin else None,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(HTTPException)
    async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
        code_map = {
            400: "BAD_REQUEST",
            401: "UNAUTHORIZED",
            403: "FORBIDDEN",
            404: "NOT_FOUND",
            409: "CONFLICT",
            422: "VALIDATION_ERROR",
            501: "PHASE_NOT_IMPLEMENTED",
            503: "SERVICE_UNAVAILABLE",
        }
        payload = ApiResponse[None](
            ok=False,
            data=None,
            error=ApiError(
                code=code_map.get(exc.status_code, "HTTP_ERROR"),
                message=str(exc.detail),
            ),
        )
        return JSONResponse(status_code=exc.status_code, content=payload.model_dump(by_alias=True))

    @app.exception_handler(RepositoryError)
    async def repo_exception_handler(_request: Request, exc: RepositoryError) -> JSONResponse:
        payload = ApiResponse[None](
            ok=False,
            data=None,
            error=ApiError(code=exc.code, message=str(exc)),
        )
        return JSONResponse(status_code=exc.status_code, content=payload.model_dump(by_alias=True))

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
        first_err = exc.errors()[0] if exc.errors() else {}
        loc = ".".join(str(part) for part in (first_err.get("loc") or []) if part != "body")
        msg = first_err.get("msg") or "Invalid request payload."
        detail = f"{loc}: {msg}" if loc else msg
        payload = ApiResponse[None](
            ok=False,
            data=None,
            error=ApiError(code="VALIDATION_ERROR", message=detail),
        )
        return JSONResponse(status_code=422, content=payload.model_dump(by_alias=True))

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
        logging.getLogger("arete.api").exception("Unhandled API exception: %s", type(exc).__name__)
        payload = ApiResponse[None](
            ok=False,
            data=None,
            error=ApiError(
                code="INTERNAL_SERVER_ERROR",
                message="An unexpected server error occurred. Please retry shortly.",
            ),
        )
        return JSONResponse(status_code=500, content=payload.model_dump(by_alias=True))

    app.include_router(health.router, prefix="/api/v1")
    app.include_router(auth.router, prefix="/api/v1")
    app.include_router(dev_auth.router, prefix="/api/v1")
    app.include_router(institutions.router, prefix="/api/v1")
    app.include_router(documents.router, prefix="/api/v1")
    app.include_router(curriculum.router, prefix="/api/v1")
    app.include_router(student.router, prefix="/api/v1")
    app.include_router(voice.router, prefix="/api/v1")
    app.include_router(analytics.router, prefix="/api/v1")

    return app


app = create_app()
