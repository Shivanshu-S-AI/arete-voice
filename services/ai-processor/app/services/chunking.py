from dataclasses import dataclass

from app.services.extractors import ExtractedPage


@dataclass
class TextChunk:
    chunk_index: int
    page_number: int
    unit_label: str
    heading: str | None
    content: str
    token_count: int


def chunk_extracted_pages(
    pages: list[ExtractedPage],
    max_chars: int = 800,
    overlap_chars: int = 120,
) -> list[TextChunk]:
    """Split extracted pages/slides into overlapping chunks preserving source page links."""
    chunks: list[TextChunk] = []
    chunk_idx = 0

    for page in pages:
        text = " ".join(page.extracted_text.split())
        if not text:
            continue

        start = 0
        while start < len(text):
            end = min(len(text), start + max_chars)
            slice_text = text[start:end].strip()
            if slice_text:
                chunks.append(
                    TextChunk(
                        chunk_index=chunk_idx,
                        page_number=page.page_number,
                        unit_label=page.unit_label,
                        heading=page.heading,
                        content=slice_text,
                        token_count=max(1, len(slice_text.split())),
                    )
                )
                chunk_idx += 1
            if end >= len(text):
                break
            start = max(start + 1, end - overlap_chars)

    return chunks
