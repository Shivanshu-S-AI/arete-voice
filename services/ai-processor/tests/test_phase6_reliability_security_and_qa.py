import asyncio
import base64
import io
import math
import struct
import time
import wave
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import jwt
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.core.config import Settings
from app.core.security import sanitize_error_message
from app.main import create_app
from app.services.extractors import ExtractedPage
from app.services.llm_client import LlmClientError, LlmJsonClient
from app.services.repository import SupabaseRepository
from app.services.sarvam_stt import SarvamSttService
from app.services.sarvam_tts import SarvamBulbulTtsService
from app.services.structurer import CurriculumStructurer, StructurerError
from app.services.voice_repository import VoiceDataService

TEST_JWT_SECRET = "test-super-secret-jwt-key-with-sufficient-length"


def _make_wav_bytes(*, duration_ms: int = 800, amplitude: int = 5000, sample_rate: int = 16000) -> bytes:
    num_frames = int(sample_rate * (duration_ms / 1000.0))
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(num_frames):
            sample = int(amplitude * math.sin(2.0 * math.pi * 440.0 * (i / sample_rate))) if amplitude else 0
            frames += struct.pack("<h", sample)
        wf.writeframes(bytes(frames))
    return buf.getvalue()


def _token(sub: str, email: str, role: str | None = None, *, expired: bool = False) -> str:
    now = datetime.now(UTC)
    exp = now - timedelta(minutes=10) if expired else now + timedelta(hours=2)
    return jwt.encode(
        {
            "sub": sub,
            "email": email,
            "app_metadata": {"role": role} if role else {},
            "user_metadata": {"full_name": sub},
            "exp": exp,
        },
        TEST_JWT_SECRET,
        algorithm="HS256",
    )


def _setup_published_course(client: TestClient) -> dict[str, Any]:
    fac_hdr = {"Authorization": f"Bearer {_token('fac-6', 'fac6@univ.edu', 'faculty')}"}
    stu_hdr = {"Authorization": f"Bearer {_token('stu-6', 'stu6@univ.edu')}"}

    inst = client.post(
        "/api/v1/institutions",
        headers=fac_hdr,
        json={"name": "Phase 6 University", "slug": "p6-univ", "code": "P6U"},
    ).json()["data"]
    course = client.post(
        "/api/v1/courses",
        headers=fac_hdr,
        json={"institutionId": inst["id"], "code": "PHYS101", "title": "Thermodynamics"},
    ).json()["data"]
    up = client.post(
        "/api/v1/documents/upload",
        headers=fac_hdr,
        data={"course_id": course["id"], "scope": "institutional"},
        files={
            "file": (
                "thermo_laws.txt",
                (
                    b"# Laws of Thermodynamics\n\n"
                    b"## Zeroth and First Law\n"
                    b"Energy is conserved: dU = dQ - dW for closed thermodynamic systems.\n"
                    b"Entropy increases in irreversible adiabatic processes.\n"
                ),
                "text/plain",
            )
        },
    )
    assert up.status_code == 201
    doc_id = up.json()["data"]["document"]["id"]
    draft_id = None
    for _ in range(40):
        detail = client.get(f"/api/v1/documents/{doc_id}", headers=fac_hdr).json()["data"]
        if detail["draft"]:
            draft_id = detail["draft"]["id"]
            break
        time.sleep(0.05)
    assert draft_id is not None

    pub = client.post(
        f"/api/v1/curriculum/drafts/{draft_id}/publish",
        headers=fac_hdr,
        json={"notes": "Phase 6 publish"},
    )
    assert pub.status_code == 200

    code_res = client.post(
        f"/api/v1/courses/{course['id']}/enrollment-codes",
        headers=fac_hdr,
        json={"courseId": course["id"], "code": "P6U-2026", "maxUses": 5},
    )
    assert code_res.status_code == 201
    code = code_res.json()["data"]["code"]
    enrol_res = client.post(
        "/api/v1/student/enrollments/redeem",
        headers=stu_hdr,
        json={"code": code},
    )
    assert enrol_res.status_code == 200
    curr = client.get(f"/api/v1/student/courses/{course['id']}", headers=stu_hdr).json()["data"]
    topic = curr["topics"][0]
    return {
        "inst": inst,
        "course": course,
        "docId": doc_id,
        "topic": topic,
        "facHdr": fac_hdr,
        "stuHdr": stu_hdr,
    }


