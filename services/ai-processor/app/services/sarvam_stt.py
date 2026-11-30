import asyncio
import json
import re
from dataclasses import dataclass, field
from typing import Any

import httpx

from app.core.config import Settings
from app.core.security import sanitize_error_message

SARVAM_LANG_MAP = {
    "en": "en-IN",
    "hi": "hi-IN",
    "hi-en": "unknown",
}


class SarvamSttError(Exception):
    def __init__(self, message: str, code: str = "STT_FAILED", status_code: int = 502) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code


@dataclass
class TranscriptionResult:
    raw_transcript: str
    detected_language: str | None
    confidence: float | None
    stt_provider: str
    stt_model: str
    is_fallback: bool
    unclear_audio: bool = False
    warnings: list[str] = field(default_factory=list)
    keyterms_used: list[str] = field(default_factory=list)


def normalize_detected_language(raw_lang: str | None, fallback: str) -> str:
    if not raw_lang:
        return fallback
    val = raw_lang.strip().lower()
    if val in {"en", "hi", "hi-en"}:
        return val
    if val.startswith("hi"):
        return "hi" if fallback != "hi-en" else "hi-en"
    if val.startswith("en"):
        return "en"
    return fallback


def _sanitize_keyterms(raw_terms: list[str]) -> list[str]:
    """Split on commas/semicolons because Sarvam v4 rejects ',' or ';' inside any keyterm item."""
    terms: list[str] = []
    seen: set[str] = set()
    for item in raw_terms:
        for part in re.split(r"[,;]+", str(item or "")):
            cleaned = " ".join(part.replace("#", "").split()).strip(".,;:!?\"'()[]{}")
            cleaned = cleaned[:64].strip()
            if 2 <= len(cleaned) <= 64 and cleaned.lower() not in seen:
                seen.add(cleaned.lower())
                terms.append(cleaned)
                if len(terms) >= 50:
                    return terms
    return terms


def build_technical_keyterms(
    *,
    topic_title: str,
    objectives: list[dict[str, Any]],
) -> list[str]:
    """Collect up to 50 technical terms (<=64 chars each) for Sarvam Saaras v4 keyterm prompting."""
    candidates: list[str] = [topic_title]
    for obj in objectives:
        for kw in obj.get("keyConcepts") or []:
            candidates.append(str(kw))
        for tok in str(obj.get("statement") or "").split():
            if len(tok) >= 6 and tok.isalpha():
                candidates.append(tok)
    return _sanitize_keyterms(candidates)


