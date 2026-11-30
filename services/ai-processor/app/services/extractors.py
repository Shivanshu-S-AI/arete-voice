import io
import os
import shutil
from dataclasses import dataclass, field
from typing import Literal

from PIL import Image

SUPPORTED_EXTENSIONS = {".pdf", ".docx", ".pptx", ".txt", ".md"}
STUDENT_SUPPLEMENTARY_EXTENSIONS = {".pdf", ".txt", ".md", ".png", ".jpg", ".jpeg"}

MIME_EXTENSION_MAP: dict[str, set[str]] = {
    ".pdf": {"application/pdf"},
    ".docx": {
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/zip",
        "application/octet-stream",
    },
    ".pptx": {
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "application/zip",
        "application/octet-stream",
    },
    ".txt": {"text/plain", "application/octet-stream"},
    ".md": {"text/markdown", "text/plain", "application/octet-stream"},
    ".png": {"image/png", "application/octet-stream"},
    ".jpg": {"image/jpeg", "image/jpg", "application/octet-stream"},
    ".jpeg": {"image/jpeg", "image/jpg", "application/octet-stream"},
}

LOW_TEXT_CHAR_THRESHOLD = 40


class DocumentValidationError(Exception):
    def __init__(self, message: str, code: str = "INVALID_DOCUMENT") -> None:
        super().__init__(message)
        self.code = code


class ExtractionError(Exception):
    def __init__(self, message: str, code: str = "EXTRACTION_FAILED") -> None:
        super().__init__(message)
        self.code = code


@dataclass
class ExtractedPage:
    page_number: int
    unit_label: str
    heading: str | None
    extracted_text: str
    extraction_method: Literal["pymupdf", "ocr", "hybrid"]
    ocr_confidence: float | None = None


@dataclass
class ExtractionResult:
    pages: list[ExtractedPage]
    page_count: int
    ocr_used: bool
    warnings: list[str] = field(default_factory=list)
    metadata: dict[str, object] = field(default_factory=dict)


def validate_upload_metadata(
    filename: str,
    mime_type: str | None,
    size_bytes: int,
    max_upload_mb: int,
    allowed_extensions: set[str] | None = None,
) -> str:
    ext = os.path.splitext(filename.strip())[1].lower()
    effective_allowed = allowed_extensions or SUPPORTED_EXTENSIONS
    if ext not in effective_allowed:
        allowed_list = ", ".join(sorted(e.lstrip(".").upper() for e in effective_allowed))
        raise DocumentValidationError(
            f"Unsupported file type '{ext or 'unknown'}'. Allowed: {allowed_list}.",
            code="UNSUPPORTED_FILE_TYPE",
        )
    if size_bytes <= 0:
        raise DocumentValidationError("Uploaded file is empty (0 bytes).", code="EMPTY_FILE")
    max_bytes = max_upload_mb * 1024 * 1024
    if size_bytes > max_bytes:
        raise DocumentValidationError(
            f"File size ({size_bytes} bytes) exceeds maximum allowed {max_upload_mb} MB.",
            code="FILE_TOO_LARGE",
        )
    if mime_type:
        normalized_mime = mime_type.split(";")[0].strip().lower()
        allowed_mimes = MIME_EXTENSION_MAP[ext]
        if normalized_mime and normalized_mime not in allowed_mimes:
            raise DocumentValidationError(
                f"MIME type '{normalized_mime}' does not match extension '{ext}'.",
                code="MIME_MISMATCH",
            )
    return ext


def _infer_heading(text: str) -> str | None:
    for line in text.splitlines():
        cleaned = " ".join(line.strip().split())
        if 3 <= len(cleaned) <= 120:
            return cleaned
    return None


def _run_tesseract_ocr(pix_bytes: bytes) -> tuple[str, float | None]:
    import pytesseract

    image = Image.open(io.BytesIO(pix_bytes))
    text = pytesseract.image_to_string(image).strip()
    return text, 0.78 if text else 0.0


def extract_document_content(
    data: bytes,
    filename: str,
    ocr_engine: str = "tesseract",
    force_ocr: bool = False,
) -> ExtractionResult:
    if not data:
        raise ExtractionError("Document payload is empty.", code="EMPTY_FILE")

    ext = os.path.splitext(filename.strip())[1].lower()
    if ext == ".pdf":
        return _extract_pdf(data, ocr_engine=ocr_engine, force_ocr=force_ocr)
    if ext == ".docx":
        return _extract_docx(data)
    if ext == ".pptx":
        return _extract_pptx(data)
    if ext in {".txt", ".md"}:
        return _extract_text(data)
    if ext in {".png", ".jpg", ".jpeg"}:
        return _extract_image(data, ocr_engine=ocr_engine)
    raise DocumentValidationError(
        f"Unsupported file extension '{ext}'.",
        code="UNSUPPORTED_FILE_TYPE",
    )