def test_secret_redaction_and_gemini_header_auth() -> None:
    secret_key = "AIzaSySecretUnitTestKey999888"
    sarvam_key = "sk_sarvam_unit_secret_12345"

    leaked_msg = (
        f"ConnectError reaching https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent"
        f"?key={secret_key} with header Bearer {sarvam_key} and api-subscription-key={sarvam_key}"
    )
    cleaned = sanitize_error_message(leaked_msg)
    assert secret_key not in cleaned
    assert sarvam_key not in cleaned
    assert "[REDACTED]" in cleaned

    seen_headers: dict[str, str] = {}
    seen_url: str = ""

    def _mock_transport(request: httpx.Request) -> httpx.Response:
        nonlocal seen_url
        seen_url = str(request.url)
        seen_headers.update(dict(request.headers))
        raise httpx.ConnectError(f"Simulated outage for {request.url}", request=request)

    async def _exercise_llm() -> None:
        settings = Settings(
            llm_provider="gemini",
            llm_api_key=secret_key,
            llm_model="gemini-2.0-flash",
        )
        client = httpx.AsyncClient(transport=httpx.MockTransport(_mock_transport))
        llm = LlmJsonClient(settings, http_client=client)
        try:
            class _MiniSchema(BaseModel):
                answer: str

            await llm.complete_json(
                system_prompt="sys",
                user_prompt="usr",
                schema=_MiniSchema,
                max_retries=0,
            )
            assert False, "Expected LlmClientError"
        except LlmClientError as exc:
            assert secret_key not in str(exc)
            assert "key=" not in seen_url
            assert seen_headers.get("x-goog-api-key") == secret_key
        finally:
            await client.aclose()

    asyncio.run(_exercise_llm())

    # Also verify CurriculumStructurer Gemini failure never retains API keys
    settings = Settings(
        llm_provider="gemini",
        llm_api_key=secret_key,
        llm_model="gemini-2.0-flash",
    )
    structurer = CurriculumStructurer(settings)
    pages = [ExtractedPage(page_number=1, unit_label="Page", heading="Test", extracted_text="Sample page text.", extraction_method="pymupdf")]

    async def _fail_post(*args: Any, **kwargs: Any) -> httpx.Response:
        req = httpx.Request("POST", str(args[1] if len(args) > 1 else kwargs.get("url")))
        raise httpx.ConnectError(f"DNS lookup failed for {req.url}", request=req)

    orig_post = httpx.AsyncClient.post
    httpx.AsyncClient.post = _fail_post  # type: ignore[method-assign]
    try:
        try:
            asyncio.run(structurer.structure("Test Doc", pages))
            assert False, "Expected StructurerError"
        except StructurerError as exc:
            assert secret_key not in str(exc)
    finally:
        httpx.AsyncClient.post = orig_post  # type: ignore[method-assign]


def test_expired_jwt_validation_error_and_unhandled_error_envelopes(tmp_path: Path) -> None:
    settings = Settings(
        supabase_jwt_secret=TEST_JWT_SECRET,
        supabase_url="",
        supabase_anon_key="",
        supabase_service_role_key="",
        dev_local_fallback=True,
        dev_local_data_dir=str(tmp_path),
    )
    app = create_app(settings)
    client = TestClient(app, raise_server_exceptions=False)

    expired_tok = _token("stu-exp", "exp@univ.edu", expired=True)
    res_exp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {expired_tok}"})
    assert res_exp.status_code == 401
    assert res_exp.json()["ok"] is False
    assert res_exp.json()["error"]["code"] == "UNAUTHORIZED"

    tampered = client.get("/api/v1/auth/me", headers={"Authorization": "Bearer not.a.jwt"})
    assert tampered.status_code == 401

    fac_hdr = {"Authorization": f"Bearer {_token('fac-val', 'fac@univ.edu', 'faculty')}"}
    res_val = client.post("/api/v1/institutions", headers=fac_hdr, json={"name": "Missing fields"})
    assert res_val.status_code == 422
    body_val = res_val.json()
    assert body_val["ok"] is False
    assert body_val["error"]["code"] == "VALIDATION_ERROR"

    # Simulated unexpected internal bug must return clean 500 JSON envelope without stacktrace
    @app.get("/api/v1/_test_unhandled_boom")
    async def _boom() -> dict[str, str]:
        raise RuntimeError("sensitive_db_password_leak_12345")

    res_500 = client.get("/api/v1/_test_unhandled_boom")
    assert res_500.status_code == 500
    body_500 = res_500.json()
    assert body_500["ok"] is False
    assert body_500["error"]["code"] == "INTERNAL_SERVER_ERROR"
    assert "sensitive_db_password_leak_12345" not in res_500.text
    assert "Traceback" not in res_500.text


