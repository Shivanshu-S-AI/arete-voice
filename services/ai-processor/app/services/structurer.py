import json
import re
from dataclasses import dataclass
from uuid import uuid4

import httpx
from pydantic import ValidationError

from app.core.config import Settings
from app.core.security import sanitize_error_message
from app.schemas.contracts import (
    CurriculumDraftPayload,
    DraftChapter,
    DraftLearningObjective,
    DraftPrerequisite,
    DraftSubject,
    DraftTopic,
)
from app.services.extractors import ExtractedPage


class StructurerError(Exception):
    def __init__(self, message: str, code: str = "AI_STRUCTURING_FAILED") -> None:
        super().__init__(message)
        self.code = code


@dataclass
class StructuringResult:
    payload: CurriculumDraftPayload
    ai_provider: str
    ai_model: str
    is_fallback: bool


def _clamp_source_pages(pages: list[int], valid_pages: set[int], fallback_page: int) -> list[int]:
    filtered = sorted({p for p in pages if p in valid_pages})
    return filtered or [fallback_page]


def _normalize_payload(
    payload: CurriculumDraftPayload,
    extracted_pages: list[ExtractedPage],
) -> CurriculumDraftPayload:
    valid_pages = {p.page_number for p in extracted_pages}
    default_page = extracted_pages[0].page_number if extracted_pages else 1

    for subj in payload.subjects:
        subj.source_pages = _clamp_source_pages(subj.source_pages, valid_pages, default_page)
        for ch in subj.chapters:
            ch.source_pages = _clamp_source_pages(ch.source_pages, valid_pages, subj.source_pages[0])
            for topic in ch.topics:
                topic.source_pages = _clamp_source_pages(topic.source_pages, valid_pages, ch.source_pages[0])
                for obj in topic.learning_objectives:
                    obj.source_pages = _clamp_source_pages(
                        obj.source_pages, valid_pages, topic.source_pages[0]
                    )
    return payload


