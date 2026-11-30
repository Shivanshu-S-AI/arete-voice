import io
import os
import struct
import wave
from dataclasses import dataclass

SUPPORTED_AUDIO_EXTENSIONS = {
    ".m4a",
    ".mp4",
    ".wav",
    ".webm",
    ".ogg",
    ".opus",
    ".mp3",
    ".aac",
    ".flac",
    ".3gp",
}

ALLOWED_AUDIO_MIME_PREFIXES = (
    "audio/",
    "video/mp4",
    "video/webm",
    "application/octet-stream",
)

MIN_AUDIO_BYTES = 512
MAX_AUDIO_BYTES = 25 * 1024 * 1024
MIN_DURATION_MS = 300


class AudioValidationError(Exception):
    def __init__(self, message: str, code: str = "INVALID_AUDIO") -> None:
        super().__init__(message)
        self.code = code


@dataclass
class ValidatedAudio:
    filename: str
    mime_type: str
    extension: str
    size_bytes: int
    duration_ms: int | None


def _check_wav_duration_and_silence(raw_bytes: bytes) -> tuple[int | None, bool]:
    try:
        with wave.open(io.BytesIO(raw_bytes), "rb") as wf:
            frames = wf.getnframes()
            rate = wf.getframerate() or 16000
            sampwidth = wf.getsampwidth()
            duration_ms = int((frames / rate) * 1000)
            sample_data = wf.readframes(min(frames, rate * 5))
            if sampwidth == 2 and len(sample_data) >= 2:
                count = len(sample_data) // 2
                samples = struct.unpack(f"<{count}h", sample_data[: count * 2])
                peak = max((abs(s) for s in samples), default=0)
                if peak < 25:
                    return duration_ms, True
            return duration_ms, False
    except (wave.Error, EOFError, ValueError, struct.error):
        return None, False


def validate_student_audio(
    *,
    raw_bytes: bytes,
    filename: str,
    mime_type: str | None,
    duration_ms: int | None = None,
) -> ValidatedAudio:
    clean_name = os.path.basename(filename or "recording.m4a")
    ext = os.path.splitext(clean_name)[1].lower() or ".m4a"
    if ext not in SUPPORTED_AUDIO_EXTENSIONS:
        raise AudioValidationError(
            f"Unsupported audio format '{ext}'. Recorded audio must be WAV, M4A, WEBM, OGG, MP3, AAC, or FLAC.",
            code="UNSUPPORTED_AUDIO_FORMAT",
        )

    size_bytes = len(raw_bytes)
    if size_bytes < MIN_AUDIO_BYTES:
        raise AudioValidationError(
            "Recorded audio is empty or too short. Please speak clearly and record again.",
            code="EMPTY_OR_SILENT_AUDIO",
        )
    if size_bytes > MAX_AUDIO_BYTES:
        raise AudioValidationError(
            "Audio recording exceeds 25 MB upload limit. Please keep turns concise.",
            code="AUDIO_TOO_LARGE",
        )

    normalized_mime = (mime_type or "audio/m4a").split(";")[0].strip().lower()
    if normalized_mime and not normalized_mime.startswith(ALLOWED_AUDIO_MIME_PREFIXES):
        raise AudioValidationError(
            f"Invalid audio MIME type '{normalized_mime}'.",
            code="INVALID_AUDIO_MIME",
        )

    resolved_duration = duration_ms
    if ext == ".wav" or normalized_mime in {"audio/wav", "audio/x-wav"}:
        wav_duration_ms, is_silent = _check_wav_duration_and_silence(raw_bytes)
        if is_silent:
            raise AudioValidationError(
                "Only silence was detected in the recording. Please check your microphone and speak again.",
                code="EMPTY_OR_SILENT_AUDIO",
            )
        if wav_duration_ms is not None:
            resolved_duration = wav_duration_ms

    if resolved_duration is not None and resolved_duration < MIN_DURATION_MS:
        raise AudioValidationError(
            "Recording was shorter than 0.3 seconds. Please hold your response slightly longer.",
            code="EMPTY_OR_SILENT_AUDIO",
        )

    return ValidatedAudio(
        filename=clean_name,
        mime_type=normalized_mime or "audio/m4a",
        extension=ext,
        size_bytes=size_bytes,
        duration_ms=resolved_duration,
    )