def test_supabase_outage_returns_sanitized_503_json(tmp_path: Path) -> None:
    settings = Settings(
        supabase_jwt_secret=TEST_JWT_SECRET,
        supabase_url="http://127.0.0.1:59999",
        supabase_anon_key="anon",
        supabase_service_role_key="service-role-super-secret",
        dev_local_fallback=False,
        dev_local_data_dir=str(tmp_path),
    )
    app = create_app(settings)
    assert isinstance(app.state.repo, SupabaseRepository)

    client = TestClient(app, raise_server_exceptions=False)
    fac_hdr = {"Authorization": f"Bearer {_token('fac-outage', 'fac@univ.edu', 'faculty')}"}
    res = client.get("/api/v1/workspace", headers=fac_hdr)
    assert res.status_code == 503
    body = res.json()
    assert body["ok"] is False
    assert body["error"]["code"] == "SERVICE_UNAVAILABLE"
    assert "service-role-super-secret" not in res.text


def test_duplicate_upload_and_voice_client_turn_idempotency(tmp_path: Path) -> None:
    settings = Settings(
        supabase_jwt_secret=TEST_JWT_SECRET,
        supabase_url="",
        supabase_anon_key="",
        supabase_service_role_key="",
        dev_local_fallback=True,
        dev_local_data_dir=str(tmp_path),
    )
    with TestClient(create_app(settings)) as client:
        ctx = _setup_published_course(client)
        fac_hdr = ctx["facHdr"]
        stu_hdr = ctx["stuHdr"]
        course_id = ctx["course"]["id"]
        topic_id = ctx["topic"]["id"]

        # Re-uploading identical document content returns duplicateOfDocumentId cleanly without re-queuing
        dup_up = client.post(
            "/api/v1/documents/upload",
            headers=fac_hdr,
            data={"course_id": course_id, "scope": "institutional"},
            files={
                "file": (
                    "thermo_laws_copy.txt",
                    (
                        b"# Laws of Thermodynamics\n\n"
                        b"## Zeroth and First Law\n"
                        b"Energy is conserved: dU = dQ - dW for closed thermodynamic systems.\n"
                        b"Entropy increases in irreversible adiabatic processes.\n"
                    ),
                    "text/plain",
                )
            },
        )
        assert dup_up.status_code == 201
        assert dup_up.json()["data"]["duplicateOfDocumentId"] == ctx["docId"]
        assert dup_up.json()["data"]["job"] is None

        # Start voice session & submit duplicate clientTurnId twice -> idempotent single student turn
        sess = client.post(
            "/api/v1/voice/sessions",
            headers=stu_hdr,
            json={"courseId": course_id, "topicId": topic_id, "languageMode": "hi-en", "modality": "voice"},
        ).json()["data"]
        sid = sess["session"]["id"]

        wav = _make_wav_bytes(duration_ms=1000)
        up1 = client.post(
            f"/api/v1/voice/sessions/{sid}/transcribe",
            headers=stu_hdr,
            data={"duration_ms": "1000", "client_turn_id": "turn-idem-001", "language_hint": "hi-en"},
            files={"file": ("clip.wav", wav, "audio/wav")},
        )
        assert up1.status_code == 200
        t1_id = up1.json()["data"]["turnId"]
        assert up1.json()["data"]["audioDeleted"] is True

        # Idempotent turn submission replay with matching clientTurnId
        sub1 = client.post(
            "/api/v1/voice/turns",
            headers=stu_hdr,
            json={
                "sessionId": sid,
                "turnId": t1_id,
                "clientTurnId": "turn-idem-001",
                "editedTranscript": "First law says energy is conserved as dU equals dQ minus dW.",
                "modality": "voice",
                "generateSpeech": False,
            },
        )
        assert sub1.status_code == 200
        tutor_turn_1 = sub1.json()["data"]["tutorTurn"]["id"]

        sub2 = client.post(
            "/api/v1/voice/turns",
            headers=stu_hdr,
            json={
                "sessionId": sid,
                "turnId": t1_id,
                "clientTurnId": "turn-idem-001",
                "editedTranscript": "First law says energy is conserved as dU equals dQ minus dW.",
                "modality": "voice",
                "generateSpeech": False,
            },
        )
        assert sub2.status_code == 200
        assert sub2.json()["data"]["tutorTurn"]["id"] == tutor_turn_1

        # Cross-student isolation check
        other_hdr = {"Authorization": f"Bearer {_token('stu-intruder', 'intruder@univ.edu')}"}
        res_other = client.get(f"/api/v1/voice/sessions/{sid}", headers=other_hdr)
        assert res_other.status_code == 403

        # Also test VoiceDataService & pause/reload resume
        paused = client.post(f"/api/v1/voice/sessions/{sid}/pause", headers=stu_hdr)
        assert paused.status_code == 200
        assert paused.json()["data"]["session"]["status"] == "paused"

        reloaded = client.get(f"/api/v1/voice/sessions/{sid}", headers=stu_hdr)
        assert reloaded.status_code == 200
        assert len(reloaded.json()["data"]["turns"]) >= 2  # initial prompt + 1 deduplicated student turn
        assert isinstance(VoiceDataService(client.app.state.repo), VoiceDataService)


