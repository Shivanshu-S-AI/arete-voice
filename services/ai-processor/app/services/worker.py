import asyncio
import logging
import os
from uuid import uuid4

from app.core.config import Settings
from app.services.chunking import chunk_extracted_pages
from app.services.embeddings import EmbeddingService
from app.services.extractors import ExtractionError, extract_document_content
from app.services.repository import AreteRepository, RepositoryError
from app.services.structurer import CurriculumStructurer, StructurerError

logger = logging.getLogger("arete.worker")


class IngestionWorker:
    """Persistent asynchronous job runner with startup recovery and idempotent document processing."""

    def __init__(self, settings: Settings, repo: AreteRepository) -> None:
        self.settings = settings
        self.repo = repo
        self.embeddings = EmbeddingService(settings)
        self.structurer = CurriculumStructurer(settings)
        self.worker_id = f"worker-{uuid4().hex[:8]}"
        self._wake_event = asyncio.Event()
        self._stop_event = asyncio.Event()
        self._task: asyncio.Task[None] | None = None

    def wake(self) -> None:
        self._wake_event.set()

    async def start(self) -> None:
        if os.getenv("VERCEL"):
            return
        if self._task is not None:
            return
        recovered = await self.repo.requeue_interrupted_jobs()
        if recovered:
            logger.info("Recovered %d interrupted ingestion job(s) on startup.", recovered)
        self._stop_event.clear()
        self._task = asyncio.create_task(self._run_loop())

    async def stop(self) -> None:
        self._stop_event.set()
        self._wake_event.set()
        if self._task is not None:
            await self._task
            self._task = None

    async def _run_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                processed = await self.process_one()
                if processed:
                    continue
            except Exception:
                logger.exception("Unexpected worker loop error")

            try:
                await asyncio.wait_for(self._wake_event.wait(), timeout=2.0)
            except TimeoutError:
                pass
            finally:
                self._wake_event.clear()

    async def process_one(self) -> bool:
        job = await self.repo.claim_next_queued_job(self.worker_id)
        if not job:
            return False

        document_id = job["documentId"]
        job_id = job["id"]

        try:
            detail = await self.repo.get_document_detail(document_id)
            if not detail or not detail.get("document"):
                raise ExtractionError("Document record not found for ingestion job.", code="NOT_FOUND")
            doc = detail["document"]

            raw_bytes = await self.repo.download_document_bytes(
                doc["storageBucket"], doc["storagePath"]
            )
            force_ocr = bool((doc.get("extractionMetadata") or {}).get("forceOcr", False))

            # Run CPU-bound PyMuPDF/DOCX/PPTX extraction in worker thread
            extraction = await asyncio.to_thread(
                extract_document_content,
                raw_bytes,
                doc["originalFilename"],
                self.settings.ocr_engine,
                force_ocr,
            )

            if extraction.ocr_used:
                await self.repo.update_document_and_job_status(
                    document_id, job_id, "ocr_processing", ocr_used=True
                )

            await self.repo.replace_document_pages(document_id, extraction.pages)

            chunks = chunk_extracted_pages(extraction.pages)
            vectors = await self.embeddings.embed_texts([c.content for c in chunks])
            await self.repo.replace_document_chunks(doc, chunks, vectors)

            await self.repo.update_document_and_job_status(
                document_id,
                job_id,
                "structuring",
                page_count=extraction.page_count,
                ocr_used=extraction.ocr_used,
                extraction_metadata={
                    **extraction.metadata,
                    "warnings": extraction.warnings,
                    "chunkCount": len(chunks),
                    "embeddingsGenerated": any(v is not None for v in vectors),
                },
            )

            if doc["scope"] == "institutional":
                structured = await self.structurer.structure(doc["title"], extraction.pages)
                await self.repo.upsert_curriculum_draft(
                    document=doc,
                    job_id=job_id,
                    ai_provider=structured.ai_provider,
                    ai_model=structured.ai_model,
                    is_fallback=structured.is_fallback,
                    payload=structured.payload,
                    actor_id=doc["uploadedBy"],
                )

            await self.repo.update_document_and_job_status(
                document_id,
                job_id,
                "ready_for_review",
                page_count=extraction.page_count,
                ocr_used=extraction.ocr_used,
                finished=True,
            )
            return True

        except (ExtractionError, StructurerError, RepositoryError, OSError, RuntimeError, ValueError) as exc:
            logger.warning("Ingestion job %s failed for doc %s: %s", job_id, document_id, exc)
            await self.repo.update_document_and_job_status(
                document_id,
                job_id,
                "failed",
                error_message=str(exc),
                finished=True,
            )
            return True