class CurriculumStructurer:
    """Modular curriculum structuring orchestrator supporting live LLMs and dev fallback."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    async def structure(
        self,
        document_title: str,
        pages: list[ExtractedPage],
    ) -> StructuringResult:
        if not pages:
            raise StructurerError("Cannot structure curriculum from zero extracted pages.", code="NO_PAGES")

        if self.settings.llm_configured:
            if self.settings.llm_provider in {"openai", "openai_compatible"}:
                raw_payload = await self._call_openai_compatible(document_title, pages)
                normalized = _normalize_payload(raw_payload, pages)
                return StructuringResult(
                    payload=normalized,
                    ai_provider=self.settings.llm_provider,
                    ai_model=self.settings.llm_model,
                    is_fallback=False,
                )
            if self.settings.llm_provider == "gemini":
                raw_payload = await self._call_gemini(document_title, pages)
                normalized = _normalize_payload(raw_payload, pages)
                return StructuringResult(
                    payload=normalized,
                    ai_provider="gemini",
                    ai_model=self.settings.llm_model,
                    is_fallback=False,
                )

        # Clearly labeled development heuristic structurer when LLM credentials are unset
        fallback_payload = self._build_dev_fallback(document_title, pages)
        return StructuringResult(
            payload=_normalize_payload(fallback_payload, pages),
            ai_provider="dev_fallback",
            ai_model="heuristic-heading-extractor-v1",
            is_fallback=True,
        )

    def _build_prompt(self, document_title: str, pages: list[ExtractedPage]) -> str:
        excerpts = []
        for p in pages[:40]:
            snippet = p.extracted_text[:1500].strip()
            excerpts.append(f"[{p.unit_label} {p.page_number}] Heading: {p.heading or 'None'}\n{snippet}")
        joined = "\n\n---\n\n".join(excerpts)
        return (
            "Analyze the academic material below and return ONLY valid JSON matching the schema:\n"
            '{"subjects":[{"tempId":"s1","title":"...","description":"...","sourcePages":[1],'
            '"chapters":[{"tempId":"c1","title":"...","description":"...","sourcePages":[1],'
            '"topics":[{"tempId":"t1","title":"...","summary":"...","estimatedMinutes":20,"sourcePages":[1],'
            '"learningObjectives":[{"tempId":"o1","code":"LO-1","statement":"...","bloomLevel":"Understand",'
            '"keyConcepts":["..."],"commonMisconceptions":["..."],"sourcePages":[1]}]}]}]}],'
            '"prerequisites":[{"topicTitle":"...","prerequisiteTopicTitle":"...","rationale":"..."}]}\n'
            f"Document Title: {document_title}\n\nMaterial:\n{joined}"
        )

    def _parse_validated_json(self, raw_content: str) -> CurriculumDraftPayload:
        cleaned = raw_content.strip()
        if cleaned.startswith("```"):
            cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.DOTALL).strip()
        try:
            data = json.loads(cleaned)
            return CurriculumDraftPayload.model_validate(data)
        except (json.JSONDecodeError, ValidationError) as exc:
            raise StructurerError(
                f"LLM returned malformed curriculum JSON: {exc}",
                code="MALFORMED_AI_OUTPUT",
            ) from exc

    async def _call_openai_compatible(
        self, document_title: str, pages: list[ExtractedPage]
    ) -> CurriculumDraftPayload:
        base_url = (self.settings.llm_base_url or "https://api.openai.com/v1").rstrip("/")
        prompt = self._build_prompt(document_title, pages)
        try:
            async with httpx.AsyncClient(timeout=self.settings.llm_timeout_seconds) as client:
                resp = await client.post(
                    f"{base_url}/chat/completions",
                    headers={"Authorization": f"Bearer {self.settings.llm_api_key}"},
                    json={
                        "model": self.settings.llm_model,
                        "response_format": {"type": "json_object"},
                        "messages": [
                            {
                                "role": "system",
                                "content": "You are an academic curriculum architect. Output strict JSON only.",
                            },
                            {"role": "user", "content": prompt},
                        ],
                    },
                )
        except httpx.TimeoutException as exc:
            raise StructurerError(
                f"AI structuring request timed out after {self.settings.llm_timeout_seconds}s.",
                code="AI_TIMEOUT",
            ) from exc
        except httpx.HTTPError as exc:
            raise StructurerError(
                f"AI service network error: {sanitize_error_message(exc)}",
                code="AI_NETWORK_ERROR",
            ) from exc

        if resp.status_code != 200:
            raise StructurerError(
                f"AI provider returned HTTP {resp.status_code}: {sanitize_error_message(resp.text, max_len=240)}",
                code="AI_PROVIDER_ERROR",
            )

        body = resp.json()
        content = (body.get("choices") or [{}])[0].get("message", {}).get("content", "")
        return self._parse_validated_json(content)

    async def _call_gemini(
        self, document_title: str, pages: list[ExtractedPage]
    ) -> CurriculumDraftPayload:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.settings.llm_model}:generateContent"
        )
        prompt = self._build_prompt(document_title, pages)
        try:
            async with httpx.AsyncClient(timeout=self.settings.llm_timeout_seconds) as client:
                resp = await client.post(
                    url,
                    headers={"x-goog-api-key": self.settings.llm_api_key},
                    json={
                        "contents": [{"parts": [{"text": prompt}]}],
                        "generationConfig": {"responseMimeType": "application/json"},
                    },
                )
        except httpx.TimeoutException as exc:
            raise StructurerError(
                f"Gemini structuring request timed out after {self.settings.llm_timeout_seconds}s.",
                code="AI_TIMEOUT",
            ) from exc
        except httpx.HTTPError as exc:
            raise StructurerError(
                f"Gemini network error: {sanitize_error_message(exc)}",
                code="AI_NETWORK_ERROR",
            ) from exc

        if resp.status_code != 200:
            raise StructurerError(
                f"Gemini returned HTTP {resp.status_code}: {sanitize_error_message(resp.text, max_len=240)}",
                code="AI_PROVIDER_ERROR",
            )

        body = resp.json()
        parts = (((body.get("candidates") or [{}])[0].get("content") or {}).get("parts")) or [{}]
        return self._parse_validated_json(parts[0].get("text", ""))

    def _build_dev_fallback(
        self, document_title: str, pages: list[ExtractedPage]
    ) -> CurriculumDraftPayload:
        topics: list[DraftTopic] = []
        prerequisites: list[DraftPrerequisite] = []

        for idx, page in enumerate(pages, start=1):
            heading = page.heading or f"{page.unit_label} {page.page_number}"
            sentences = [
                s.strip()
                for s in re.split(r"(?<=[.!?])\s+", page.extracted_text.replace("\n", " "))
                if len(s.strip()) >= 20
            ]
            summary = sentences[0][:240] if sentences else page.extracted_text[:200].strip()

            words = [
                w.strip(".,:;()[]{}\"'")
                for w in heading.split()
                if len(w.strip(".,:;()[]{}\"'")) >= 4
            ]
            key_concepts = words[:4] or [heading[:40]]

            objective = DraftLearningObjective(
                temp_id=f"lo-{uuid4().hex[:8]}",
                code=f"LO-{idx}",
                statement=f"Explain and apply key principles of {heading}.",
                bloom_level="Understand",
                key_concepts=key_concepts,
                common_misconceptions=[
                    f"Confusing surface terminology in {heading} with underlying mechanism."
                ],
                source_pages=[page.page_number],
            )
            topic = DraftTopic(
                temp_id=f"topic-{uuid4().hex[:8]}",
                title=heading[:120],
                summary=summary or None,
                estimated_minutes=15,
                source_pages=[page.page_number],
                learning_objectives=[objective],
            )
            topics.append(topic)

            if idx > 1:
                prerequisites.append(
                    DraftPrerequisite(
                        topic_title=topic.title,
                        prerequisite_topic_title=topics[idx - 2].title,
                        rationale=f"Sequential foundation from {page.unit_label} {pages[idx - 2].page_number}.",
                    )
                )

        chapter = DraftChapter(
            temp_id=f"ch-{uuid4().hex[:8]}",
            title=f"{document_title} — Extracted Sections",
            description="Draft chapter synthesized from extracted headings (dev_fallback; review before publishing).",
            source_pages=[p.page_number for p in pages],
            topics=topics,
        )
        subject = DraftSubject(
            temp_id=f"subj-{uuid4().hex[:8]}",
            title=document_title,
            description="Generated in dev_fallback mode without live LLM credentials.",
            source_pages=[p.page_number for p in pages],
            chapters=[chapter],
        )
        return CurriculumDraftPayload(subjects=[subject], prerequisites=prerequisites)