def _extract_pdf(data: bytes, ocr_engine: str, force_ocr: bool) -> ExtractionResult:
    if not data.lstrip().startswith(b"%PDF"):
        raise ExtractionError("Invalid or corrupted PDF: missing %PDF header.", code="CORRUPTED_PDF")

    import pymupdf

    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise ExtractionError(f"Failed to open PDF: {exc}", code="CORRUPTED_PDF") from exc

    if doc.page_count == 0:
        raise ExtractionError("PDF contains zero pages.", code="EMPTY_PDF")

    tesseract_available = ocr_engine == "tesseract" and shutil.which("tesseract") is not None
    pages: list[ExtractedPage] = []
    ocr_used = False
    ocr_missing_pages: list[int] = []
    warnings: list[str] = []

    try:
        for idx in range(doc.page_count):
            page_num = idx + 1
            page = doc.load_page(idx)
            digital_text = page.get_text("text").strip()
            non_ws_len = len("".join(digital_text.split()))

            needs_ocr = force_ocr or non_ws_len < LOW_TEXT_CHAR_THRESHOLD
            if needs_ocr:
                if tesseract_available:
                    pix = page.get_pixmap(dpi=200)
                    ocr_text, conf = _run_tesseract_ocr(pix.tobytes("png"))
                    ocr_used = True
                    if digital_text and ocr_text:
                        merged = f"{digital_text}\n\n[OCR]\n{ocr_text}".strip()
                        method: Literal["pymupdf", "ocr", "hybrid"] = "hybrid"
                    else:
                        merged = ocr_text or digital_text
                        method = "ocr"
                    pages.append(
                        ExtractedPage(
                            page_number=page_num,
                            unit_label="Page",
                            heading=_infer_heading(merged),
                            extracted_text=merged,
                            extraction_method=method,
                            ocr_confidence=conf,
                        )
                    )
                    continue

                ocr_missing_pages.append(page_num)

            pages.append(
                ExtractedPage(
                    page_number=page_num,
                    unit_label="Page",
                    heading=_infer_heading(digital_text),
                    extracted_text=digital_text,
                    extraction_method="pymupdf",
                    ocr_confidence=None,
                )
            )
    finally:
        doc.close()

    total_chars = sum(len("".join(p.extracted_text.split())) for p in pages)
    if total_chars == 0 and ocr_missing_pages:
        raise ExtractionError(
            "Scanned PDF detected with no extractable digital text, and Tesseract OCR is not installed on this host.",
            code="OCR_UNAVAILABLE",
        )
    if total_chars == 0:
        raise ExtractionError(
            "No extractable text found in PDF.",
            code="NO_EXTRACTABLE_TEXT",
        )
    if ocr_missing_pages:
        warnings.append(
            f"Pages {ocr_missing_pages} had minimal digital text; Tesseract OCR is unavailable so those pages remain digital-only."
        )

    return ExtractionResult(
        pages=pages,
        page_count=len(pages),
        ocr_used=ocr_used,
        warnings=warnings,
        metadata={
            "format": "pdf",
            "tesseractAvailable": tesseract_available,
            "ocrSkippedPages": ocr_missing_pages,
        },
    )


def _extract_docx(data: bytes) -> ExtractionResult:
    from docx import Document as DocxDocument

    try:
        doc = DocxDocument(io.BytesIO(data))
    except Exception as exc:
        raise ExtractionError(f"Corrupted or invalid DOCX file: {exc}", code="CORRUPTED_DOCX") from exc

    sections: list[tuple[str | None, list[str]]] = []
    current_heading: str | None = None
    current_lines: list[str] = []

    for para in doc.paragraphs:
        text = para.text.strip()
        if not text:
            continue
        style_name = (para.style.name or "").lower() if para.style else ""
        if "heading" in style_name:
            if current_lines:
                sections.append((current_heading, current_lines))
                current_lines = []
            current_heading = text
        else:
            current_lines.append(text)

    for table in doc.tables:
        for row in table.rows:
            cells = [c.text.strip() for c in row.cells if c.text.strip()]
            if cells:
                current_lines.append(" | ".join(cells))

    if current_lines or current_heading:
        sections.append((current_heading, current_lines))

    pages: list[ExtractedPage] = []
    for idx, (heading, lines) in enumerate(sections, start=1):
        body = "\n".join(lines).strip()
        full_text = f"{heading}\n{body}".strip() if heading else body
        if full_text:
            pages.append(
                ExtractedPage(
                    page_number=idx,
                    unit_label="Section",
                    heading=heading or _infer_heading(full_text),
                    extracted_text=full_text,
                    extraction_method="pymupdf",  # stored under allowed DB enum ('pymupdf'|'ocr'|'hybrid')
                )
            )

    if not pages:
        raise ExtractionError("DOCX contains no extractable text.", code="NO_EXTRACTABLE_TEXT")

    return ExtractionResult(
        pages=pages,
        page_count=len(pages),
        ocr_used=False,
        metadata={"format": "docx", "sectionCount": len(pages)},
    )


