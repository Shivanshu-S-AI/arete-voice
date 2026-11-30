import asyncio
import base64
import io
import wave
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any

import httpx

from app.core.config import Settings
from app.core.security import sanitize_error_message

TTS_LANGUAGE_MAP = {
    "en": "en-IN",
    "hi": "hi-IN",
    "hi-en": "hi-IN",
}


class SarvamTtsError(Exception):
    def __init__(self, message: str, code: str = "TTS_FAILED") -> None:
        super().__init__(message)
        self.code = code


@dataclass
class SpeechSynthesisResult:
    audio_bytes: bytes
    mime_type: str
    tts_provider: str
    tts_model: str
    speaker: str


def _split_tts_chunks(text: str, max_chars: int = 2200) -> list[str]:
    clean = " ".join(text.split())
    if len(clean) <= max_chars:
        return [clean] if clean else []

    chunks: list[str] = []
    current = ""
    for sentence in clean.replace("।", ". ").split(". "):
        part = sentence.strip()
        if not part:
            continue
        candidate = f"{current}. {part}".strip(". ") if current else part
        if len(candidate) <= max_chars:
            current = candidate
        else:
            if current:
                chunks.append(current)
            current = part[:max_chars]
    if current:
        chunks.append(current)
    return chunks


def _merge_wav_segments(segments: list[bytes]) -> bytes:
    if len(segments) == 1:
        return segments[0]
    out_buf = io.BytesIO()
    params = None
    with wave.open(out_buf, "wb") as out_wav:
        for seg in segments:
            with wave.open(io.BytesIO(seg), "rb") as in_wav:
                if params is None:
                    params = in_wav.getparams()
                    out_wav.setparams(params)
                out_wav.writeframes(in_wav.readframes(in_wav.getnframes()))
    return out_buf.getvalue()


class TtsSynthesizer(ABC):
    @abstractmethod
    async def synthesize(self, text: str, language_mode: str = "en") -> SpeechSynthesisResult: ...


class SarvamBulbulTtsService(TtsSynthesizer):
    """Replaceable Sarvam Bulbul v4 Flash text-to-speech provider."""

    def __init__(self, settings: Settings, http_client: httpx.AsyncClient | None = None) -> None:
        self.settings = settings
        self._http_client = http_client

    async def _post(self, url: str, headers: dict[str, str], body: dict[str, Any]) -> httpx.Response:
        if self._http_client is not None:
            return await self._http_client.post(url, headers=headers, json=body)
        async with httpx.AsyncClient(timeout=self.settings.sarvam_timeout_seconds) as client:
            return await client.post(url, headers=headers, json=body)

    async def synthesize(self, text: str, language_mode: str = "en") -> SpeechSynthesisResult:
        if not self.settings.sarvam_configured:
            raise SarvamTtsError(
                "Sarvam TTS (Bulbul v4 Flash) requires SARVAM_API_KEY; showing text response instead.",
                code="TTS_UNCONFIGURED",
            )

        chunks = _split_tts_chunks(text, max_chars=2200)
        if not chunks:
            raise SarvamTtsError("Cannot synthesize empty response text.", code="EMPTY_TTS_TEXT")

        url = f"{self.settings.sarvam_base_url.rstrip('/')}/text-to-speech"
        headers = {"api-subscription-key": self.settings.sarvam_api_key}
        lang_code = TTS_LANGUAGE_MAP.get(language_mode, "en-IN")
        speaker = self.settings.sarvam_tts_speaker

        wav_segments: list[bytes] = []
        for chunk in chunks:
            seg_bytes = await self._synthesize_single_chunk(url, headers, chunk, lang_code, speaker)
            wav_segments.append(seg_bytes)

        merged = _merge_wav_segments(wav_segments) if len(wav_segments) > 1 else wav_segments[0]
        return SpeechSynthesisResult(
            audio_bytes=merged,
            mime_type="audio/wav",
            tts_provider="sarvam",
            tts_model=self.settings.sarvam_tts_model,
            speaker=speaker,
        )

    async def _synthesize_single_chunk(
        self,
        url: str,
        headers: dict[str, str],
        text_chunk: str,
        lang_code: str,
        speaker: str,
    ) -> bytes:
        last_exc: SarvamTtsError | None = None
        for attempt in range(2):
            try:
                resp = await self._post(
                    url,
                    headers,
                    {
                        "text": text_chunk,
                        "language_code": lang_code,
                        "model": self.settings.sarvam_tts_model,
                        "speaker": speaker,
                        "speech_sample_rate": 22050,
                        "output_audio_codec": "wav",
                        "pace": 1.0,
                    },
                )
            except (httpx.TimeoutException, httpx.HTTPError) as exc:
                last_exc = SarvamTtsError(
                    f"Sarvam TTS network/timeout error: {sanitize_error_message(exc)}",
                    code="TTS_TIMEOUT",
                )
                if attempt == 0:
                    await asyncio.sleep(0.35)
                    continue
                raise last_exc from exc

            if resp.status_code in {429, 502, 503, 504} and attempt == 0:
                await asyncio.sleep(0.35)
                continue
            if resp.status_code >= 400:
                raise SarvamTtsError(
                    f"Sarvam TTS error ({resp.status_code}): {sanitize_error_message(resp.text, max_len=200)}",
                    code="TTS_UPSTREAM_ERROR",
                )

            payload = resp.json() or {}
            audios = payload.get("audios") or []
            if not audios:
                raise SarvamTtsError("Sarvam TTS returned empty audio array.", code="TTS_EMPTY_RESPONSE")
            return base64.b64decode(audios[0])

        raise last_exc or SarvamTtsError("Sarvam TTS failed.")
