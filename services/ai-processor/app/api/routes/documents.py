import hashlib
import os
from typing import Annotated, Any
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status

from app.core.auth import AuthenticatedActor, get_current_actor
from app.core.config import Settings, get_settings
from app.core.deps import get_repo, get_worker
from app.schemas.contracts import ApiResponse, EnqueueDocumentIngestionRequest
from app.services.extractors import (
    STUDENT_SUPPLEMENTARY_EXTENSIONS,
    DocumentValidationError,
    validate_upload_metadata,
)
from app.services.repository import AreteRepository
from app.services.worker import IngestionWorker

router = APIRouter(prefix="/documents", tags=["documents"])

_CANONICAL_MIME_BY_EXT = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
}


async def _can_read_document(repo: AreteRepository, user_id: str, doc: dict[str, Any]) -> bool:
    if await repo.can_manage_course(user_id, doc["courseId"]):
        return True
    if not await repo.can_access_course(user_id, doc["courseId"]):
        return False
    if doc["scope"] == "institutional":
        return doc["status"] == "published"
    if doc["scope"] == "student_supplementary":
        return doc["uploadedBy"] == user_id
    return False


@router.post("/upload", response_model=ApiResponse[dict[str, Any]], status_code=201)
async def upload_document(
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    settings: Annotated[Settings, Depends(get_settings)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    worker: Annotated[IngestionWorker, Depends(get_worker)],
    file: Annotated[UploadFile, File()],
    course_id: Annotated[str, Form()],
    title: Annotated[str | None, Form()] = None,
    subject_id: Annotated[str | None, Form()] = None,
    topic_id: Annotated[str | None, Form()] = None,
    batch_id: Annotated[str | None, Form()] = None,
    scope: Annotated[str, Form()] = "institutional",
) -> ApiResponse[dict[str, Any]]:
    if scope not in {"institutional", "student_supplementary"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid document scope.",
        )

    if scope == "institutional":
        if not await repo.can_manage_course(actor.user_id, course_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Caller is not authorized to upload institutional documents for this course.",
            )
    else:
        if not await repo.can_access_course(actor.user_id, course_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Enrol in this published course before uploading supplementary study materials.",
            )

    course = await repo.get_course(course_id)
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found.")

    filename = os.path.basename(file.filename or "untitled")
    raw_bytes = await file.read()

    max_mb = settings.max_upload_mb if scope == "institutional" else min(settings.max_upload_mb, 25)
    allowed_exts = None if scope == "institutional" else STUDENT_SUPPLEMENTARY_EXTENSIONS

    try:
        ext = validate_upload_metadata(
            filename=filename,
            mime_type=file.content_type,
            size_bytes=len(raw_bytes),
            max_upload_mb=max_mb,
            allowed_extensions=allowed_exts,
        )
    except DocumentValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    sha256_hash = hashlib.sha256(raw_bytes).hexdigest()
    duplicate = await repo.find_duplicate_document(
        course_id,
        sha256_hash,
        scope,
        uploaded_by=actor.user_id if scope == "student_supplementary" else None,
    )
    if duplicate:
        return ApiResponse(
            ok=True,
            data={
                "document": duplicate,
                "job": None,
                "duplicateOfDocumentId": duplicate["id"],
            },
            error=None,
        )

    await repo.ensure_profile(actor.user_id, actor.email or "", actor.full_name)
    doc_id = str(uuid4())
    safe_name = "".join(c if c.isalnum() or c in "._-" else "_" for c in filename)
    if scope == "institutional":
        bucket = "academic-documents"
        storage_path = f"{course['institutionId']}/{course_id}/institutional/{doc_id}/{safe_name}"
    else:
        bucket = "student-documents"
        storage_path = f"{course['institutionId']}/{course_id}/students/{actor.user_id}/{doc_id}/{safe_name}"

    normalized_batch_id: str | None = None
    if batch_id and batch_id.strip():
        raw_batch = batch_id.strip()
        try:
            normalized_batch_id = str(UUID(raw_batch))
        except ValueError:
            normalized_batch_id = str(uuid5(NAMESPACE_URL, f"arete-batch:{raw_batch}"))

    raw_mime = (file.content_type or "").split(";")[0].strip().lower()
    canonical_mime = (
        _CANONICAL_MIME_BY_EXT.get(ext, "application/octet-stream")
        if raw_mime in {"", "image/jpg", "application/octet-stream"}
        else raw_mime
    )

    doc, job = await repo.create_document_and_job(
        {
            "id": doc_id,
            "institution_id": course["institutionId"],
            "course_id": course_id,
            "subject_id": subject_id or None,
            "topic_id": topic_id or None,
            "uploaded_by": actor.user_id,
            "scope": scope,
            "title": (title or os.path.splitext(filename)[0]).strip() or filename,
            "original_filename": filename,
            "mime_type": canonical_mime,
            "file_size_bytes": len(raw_bytes),
            "sha256_hash": sha256_hash,
            "storage_bucket": bucket,
            "storage_path": storage_path,
            "batch_id": normalized_batch_id,
        },
        raw_bytes,
    )
    worker.wake()
    if os.getenv("VERCEL"):
        await worker.process_one()

    return ApiResponse(
        ok=True,
        data={
            "document": doc,
            "job": job,
            "duplicateOfDocumentId": None,
        },
        error=None,
    )


@router.post("/ingest", response_model=ApiResponse[dict[str, Any]], status_code=202)
async def enqueue_ingestion(
    payload: EnqueueDocumentIngestionRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    worker: Annotated[IngestionWorker, Depends(get_worker)],
) -> ApiResponse[dict[str, Any]]:
    if not await repo.can_manage_course(actor.user_id, payload.course_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Institutional document ingestion requires authorized course faculty or admin access.",
        )

    job = await repo.enqueue_existing_document(payload.document_id, force_ocr=payload.force_ocr)
    worker.wake()
    if os.getenv("VERCEL"):
        await worker.process_one()
    return ApiResponse(
        ok=True,
        data={
            "jobId": job["id"],
            "documentId": payload.document_id,
            "status": job["status"],
        },
        error=None,
    )


@router.get("/{document_id}", response_model=ApiResponse[dict[str, Any]])
async def get_document_detail(
    document_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    detail = await repo.get_document_detail(document_id)
    if not detail or not detail.get("document"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    doc = detail["document"]
    if not await _can_read_document(repo, actor.user_id, doc):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Caller is not authorized to view this document.",
        )

    return ApiResponse(ok=True, data=detail, error=None)


@router.get("/{document_id}/access", response_model=ApiResponse[dict[str, Any]])
async def get_document_signed_access(
    document_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    detail = await repo.get_document_detail(document_id)
    if not detail or not detail.get("document"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    doc = detail["document"]
    if not await _can_read_document(repo, actor.user_id, doc):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Caller is not authorized to access this document.",
        )

    signed_url = await repo.create_signed_storage_url(
        doc["storageBucket"], doc["storagePath"], expires_in=120
    )
    return ApiResponse(
        ok=True,
        data={
            "document": doc,
            "accessUrl": signed_url or f"/api/v1/documents/{document_id}/file",
            "expiresInSeconds": 120 if signed_url else None,
            "pages": detail.get("pages", []),
        },
        error=None,
    )


@router.get("/{document_id}/file")
async def download_private_document_file(
    document_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> Response:
    detail = await repo.get_document_detail(document_id)
    if not detail or not detail.get("document"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    doc = detail["document"]
    if not await _can_read_document(repo, actor.user_id, doc):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Caller is not authorized to access this private document.",
        )

    content = await repo.download_document_bytes(doc["storageBucket"], doc["storagePath"])
    return Response(
        content=content,
        media_type=doc["mimeType"],
        headers={"Content-Disposition": f'inline; filename="{doc["originalFilename"]}"'},
    )


@router.post("/{document_id}/retry", response_model=ApiResponse[dict[str, Any]], status_code=202)
async def retry_document_ingestion(
    document_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    worker: Annotated[IngestionWorker, Depends(get_worker)],
) -> ApiResponse[dict[str, Any]]:
    detail = await repo.get_document_detail(document_id)
    if not detail or not detail.get("document"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    doc = detail["document"]
    can_retry = await repo.can_manage_course(actor.user_id, doc["courseId"]) or (
        doc["scope"] == "student_supplementary"
        and doc["uploadedBy"] == actor.user_id
        and await repo.can_access_course(actor.user_id, doc["courseId"])
    )
    if not can_retry:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Caller is not authorized to retry ingestion for this document.",
        )

    job = await repo.enqueue_existing_document(document_id)
    worker.wake()
    if os.getenv("VERCEL"):
        await worker.process_one()
    return ApiResponse(
        ok=True,
        data={"jobId": job["id"], "documentId": document_id, "status": job["status"]},
        error=None,
    )


@router.delete("/{document_id}", response_model=ApiResponse[dict[str, Any]])
async def delete_supplementary_document(
    document_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    detail = await repo.get_document_detail(document_id)
    if not detail or not detail.get("document"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    doc = detail["document"]
    if doc["scope"] != "student_supplementary" or doc["uploadedBy"] != actor.user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Students may delete only their own supplementary documents.",
        )

    await repo.delete_document(document_id)
    return ApiResponse(ok=True, data={"deletedId": document_id}, error=None)