def _extract_pptx(data: bytes) -> ExtractionResult:
    from pptx import Presentation

    try:
        prs = Presentation(io.BytesIO(data))
    except Exception as exc:
        raise ExtractionError(f"Corrupted or invalid PPTX file: {exc}", code="CORRUPTED_PPTX") from exc

    pages: list[ExtractedPage] = []
    for idx, slide in enumerate(prs.slides, start=1):
        title_text: str | None = None
        if slide.shapes.title and slide.shapes.title.text:
            title_text = slide.shapes.title.text.strip() or None

        parts: list[str] = []
        for shape in slide.shapes:
            if shape.has_text_frame:
                txt = shape.text_frame.text.strip()
                if txt and txt != title_text:
                    parts.append(txt)
            if shape.has_table:
                for row in shape.table.rows:
                    cells = [c.text.strip() for c in row.cells if c.text.strip()]
                    if cells:
                        parts.append(" | ".join(cells))

        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                parts.append(f"[Speaker Notes] {notes}")

        combined = "\n".join(([title_text] if title_text else []) + parts).strip()
        pages.append(
            ExtractedPage(
                page_number=idx,
                unit_label="Slide",
                heading=title_text or _infer_heading(combined),
                extracted_text=combined,
                extraction_method="pymupdf",
            )
        )

    if not any("".join(p.extracted_text.split()) for p in pages):
        raise ExtractionError("PPTX contains no extractable text.", code="NO_EXTRACTABLE_TEXT")

    return ExtractionResult(
        pages=pages,
        page_count=len(pages),
        ocr_used=False,
        metadata={"format": "pptx", "slideCount": len(pages)},
    )


def _extract_text(data: bytes) -> ExtractionResult:
    try:
        decoded = data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ExtractionError("Text document is not valid UTF-8.", code="INVALID_ENCODING") from exc

    cleaned = decoded.strip()
    if not cleaned:
        raise ExtractionError("Text document is empty.", code="NO_EXTRACTABLE_TEXT")

    # Split markdown/text by top-level sections when present
    raw_sections = [s.strip() for s in cleaned.split("\n# ") if s.strip()]
    pages: list[ExtractedPage] = []
    for idx, section in enumerate(raw_sections, start=1):
        text = section if idx == 1 or section.startswith("#") else f"# {section}"
        pages.append(
            ExtractedPage(
                page_number=idx,
                unit_label="Section",
                heading=_infer_heading(text.lstrip("# ")),
                extracted_text=text,
                extraction_method="pymupdf",
            )
        )

    return ExtractionResult(
        pages=pages,
        page_count=len(pages),
        ocr_used=False,
        metadata={"format": "text"},
    )


def _extract_image(data: bytes, ocr_engine: str) -> ExtractionResult:
    try:
        image = Image.open(io.BytesIO(data))
        image.verify()
    except Exception as exc:
        raise ExtractionError(f"Invalid or corrupted image file: {exc}", code="CORRUPTED_IMAGE") from exc

    tesseract_available = ocr_engine == "tesseract" and shutil.which("tesseract") is not None
    if not tesseract_available:
        return ExtractionResult(
            pages=[
                ExtractedPage(
                    page_number=1,
                    unit_label="Image",
                    heading=None,
                    extracted_text="",
                    extraction_method="ocr",
                    ocr_confidence=0.0,
                )
            ],
            page_count=1,
            ocr_used=False,
            warnings=["OCR engine unavailable; original image stored without text extraction."],
            metadata={"format": "image"},
        )

    text, conf = _run_tesseract_ocr(data)
    warnings: list[str] = []
    if not text:
        warnings.append("No readable text detected via OCR; original image stored for viewing.")

    return ExtractionResult(
        pages=[
            ExtractedPage(
                page_number=1,
                unit_label="Image",
                heading=_infer_heading(text) if text else None,
                extracted_text=text,
                extraction_method="ocr",
                ocr_confidence=conf,
            )
        ],
        page_count=1,
        ocr_used=True,
        warnings=warnings,
        metadata={"format": "image"},
    )