class SarvamSttService:
    """Server-side Sarvam Saaras v4 STT client with sync (<=30s) & batch (>30s) routing."""

    def __init__(self, settings: Settings, http_client: httpx.AsyncClient | None = None) -> None:
        self.settings = settings
        self._http_client = http_client

    async def transcribe(
        self,
        *,
        audio_bytes: bytes,
        filename: str,
        mime_type: str,
        language_mode: str = "en",
        duration_ms: int | None = None,
        keyterms: list[str] | None = None,
    ) -> TranscriptionResult:
        clean_terms = _sanitize_keyterms(keyterms or [])

        if not self.settings.sarvam_configured:
            return TranscriptionResult(
                raw_transcript="",
                detected_language=language_mode if language_mode in {"en", "hi", "hi-en"} else "en",
                confidence=None,
                stt_provider="dev_fallback",
                stt_model="unconfigured-sarvam-stt",
                is_fallback=True,
                unclear_audio=False,
                warnings=[
                    "Sarvam STT API key (SARVAM_API_KEY) is not configured. Review or enter your explanation below before submitting."
                ],
                keyterms_used=clean_terms,
            )

        sync_limit_ms = self.settings.voice_sync_stt_max_seconds * 1000
        if duration_ms is not None and duration_ms > sync_limit_ms:
            return await self._transcribe_long_batch(
                audio_bytes=audio_bytes,
                filename=filename,
                mime_type=mime_type,
                language_mode=language_mode,
                keyterms=clean_terms,
            )

        return await self._transcribe_short_sync(
            audio_bytes=audio_bytes,
            filename=filename,
            mime_type=mime_type,
            language_mode=language_mode,
            keyterms=clean_terms,
        )

    def _build_stt_params(self, language_mode: str, keyterms: list[str]) -> dict[str, str]:
        mode = "codemix" if language_mode == "hi-en" else "transcribe"
        params: dict[str, str] = {
            "model": self.settings.sarvam_stt_model,
            "mode": mode,
            "language_code": SARVAM_LANG_MAP.get(language_mode, "unknown"),
        }
        if keyterms and "v4" in self.settings.sarvam_stt_model:
            params["keyterms"] = json.dumps(keyterms)
        return params

    async def _request(self, method: str, url: str, **kwargs: Any) -> httpx.Response:
        if self._http_client is not None:
            return await self._http_client.request(method, url, **kwargs)
        async with httpx.AsyncClient(timeout=self.settings.sarvam_timeout_seconds) as client:
            return await client.request(method, url, **kwargs)

    async def _transcribe_short_sync(
        self,
        *,
        audio_bytes: bytes,
        filename: str,
        mime_type: str,
        language_mode: str,
        keyterms: list[str],
    ) -> TranscriptionResult:
        url = f"{self.settings.sarvam_base_url.rstrip('/')}/speech-to-text"
        headers = {"api-subscription-key": self.settings.sarvam_api_key}
        form_data = self._build_stt_params(language_mode, keyterms)

        last_exc: SarvamSttError | None = None
        for attempt in range(3):
            try:
                resp = await self._request(
                    "POST",
                    url,
                    headers=headers,
                    data=form_data,
                    files={"file": (filename, audio_bytes, mime_type)},
                )
            except httpx.TimeoutException as exc:
                last_exc = SarvamSttError(
                    "Speech recognition timed out. Please retry or edit/type your explanation.",
                    code="STT_TIMEOUT",
                    status_code=504,
                )
                if attempt < 2:
                    await asyncio.sleep(0.4 * (attempt + 1))
                    continue
                raise last_exc from exc
            except httpx.HTTPError as exc:
                last_exc = SarvamSttError(
                    f"Network interruption reaching Sarvam STT: {sanitize_error_message(exc)}",
                    code="STT_NETWORK_ERROR",
                    status_code=502,
                )
                if attempt < 2:
                    await asyncio.sleep(0.4 * (attempt + 1))
                    continue
                raise last_exc from exc

            if resp.status_code in {429, 502, 503, 504} and attempt < 2:
                await asyncio.sleep(0.4 * (attempt + 1))
                continue
            if resp.status_code >= 400:
                raise SarvamSttError(
                    f"Sarvam STT error ({resp.status_code}): {sanitize_error_message(resp.text, max_len=200)}",
                    code="STT_UPSTREAM_ERROR",
                    status_code=422 if resp.status_code == 400 else 502,
                )

            payload = resp.json() or {}
            return self._parse_stt_payload(payload, language_mode, keyterms)

        raise last_exc or SarvamSttError("Transcription failed after retries.")

    async def _transcribe_long_batch(
        self,
        *,
        audio_bytes: bytes,
        filename: str,
        mime_type: str,
        language_mode: str,
        keyterms: list[str],
    ) -> TranscriptionResult:
        """Use Sarvam STT Batch Job v1 workflow so recordings >30s are never truncated."""
        base = self.settings.sarvam_base_url.rstrip("/")
        headers = {"api-subscription-key": self.settings.sarvam_api_key}
        mode = "codemix" if language_mode == "hi-en" else "transcribe"

        try:
            init_resp = await self._request(
                "POST",
                f"{base}/speech-to-text/job/v1",
                headers=headers,
                json={
                    "job_parameters": {
                        "model": self.settings.sarvam_stt_model,
                        "mode": mode,
                        "language_code": SARVAM_LANG_MAP.get(language_mode, "unknown"),
                        **({"keyterms": keyterms} if keyterms and "v4" in self.settings.sarvam_stt_model else {}),
                    }
                },
            )
            if init_resp.status_code >= 400:
                raise SarvamSttError(
                    f"Sarvam Batch STT init failed ({init_resp.status_code}): {sanitize_error_message(init_resp.text, max_len=200)}",
                    code="STT_BATCH_FAILED",
                )
            job_id = init_resp.json()["job_id"]

            up_resp = await self._request(
                "POST",
                f"{base}/speech-to-text/job/v1/upload-files",
                headers=headers,
                json={"job_id": job_id, "files": [filename]},
            )
            if up_resp.status_code >= 400:
                raise SarvamSttError("Failed requesting Sarvam batch upload URL.", code="STT_BATCH_FAILED")
            upload_urls = up_resp.json().get("upload_urls") or {}
            raw_upload = upload_urls.get(filename) or next(iter(upload_urls.values()))
            upload_url = raw_upload.get("file_url") if isinstance(raw_upload, dict) else str(raw_upload)

            put_resp = await self._request(
                "PUT",
                upload_url,
                content=audio_bytes,
                headers={"Content-Type": mime_type},
            )
            if put_resp.status_code >= 400:
                raise SarvamSttError("Failed uploading audio to Sarvam batch storage.", code="STT_BATCH_FAILED")

            start_resp = await self._request(
                "POST", f"{base}/speech-to-text/job/v1/{job_id}/start", headers=headers
            )
            if start_resp.status_code >= 400:
                raise SarvamSttError("Failed starting Sarvam batch STT job.", code="STT_BATCH_FAILED")

            output_file = "0.json"
            for _ in range(30):
                st_resp = await self._request(
                    "GET", f"{base}/speech-to-text/job/v1/{job_id}/status", headers=headers
                )
                if st_resp.status_code >= 400:
                    raise SarvamSttError("Failed polling Sarvam batch status.", code="STT_BATCH_FAILED")
                st_json = st_resp.json()
                job_state = str(st_json.get("job_state", "")).lower()
                if job_state == "completed":
                    details = st_json.get("job_details") or []
                    if details and details[0].get("outputs"):
                        output_file = details[0]["outputs"][0].get("file_name", "0.json")
                    break
                if job_state == "failed":
                    raise SarvamSttError("Sarvam batch transcription failed.", code="STT_BATCH_FAILED")
                await asyncio.sleep(1.0)
            else:
                raise SarvamSttError("Long audio transcription timed out.", code="STT_TIMEOUT", status_code=504)

            dl_req = await self._request(
                "POST",
                f"{base}/speech-to-text/job/v1/download-files",
                headers=headers,
                json={"job_id": job_id, "files": [output_file]},
            )
            if dl_req.status_code >= 400:
                raise SarvamSttError("Failed resolving Sarvam transcript download.", code="STT_BATCH_FAILED")
            dl_urls = dl_req.json().get("download_urls") or {}
            raw_dl = dl_urls.get(output_file) or next(iter(dl_urls.values()))
            dl_url = raw_dl.get("file_url") if isinstance(raw_dl, dict) else str(raw_dl)
            res_resp = await self._request("GET", dl_url)
            if res_resp.status_code >= 400:
                raise SarvamSttError("Failed downloading Sarvam batch transcript.", code="STT_BATCH_FAILED")
            return self._parse_stt_payload(res_resp.json(), language_mode, keyterms)
        except httpx.HTTPError as exc:
            raise SarvamSttError(
                f"Sarvam batch HTTP error: {sanitize_error_message(exc)}",
                code="STT_NETWORK_ERROR",
            ) from exc

    def _parse_stt_payload(
        self,
        payload: dict[str, Any],
        language_mode: str,
        keyterms: list[str],
    ) -> TranscriptionResult:
        transcript = str(payload.get("transcript") or "").strip()
        raw_lang = payload.get("language_code")
        conf = payload.get("language_probability")
        conf_float = float(conf) if isinstance(conf, (int, float)) else None
        warnings: list[str] = []
        unclear = False

        if not transcript:
            unclear = True
            warnings.append(
                "No clear speech detected in recording (background noise or silence). Please repeat or type your explanation."
            )
        elif conf_float is not None and conf_float < 0.45:
            unclear = True
            warnings.append(
                "Low transcription confidence (possible background noise or technical terms). Review words before submitting."
            )

        return TranscriptionResult(
            raw_transcript=transcript,
            detected_language=normalize_detected_language(raw_lang, language_mode),
            confidence=conf_float,
            stt_provider="sarvam",
            stt_model=self.settings.sarvam_stt_model,
            is_fallback=False,
            unclear_audio=unclear,
            warnings=warnings,
            keyterms_used=keyterms,
        )
