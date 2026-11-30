import json
import math
import re
from typing import Any

from app.core.config import Settings
from app.services.embeddings import EmbeddingService
from app.services.repository import AreteRepository, LocalDevRepository, SupabaseRepository

_STOP_WORDS = {
    "a",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "by",
    "for",
    "from",
    "hai",
    "how",
    "i",
    "in",
    "is",
    "it",
    "ka",
    "ke",
    "ki",
    "kya",
    "me",
    "mein",
    "of",
    "on",
    "or",
    "se",
    "that",
    "the",
    "this",
    "to",
    "was",
    "what",
    "when",
    "where",
    "which",
    "why",
    "with",
    "ye",
    "yeh",
}


def _tokenize(text: str) -> set[str]:
    return {
        token
        for token in re.findall(r"[a-zA-Z0-9_]{2,}", text.lower())
        if token not in _STOP_WORDS
    }


def _parse_embedding(raw: Any) -> list[float] | None:
    if isinstance(raw, list) and raw and all(isinstance(v, (int, float)) for v in raw):
        return [float(v) for v in raw]
    if isinstance(raw, str) and raw.startswith("[") and raw.endswith("]"):
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list) and parsed:
                return [float(v) for v in parsed]
        except ValueError:
            return None
    return None


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    if len(a) != len(b) or not a:
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return max(0.0, dot / (norm_a * norm_b))


class AcademicContextRetriever:
    """Retrieves published institutional + student supplementary chunks safely scoped to a student and course."""

    def __init__(self, settings: Settings, repo: AreteRepository) -> None:
        self.settings = settings
        self.repo = repo
        self.embeddings = EmbeddingService(settings)

    async def retrieve_for_turn(
        self,
        *,
        student_id: str,
        course_id: str,
        topic_id: str,
        query: str,
        limit: int = 6,
    ) -> list[dict[str, Any]]:
        candidates = await self._load_scoped_chunks(
            student_id=student_id,
            course_id=course_id,
        )
        if not candidates:
            return []

        query_embedding: list[float] | None = None
        if query.strip() and self.settings.embedding_configured:
            vectors = await self.embeddings.embed_texts([query.strip()])
            query_embedding = vectors[0] if vectors else None

        query_tokens = _tokenize(query)
        scored: list[tuple[float, dict[str, Any]]] = []

        for row in candidates:
            content = str(row.get("content") or "").strip()
            if not content:
                continue

            chunk_tokens = _tokenize(content)
            overlap = len(query_tokens & chunk_tokens) if query_tokens else 0
            lexical_score = (overlap / max(len(query_tokens), 1)) if query_tokens else 0.1

            semantic_score = 0.0
            if query_embedding is not None:
                chunk_vec = _parse_embedding(row.get("embedding"))
                if chunk_vec is not None:
                    semantic_score = _cosine_similarity(query_embedding, chunk_vec)

            topic_boost = 0.35 if row.get("topic_id") == topic_id else 0.0
            scope_boost = 0.08 if row.get("scope") == "institutional" else 0.04
            total_score = round(lexical_score * 0.65 + semantic_score * 0.55 + topic_boost + scope_boost, 4)

            scored.append(
                (
                    total_score,
                    {
                        "chunkId": row["id"],
                        "documentId": row["document_id"],
                        "documentTitle": row["document_title"],
                        "scope": row["scope"],
                        "pageNumber": row.get("page_number"),
                        "unitLabel": row.get("unit_label") or "Page",
                        "excerpt": content[:420].strip(),
                        "score": total_score,
                    },
                )
            )

        scored.sort(key=lambda item: (-item[0], item[1].get("pageNumber") or 0))
        return [item[1] for item in scored[: max(1, min(limit, 12))]]

    async def _load_scoped_chunks(
        self,
        *,
        student_id: str,
        course_id: str,
    ) -> list[dict[str, Any]]:
        if isinstance(self.repo, LocalDevRepository):
            with self.repo._lock:
                rows = self.repo._conn.execute(
                    """
                    SELECT dc.id, dc.document_id, d.title AS document_title,
                           dc.scope, dc.owner_user_id, dc.topic_id,
                           dc.page_number, dc.unit_label, dc.chunk_index,
                           dc.content, dc.embedding
                    FROM document_chunks dc
                    JOIN documents d ON d.id = dc.document_id
                    WHERE dc.course_id = ?
                      AND (
                        (dc.scope = 'institutional' AND d.status = 'published')
                        OR (
                          dc.scope = 'student_supplementary'
                          AND dc.owner_user_id = ?
                          AND d.status IN ('ready_for_review', 'published')
                        )
                      )
                    ORDER BY dc.chunk_index ASC
                    LIMIT 250
                    """,
                    (course_id, student_id),
                ).fetchall()
            return [dict(row) for row in rows]

        assert isinstance(self.repo, SupabaseRepository)
        docs = await self.repo._rest(
            "GET",
            "documents",
            params={
                "course_id": f"eq.{course_id}",
                "select": "id,title,scope,status,uploaded_by",
            },
        )
        allowed_docs: dict[str, dict[str, Any]] = {}
        for doc in docs or []:
            if doc.get("scope") == "institutional" and doc.get("status") == "published" or (
                doc.get("scope") == "student_supplementary"
                and doc.get("uploaded_by") == student_id
                and doc.get("status") in {"ready_for_review", "published"}
            ):
                allowed_docs[doc["id"]] = doc

        if not allowed_docs:
            return []

        doc_ids_filter = ",".join(allowed_docs.keys())
        chunks = await self.repo._rest(
            "GET",
            "document_chunks",
            params={
                "course_id": f"eq.{course_id}",
                "document_id": f"in.({doc_ids_filter})",
                "select": "id,document_id,scope,owner_user_id,topic_id,page_number,unit_label,chunk_index,content,embedding",
                "order": "chunk_index.asc",
                "limit": "250",
            },
        )
        results: list[dict[str, Any]] = []
        for chunk in chunks or []:
            doc = allowed_docs.get(chunk.get("document_id"))
            if not doc:
                continue
            if (
                chunk.get("scope") == "student_supplementary"
                and chunk.get("owner_user_id") != student_id
            ):
                continue
            chunk_copy = dict(chunk)
            chunk_copy["document_title"] = doc.get("title") or "Course Document"
            results.append(chunk_copy)
        return results