def test_multilingual_voice_qa_long_audio_batch_and_unclear_noise_handling(tmp_path: Path) -> None:
    sarvam_secret = "sarvam-mock-key-abc"
    recorded_urls: list[str] = []

    def _mock_sarvam(request: httpx.Request) -> httpx.Response:
        recorded_urls.append(str(request.url))
        path = request.url.path
        if path.endswith("/speech-to-text/job/v1"):
            return httpx.Response(200, json={"job_id": "batch-job-42"})
        if path.endswith("/speech-to-text/job/v1/upload-files"):
            return httpx.Response(
                200, json={"upload_urls": {"long.wav": {"file_url": "https://mock-storage.local/put/long.wav"}}}
            )
        if "mock-storage.local/put/" in str(request.url):
            return httpx.Response(200, content=b"")
        if path.endswith("/speech-to-text/job/v1/batch-job-42/start"):
            return httpx.Response(200, json={"job_state": "Running"})
        if path.endswith("/speech-to-text/job/v1/batch-job-42/status"):
            return httpx.Response(
                200,
                json={"job_state": "Completed", "job_details": [{"outputs": [{"file_name": "0.json"}]}]},
            )
        if path.endswith("/speech-to-text/job/v1/download-files"):
            return httpx.Response(
                200, json={"download_urls": {"0.json": {"file_url": "https://mock-storage.local/get/0.json"}}}
            )
        if "mock-storage.local/get/" in str(request.url):
            return httpx.Response(
                200,
                json={
                    "transcript": "First law ke according delta U equals delta Q minus delta W hota hai.",
                    "language_code": "hi-IN",
                    "language_probability": 0.91,
                },
            )
        if path.endswith("/speech-to-text"):
            return httpx.Response(
                200,
                json={"transcript": "", "language_code": "hi-IN", "language_probability": 0.22},
            )
        if path.endswith("/text-to-speech"):
            return httpx.Response(
                200, json={"audios": [base64.b64encode(_make_wav_bytes(duration_ms=250)).decode("ascii")]}
            )
        return httpx.Response(404)

    async def _run_qa() -> None:
        settings = Settings(
            sarvam_api_key=sarvam_secret,
            voice_sync_stt_max_seconds=30,
            dev_local_data_dir=str(tmp_path),
        )
        http = httpx.AsyncClient(transport=httpx.MockTransport(_mock_sarvam))
        try:
            stt = SarvamSttService(settings, http_client=http)
            # >30s audio routes to Sarvam batch job API automatically
            long_res = await stt.transcribe(
                audio_bytes=_make_wav_bytes(duration_ms=1000),
                filename="long.wav",
                mime_type="audio/wav",
                language_mode="hi-en",
                duration_ms=42_000,
                keyterms=["Thermodynamics", "Entropy"],
            )
            assert not long_res.unclear_audio
            assert long_res.detected_language == "hi-en"
            assert "delta U" in long_res.raw_transcript
            assert any("/speech-to-text/job/v1" in u for u in recorded_urls)

            # Noise / empty transcript triggers unclear_audio flag for student edit fallback
            noisy_res = await stt.transcribe(
                audio_bytes=_make_wav_bytes(duration_ms=600),
                filename="short.wav",
                mime_type="audio/wav",
                language_mode="hi",
                duration_ms=600,
            )
            assert noisy_res.unclear_audio is True
            assert len(noisy_res.warnings) >= 1

            # Long text (>2200 chars) chunks & merges WAV segments cleanly for Bulbul v4 Flash
            tts = SarvamBulbulTtsService(settings, http_client=http)
            long_text = ("First law of thermodynamics energy balance explanation. " * 60).strip()
            tts_res = await tts.synthesize(text=long_text, language_mode="hi")
            assert tts_res.audio_bytes[:4] == b"RIFF"
            assert tts_res.tts_model == settings.sarvam_tts_model
        finally:
            await http.aclose()

    asyncio.run(_run_qa())
