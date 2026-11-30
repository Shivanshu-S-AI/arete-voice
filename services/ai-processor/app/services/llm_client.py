import asyncio
import json
import re
from typing import TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from app.core.config import Settings
from app.core.security import sanitize_error_message

TModel = TypeVar("TModel", bound=BaseModel)


class LlmClientError(Exception):
    def __init__(
        self,
        message: str,
        code: str = "LLM_REQUEST_FAILED",
        retryable: bool = False,
        retry_after_seconds: float | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.retryable = retryable
        self.retry_after_seconds = retry_after_seconds


def _transient_llm_error(resp: httpx.Response, provider_label: str) -> LlmClientError:
    retry_after: float | None = None
    if resp.status_code == 429:
        raw_header = resp.headers.get("retry-after") if resp.headers else None
        if raw_header:
            try:
                retry_after = max(0.5, min(float(raw_header), 8.0))
            except ValueError:
                retry_after = 2.0
        else:
            retry_after = 2.0
    return LlmClientError(
        f"{provider_label} upstream temporarily unavailable ({resp.status_code}).",
        code="AI_UPSTREAM_TRANSIENT",
        retryable=True,
        retry_after_seconds=retry_after,
    )


def strip_markdown_json(raw_content: str) -> str:
    cleaned = raw_content.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.DOTALL).strip()
    return cleaned


class LlmJsonClient:
    """Shared server-side LLM JSON completion client with transient retry and strict validation."""

    def __init__(self, settings: Settings, http_client: httpx.AsyncClient | None = None) -> None:
        self.settings = settings
        self._http_client = http_client

    async def complete_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        schema: type[TModel],
        max_retries: int = 2,
    ) -> TModel:
        if not self.settings.llm_configured:
            raise LlmClientError("LLM provider is not configured.", code="LLM_UNCONFIGURED")

        last_error: LlmClientError | None = None
        for attempt in range(max_retries + 1):
            try:
                raw_text = await self._dispatch_completion(system_prompt, user_prompt)
                cleaned = strip_markdown_json(raw_text)
                return schema.model_validate(json.loads(cleaned))
            except (json.JSONDecodeError, ValidationError) as exc:
                # Malformed JSON from model: do not silently discard or treat as success
                raise LlmClientError(
                    f"AI returned malformed structured JSON: {exc}",
                    code="MALFORMED_AI_OUTPUT",
                    retryable=False,
                ) from exc
            except LlmClientError as exc:
                last_error = exc
                if not exc.retryable or attempt >= max_retries:
                    raise
                delay = (
                    exc.retry_after_seconds * (attempt + 1)
                    if exc.retry_after_seconds is not None
                    else 0.5 * (attempt + 1)
                )
                await asyncio.sleep(min(delay, 10.0))

        assert last_error is not None
        raise last_error

    async def _dispatch_completion(self, system_prompt: str, user_prompt: str) -> str:
        provider = self.settings.llm_provider
        if provider in {"openai", "openai_compatible"}:
            return await self._call_openai_compatible(system_prompt, user_prompt)
        if provider == "gemini":
            return await self._call_gemini(system_prompt, user_prompt)
        raise LlmClientError(f"Unsupported LLM provider '{provider}'.", code="INVALID_PROVIDER")

    async def _post(self, url: str, *, headers: dict[str, str] | None = None, json_body: dict) -> httpx.Response:
        if self._http_client is not None:
            return await self._http_client.post(url, headers=headers, json=json_body)
        async with httpx.AsyncClient(timeout=self.settings.llm_timeout_seconds) as client:
            return await client.post(url, headers=headers, json=json_body)

    async def _call_openai_compatible(self, system_prompt: str, user_prompt: str) -> str:
        base_url = (self.settings.llm_base_url or "https://api.openai.com/v1").rstrip("/")
        try:
            resp = await self._post(
                f"{base_url}/chat/completions",
                headers={"Authorization": f"Bearer {self.settings.llm_api_key}"},
                json_body={
                    "model": self.settings.llm_model,
                    "response_format": {"type": "json_object"},
                    "temperature": 0.2,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                },
            )
        except httpx.TimeoutException as exc:
            raise LlmClientError(
                f"LLM request timed out after {self.settings.llm_timeout_seconds}s.",
                code="AI_TIMEOUT",
                retryable=True,
            ) from exc
        except httpx.HTTPError as exc:
            raise LlmClientError(
                f"LLM network request failed: {sanitize_error_message(exc)}",
                code="AI_NETWORK_ERROR",
                retryable=True,
            ) from exc

        if resp.status_code in {429, 502, 503, 504}:
            raise _transient_llm_error(resp, "LLM")
        if resp.status_code >= 400:
            raise LlmClientError(
                f"LLM error ({resp.status_code}): {sanitize_error_message(resp.text, max_len=200)}",
                code="AI_PROVIDER_ERROR",
                retryable=False,
            )

        body = resp.json()
        return body["choices"][0]["message"]["content"]

    async def _call_gemini(self, system_prompt: str, user_prompt: str) -> str:
        model = self.settings.llm_model or "gemini-2.0-flash"
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        try:
            resp = await self._post(
                url,
                headers={"x-goog-api-key": self.settings.llm_api_key},
                json_body={
                    "systemInstruction": {"parts": [{"text": system_prompt}]},
                    "contents": [{"parts": [{"text": user_prompt}]}],
                    "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2},
                },
            )
        except httpx.TimeoutException as exc:
            raise LlmClientError(
                f"Gemini request timed out after {self.settings.llm_timeout_seconds}s.",
                code="AI_TIMEOUT",
                retryable=True,
            ) from exc
        except httpx.HTTPError as exc:
            raise LlmClientError(
                f"Gemini network request failed: {sanitize_error_message(exc)}",
                code="AI_NETWORK_ERROR",
                retryable=True,
            ) from exc

        if resp.status_code in {429, 502, 503, 504}:
            raise _transient_llm_error(resp, "Gemini")
        if resp.status_code >= 400:
            raise LlmClientError(
                f"Gemini error ({resp.status_code}): {sanitize_error_message(resp.text, max_len=200)}",
                code="AI_PROVIDER_ERROR",
                retryable=False,
            )

        body = resp.json()
        return body["candidates"][0]["content"]["parts"][0]["text"]
