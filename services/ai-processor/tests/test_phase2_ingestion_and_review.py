from __future__ import annotations

import asyncio
import io
import shutil
import time
from pathlib import Path

import httpx
import pymupdf
import pytest
from docx import Document as DocxDocument
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation

from app.core.config import Settings
from app.main import create_app
from app.services.extractors import ExtractedPage
from app.services.structurer import CurriculumStructurer, StructurerError


def _make_local_app(tmp_path: Path, **overrides: object):
    settings = Settings(
        ai_processor_env="development",
        supabase_url="",
        supabase_anon_key="",
        supabase_service_role_key="",
        supabase_jwt_secret="",
        dev_local_fallback=True,
        dev_local_data_dir=str(tmp_path / "devdata"),
        max_upload_mb=int(overrides.get("max_upload_mb", 50)),
    )
    return create_app(settings)


def _issue_persona_token(client: TestClient, persona: str) -> str:
    res = client.post("/api/v1/dev-auth/token", json={"persona": persona})
    assert res.status_code == 200
    return res.json()["data"]["accessToken"]


def _build_pdf_bytes(pages_text: list[str]) -> bytes:
    doc = pymupdf.open()
    for text in pages_text:
        page = doc.new_page()
        page.insert_text((72, 72), text, fontsize=12)
    raw = doc.tobytes()
    doc.close()
    return raw


def _build_scanned_blank_pdf_bytes() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.draw_rect(pymupdf.Rect(50, 50, 200, 200), color=(0, 0, 0))
    raw = doc.tobytes()
    doc.close()
    return raw


def _build_scanned_text_image_pdf_bytes(text: str) -> bytes:
    img = Image.new("RGB", (1000, 300), "white")
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=36)
    draw.text((40, 100), text, fill="black", font=font)
    img_buf = io.BytesIO()
    img.save(img_buf, format="PNG")
    doc = pymupdf.open()
    page = doc.new_page(width=600, height=200)
    page.insert_image(pymupdf.Rect(20, 20, 580, 180), stream=img_buf.getvalue())
    raw = doc.tobytes()
    doc.close()
    return raw


def _build_docx_bytes() -> bytes:
    doc = DocxDocument()
    doc.add_heading("Newtonian Mechanics", level=1)
    doc.add_paragraph("Force equals mass times acceleration across inertial reference frames.")
    doc.add_heading("Conservation of Momentum", level=1)
    doc.add_paragraph("Total momentum remains constant in an isolated physical system.")
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _build_pptx_bytes() -> bytes:
    prs = Presentation()
    slide1 = prs.slides.add_slide(prs.slide_layouts[1])
    slide1.shapes.title.text = "Thermodynamics Laws"
    slide1.placeholders[1].text = "First law establishes conservation of internal energy."
    notes = slide1.notes_slide.notes_text_frame
    notes.text = "Emphasize work-energy sign conventions."
    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue()


def _wait_for_doc_terminal_status(
    client: TestClient, token: str, doc_id: str, timeout_s: float = 10.0
) -> dict:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        res = client.get(
            f"/api/v1/documents/{doc_id}",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 200
        detail = res.json()["data"]
        status = detail["document"]["status"]
        if status in {"ready_for_review", "published", "failed"}:
            return detail
        time.sleep(0.1)
    raise AssertionError(f"Document {doc_id} did not reach terminal status within {timeout_s}s")


def test_full_institution_upload_review_publish_and_cross_tenant_isolation(tmp_path: Path) -> None:
    app = _make_local_app(tmp_path)
    with TestClient(app) as client:
        fac_a = _issue_persona_token(client, "faculty-a")
        fac_b = _issue_persona_token(client, "faculty-b")

        # 1. Create institution & course as Faculty A
        inst_res = client.post(
            "/api/v1/institutions",
            headers={"Authorization": f"Bearer {fac_a}"},
            json={"name": "Alpha University", "slug": "alpha-univ", "code": "ALPHA1"},
        )
        assert inst_res.status_code == 201
        inst_id = inst_res.json()["data"]["id"]

        prog_res = client.post(
            "/api/v1/programmes",
            headers={"Authorization": f"Bearer {fac_a}"},
            json={"institutionId": inst_id, "code": "BSCS", "title": "B.S. Computer Science"},
        )
        assert prog_res.status_code == 201
        prog_id = prog_res.json()["data"]["id"]

        course_res = client.post(
            "/api/v1/courses",
            headers={"Authorization": f"Bearer {fac_a}"},
            json={
                "institutionId": inst_id,
                "programmeId": prog_id,
                "code": "CS101",
                "title": "Algorithms & Graph Theory",
                "academicTerm": "Fall 2026",
            },
        )
        assert course_res.status_code == 201
        course_id = course_res.json()["data"]["id"]

        # 2. Upload text-based PDF
        pdf_bytes = _build_pdf_bytes(
            [
                "Graph Representations\nAdjacency lists store sparse graphs efficiently in memory and traversal time.",
                "Breadth First Search\nBFS explores vertices level by level using a FIFO queue to find shortest paths.",
            ]
        )
        up_res = client.post(
            "/api/v1/documents/upload",
            headers={"Authorization": f"Bearer {fac_a}"},
            data={"course_id": course_id, "title": "Graph Algorithms Notes"},
            files={"file": ("graphs.pdf", pdf_bytes, "application/pdf")},
        )
        assert up_res.status_code == 201
        doc_id = up_res.json()["data"]["document"]["id"]
        assert up_res.json()["data"]["duplicateOfDocumentId"] is None

        # 3. Duplicate upload check
        dup_res = client.post(
            "/api/v1/documents/upload",
            headers={"Authorization": f"Bearer {fac_a}"},
            data={"course_id": course_id, "title": "Graph Algorithms Copy"},
            files={"file": ("graphs-copy.pdf", pdf_bytes, "application/pdf")},
        )
        assert dup_res.status_code == 201
        assert dup_res.json()["data"]["duplicateOfDocumentId"] == doc_id

        # 4. Wait for background worker extraction & structuring
        detail = _wait_for_doc_terminal_status(client, fac_a, doc_id)
        assert detail["document"]["status"] == "ready_for_review"
        assert detail["document"]["pageCount"] == 2
        assert len(detail["pages"]) == 2
        assert detail["pages"][0]["pageNumber"] == 1
        assert "Adjacency lists" in detail["pages"][0]["extractedText"]
        assert detail["draft"]["status"] == "needs_review"
        assert detail["draft"]["isFallback"] is True

        draft_id = detail["draft"]["id"]
        payload = detail["draft"]["structuredPayload"]
        payload["subjects"][0]["chapters"][0]["topics"][0]["title"] = "Adjacency List & Matrix Representations"

        # 5. Cross-institution isolation: Faculty B must get 403 on every operation
        assert (
            client.get(
                f"/api/v1/courses/{course_id}/curriculum",
                headers={"Authorization": f"Bearer {fac_b}"},
            ).status_code
            == 403
        )
        assert (
            client.get(
                f"/api/v1/documents/{doc_id}",
                headers={"Authorization": f"Bearer {fac_b}"},
            ).status_code
            == 403
        )
        assert (
            client.get(
                f"/api/v1/documents/{doc_id}/file",
                headers={"Authorization": f"Bearer {fac_b}"},
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/v1/curriculum/drafts/{draft_id}/publish",
                headers={"Authorization": f"Bearer {fac_b}"},
                json={"notes": "Unauthorized"},
            ).status_code
            == 403
        )

        # 6. Private file download works for authorized Faculty A
        file_res = client.get(
            f"/api/v1/documents/{doc_id}/file",
            headers={"Authorization": f"Bearer {fac_a}"},
        )
        assert file_res.status_code == 200
        assert file_res.content.startswith(b"%PDF")

        # 7. Edit, approve, and publish curriculum
        edit_res = client.put(
            f"/api/v1/curriculum/drafts/{draft_id}",
            headers={"Authorization": f"Bearer {fac_a}"},
            json={"editedPayload": payload, "reviewNotes": "Refined first topic title."},
        )
        assert edit_res.status_code == 200

        approve_res = client.post(
            f"/api/v1/curriculum/drafts/{draft_id}/approve",
            headers={"Authorization": f"Bearer {fac_a}"},
            json={"notes": "Ready for students."},
        )
        assert approve_res.status_code == 200
        assert approve_res.json()["data"]["status"] == "approved"

        pub_res = client.post(
            f"/api/v1/curriculum/drafts/{draft_id}/publish",
            headers={"Authorization": f"Bearer {fac_a}"},
            json={"notes": "Published Term 1."},
        )
        assert pub_res.status_code == 200
        assert pub_res.json()["data"]["status"] == "published"

        # 8. Verify idempotent retry + re-publish does not duplicate topics
        retry_res = client.post(
            f"/api/v1/documents/{doc_id}/retry",
            headers={"Authorization": f"Bearer {fac_a}"},
        )
        assert retry_res.status_code == 202
        _wait_for_doc_terminal_status(client, fac_a, doc_id)
        repub_res = client.post(
            f"/api/v1/curriculum/drafts/{draft_id}/publish",
            headers={"Authorization": f"Bearer {fac_a}"},
            json={"notes": "Re-published safely."},
        )
        assert repub_res.status_code == 200

        snap_res = client.get(
            f"/api/v1/courses/{course_id}/curriculum",
            headers={"Authorization": f"Bearer {fac_a}"},
        )
        assert snap_res.status_code == 200
        snap = snap_res.json()["data"]
        assert snap["course"]["status"] == "published"
        assert len(snap["topics"]) == 2
        assert snap["topics"][0]["title"] == "Adjacency List & Matrix Representations"


def test_docx_pptx_bulk_and_failure_scenarios(tmp_path: Path) -> None:
    app = _make_local_app(tmp_path, max_upload_mb=1)
    with TestClient(app) as client:
        fac_a = _issue_persona_token(client, "faculty-a")
        inst = client.post(
            "/api/v1/institutions",
            headers={"Authorization": f"Bearer {fac_a}"},
            json={"name": "Beta College", "slug": "beta-college", "code": "BETA1"},
        ).json()["data"]
        course = client.post(
            "/api/v1/courses",
            headers={"Authorization": f"Bearer {fac_a}"},
            json={"institutionId": inst["id"], "code": "PHY201", "title": "Physics"},
        ).json()["data"]
        cid = course["id"]

        # Unsupported file type rejected synchronously
        bad_ext = client.post(
            "/api/v1/documents/upload",
            headers={"Authorization": f"Bearer {fac_a}"},
            data={"course_id": cid},
            files={"file": ("malware.exe", b"MZ1234", "application/octet-stream")},
        )
        assert bad_ext.status_code == 422

        # Oversized file rejected synchronously (> 1 MB test limit)
        big_bytes = b"%PDF-1.4\n" + (b"A" * (1_200_000))
        oversized = client.post(
            "/api/v1/documents/upload",
            headers={"Authorization": f"Bearer {fac_a}"},
            data={"course_id": cid},
            files={"file": ("huge.pdf", big_bytes, "application/pdf")},
        )
        assert oversized.status_code == 422

        # Corrupted PDF accepted into queue then explicitly marked Failed by worker
        corrupt_res = client.post(
            "/api/v1/documents/upload",
            headers={"Authorization": f"Bearer {fac_a}"},
            data={"course_id": cid},
            files={"file": ("broken.pdf", b"%PDF-corrupt-bytes", "application/pdf")},
        )
        assert corrupt_res.status_code == 201
        corrupt_doc_id = corrupt_res.json()["data"]["document"]["id"]
        corrupt_detail = _wait_for_doc_terminal_status(client, fac_a, corrupt_doc_id)
        assert corrupt_detail["document"]["status"] == "failed"
        assert corrupt_detail["document"]["errorMessage"]

        # Scanned blank PDF fails cleanly (either OCR_UNAVAILABLE or NO_EXTRACTABLE_TEXT)
        scanned_res = client.post(
            "/api/v1/documents/upload",
            headers={"Authorization": f"Bearer {fac_a}"},
            data={"course_id": cid},
            files={"file": ("scanned.pdf", _build_scanned_blank_pdf_bytes(), "application/pdf")},
        )
        assert scanned_res.status_code == 201
        scanned_detail = _wait_for_doc_terminal_status(
            client, fac_a, scanned_res.json()["data"]["document"]["id"]
        )
        assert scanned_detail["document"]["status"] == "failed"
        assert scanned_detail["document"]["errorMessage"]

        # Real scanned image-only PDF triggers Tesseract OCR when tesseract is installed
        if shutil.which("tesseract"):
            ocr_pdf = _build_scanned_text_image_pdf_bytes("Quantum Mechanics Wave Equation")
            ocr_res = client.post(
                "/api/v1/documents/upload",
                headers={"Authorization": f"Bearer {fac_a}"},
                data={"course_id": cid},
                files={"file": ("scanned-ocr.pdf", ocr_pdf, "application/pdf")},
            )
            assert ocr_res.status_code == 201
            ocr_detail = _wait_for_doc_terminal_status(
                client, fac_a, ocr_res.json()["data"]["document"]["id"]
            )
            assert ocr_detail["document"]["status"] == "ready_for_review"
            assert ocr_detail["document"]["ocrUsed"] is True
            assert ocr_detail["pages"][0]["extractionMethod"] == "ocr"
            assert "Quantum" in ocr_detail["pages"][0]["extractedText"]

        # Bulk DOCX + PPTX upload with shared batch_id
        batch_id = "batch-test-001"
        docx_up = client.post(
            "/api/v1/documents/upload",
            headers={"Authorization": f"Bearer {fac_a}"},
            data={"course_id": cid, "batch_id": batch_id},
            files={
                "file": (
                    "mechanics.docx",
                    _build_docx_bytes(),
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        )
        pptx_up = client.post(
            "/api/v1/documents/upload",
            headers={"Authorization": f"Bearer {fac_a}"},
            data={"course_id": cid, "batch_id": batch_id},
            files={
                "file": (
                    "thermo.pptx",
                    _build_pptx_bytes(),
                    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                )
            },
        )
        assert docx_up.status_code == 201
        assert pptx_up.status_code == 201

        docx_detail = _wait_for_doc_terminal_status(
            client, fac_a, docx_up.json()["data"]["document"]["id"]
        )
        pptx_detail = _wait_for_doc_terminal_status(
            client, fac_a, pptx_up.json()["data"]["document"]["id"]
        )
        assert docx_detail["document"]["status"] == "ready_for_review"
        assert docx_detail["pages"][0]["unitLabel"] == "Section"
        assert pptx_detail["document"]["status"] == "ready_for_review"
        assert pptx_detail["pages"][0]["unitLabel"] == "Slide"
        assert "Speaker Notes" in pptx_detail["pages"][0]["extractedText"]


@pytest.mark.asyncio
async def test_ai_timeout_malformed_output_and_worker_recovery(tmp_path: Path, monkeypatch) -> None:
    # 1. Malformed AI output raises StructurerError
    live_settings = Settings(
        llm_provider="openai",
        llm_api_key="sk-test",
        llm_model="gpt-4o-mini",
    )
    structurer = CurriculumStructurer(live_settings)
    with pytest.raises(StructurerError) as exc_malformed:
        structurer._parse_validated_json("{not valid json")
    assert exc_malformed.value.code == "MALFORMED_AI_OUTPUT"

    # 2. Timeout raises StructurerError(AI_TIMEOUT)
    async def _timeout_post(*_args, **_kwargs):
        raise httpx.TimeoutException("Timed out")

    monkeypatch.setattr(httpx.AsyncClient, "post", _timeout_post)
    pages = [
        ExtractedPage(
            page_number=1,
            unit_label="Page",
            heading="Intro",
            extracted_text="Test academic paragraph with enough content.",
            extraction_method="pymupdf",
        )
    ]
    with pytest.raises(StructurerError) as exc_timeout:
        await structurer.structure("Test Doc", pages)
    assert exc_timeout.value.code == "AI_TIMEOUT"

    # 3. Interrupted job recovery on worker startup
    app = _make_local_app(tmp_path)
    repo = app.state.repo
    worker = app.state.worker
    await repo.ensure_profile("u1", "u1@arete.local")
    inst = await repo.create_institution("u1", "u1@arete.local", "U1", "Inst", "inst-rec", "REC1", None)
    course = await repo.create_course({"institution_id": inst["id"], "code": "R101", "title": "Rec", "created_by": "u1"})
    pdf_bytes = _build_pdf_bytes(["Recovery Test\nThis page tests interrupted job recovery cleanly."])
    doc, job = await repo.create_document_and_job(
        {
            "id": "doc-rec-1",
            "institution_id": inst["id"],
            "course_id": course["id"],
            "uploaded_by": "u1",
            "scope": "institutional",
            "title": "Recovery Notes",
            "original_filename": "rec.pdf",
            "mime_type": "application/pdf",
            "file_size_bytes": len(pdf_bytes),
            "sha256_hash": "hash-rec-1",
            "storage_bucket": "academic-documents",
            "storage_path": "rec.pdf",
        },
        pdf_bytes,
    )
    # Simulate worker crash mid-extraction
    await repo.update_document_and_job_status(doc["id"], job["id"], "extracting")
    recovered = await repo.requeue_interrupted_jobs()
    assert recovered == 1

    # Processing completes cleanly after recovery
    ran = await worker.process_one()
    assert ran is True
    detail = await repo.get_document_detail(doc["id"])
    assert detail is not None
    assert detail["document"]["status"] == "ready_for_review"
    await asyncio.sleep(0)
