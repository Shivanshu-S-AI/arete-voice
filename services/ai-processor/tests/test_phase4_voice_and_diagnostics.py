import asyncio
import base64
import io
import json
import math
import sqlite3
import struct
import wave
from pathlib import Path
from typing import Any

import httpx
import jwt
from fastapi.testclient import TestClient

from app.api.routes.voice import get_diagnostic_engine, get_stt_service, get_tts_service
from app.core.config import Settings
from app.main import create_app
from app.services.diagnostic_engine import DiagnosticReasoningEngine, compute_next_mastery_state
from app.services.llm_client import LlmJsonClient
from app.services.sarvam_stt import SarvamSttService
from app.services.sarvam_tts import SarvamBulbulTtsService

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


def _token(sub: str, email: str, role: str | None = None, name: str | None = None) -> str:
    app_meta = {"role": role} if role else {}
    return jwt.encode(
        {
            "sub": sub,
            "email": email,
            "app_metadata": app_meta,
            "user_metadata": {"full_name": name} if name else {},
        },
        TEST_JWT_SECRET,
        algorithm="HS256",
    )


def _setup_course_inside_client(client: TestClient) -> dict[str, Any]:
    fac_hdr = {"Authorization": f"Bearer {_token('fac-1', 'fac@univ.edu', 'faculty', 'Dr. Rao')}"}
    stu_a_hdr = {"Authorization": f"Bearer {_token('stu-a', 'stua@univ.edu', name='Kabir')}"}
    stu_b_hdr = {"Authorization": f"Bearer {_token('stu-b', 'stub@univ.edu', name='Diya')}"}

    inst = client.post(
        "/api/v1/institutions",
        headers=fac_hdr,
        json={"name": "Arete Inst", "slug": "arete-inst", "code": "ARETE1"},
    ).json()["data"]
    course = client.post(
        "/api/v1/courses",
        headers=fac_hdr,
        json={"institutionId": inst["id"], "code": "CS301", "title": "Operating Systems"},
    ).json()["data"]

    up = client.post(
        "/api/v1/documents/upload",
        headers=fac_hdr,
        data={"course_id": course["id"], "scope": "institutional"},
        files={
            "file": (
                "deadlocks.txt",
                (
                    b"# Process Synchronization and Deadlocks\n\n"
                    b"## Mutual Exclusion and Circular Wait\n"
                    b"A deadlock occurs when mutual exclusion, hold and wait, no preemption, and circular wait all hold.\n"
                    b"Banker's algorithm checks safe sequences before allocating resources.\n"
                ),
                "text/plain",
            )
        },
    )
    assert up.status_code == 201
    doc_id = up.json()["data"]["document"]["id"]

    draft_id = None
    for _ in range(50):
        detail = client.get(f"/api/v1/documents/{doc_id}", headers=fac_hdr).json()["data"]
        if detail["draft"]:
            draft_id = detail["draft"]["id"]
            break
        asyncio.run(asyncio.sleep(0.05))
    assert draft_id is not None

    pub = client.post(
        f"/api/v1/curriculum/drafts/{draft_id}/publish",
        headers=fac_hdr,
        json={"notes": "Publish OS unit"},
    )
    assert pub.status_code == 200

    client.post(
        f"/api/v1/courses/{course['id']}/enrollments",
        headers=fac_hdr,
        json={"email": "stua@univ.edu"},
    )
    code_res = client.post(
        f"/api/v1/courses/{course['id']}/enrollment-codes",
        headers=fac_hdr,
        json={"courseId": course["id"], "code": "OS2026"},
    ).json()["data"]
    assert code_res["code"] == "OS2026"

    redeem_a = client.post("/api/v1/student/enrollments/redeem", headers=stu_a_hdr, json={"code": "OS2026"})
    assert redeem_a.status_code == 200

    course_detail = client.get(f"/api/v1/student/courses/{course['id']}", headers=stu_a_hdr).json()["data"]
    topic = course_detail["topics"][0]
    objectives = [o for o in course_detail["learningObjectives"] if o["topicId"] == topic["id"]]

    return {
        "fac_hdr": fac_hdr,
        "stu_a_hdr": stu_a_hdr,
        "stu_b_hdr": stu_b_hdr,
        "course": course,
        "topic": topic,
        "objectives": objectives,
    }


def _make_app_and_settings(
    tmp_path: Path,
    *,
    sarvam_api_key: str = "",
    llm_provider: str = "dev_fallback",
    llm_api_key: str = "",
) -> tuple[Any, Settings]:
    settings = Settings(
        supabase_jwt_secret=TEST_JWT_SECRET,
        supabase_url="",
        supabase_anon_key="",
        supabase_service_role_key="",
        dev_local_fallback=True,
        dev_local_data_dir=str(tmp_path),
        sarvam_api_key=sarvam_api_key,
        llm_provider=llm_provider,
        llm_api_key=llm_api_key,
    )
    return create_app(settings), settings


def test_audio_validation_rejects_empty_silent_and_short_clips(tmp_path: Path) -> None:
    app, _settings = _make_app_and_settings(tmp_path)
    with TestClient(app) as client:
        ctx = _setup_course_inside_client(client)
        sess = client.post(
            "/api/v1/voice/sessions",
            headers=ctx["stu_a_hdr"],
            json={
                "courseId": ctx["course"]["id"],
                "topicId": ctx["topic"]["id"],
                "languageMode": "en",
                "learningMode": "diagnostic",
                "modality": "voice",
            },
        ).json()["data"]["session"]

        # 1. Empty upload -> rejected 400
        res_empty = client.post(
            f"/api/v1/voice/sessions/{sess['id']}/transcribe",
            headers=ctx["stu_a_hdr"],
            files={"file": ("empty.wav", b"", "audio/wav")},
        )
        assert res_empty.status_code == 400
        assert res_empty.json()["error"]["code"] == "EMPTY_OR_SILENT_AUDIO"

        # 2. Pure silence WAV -> rejected 400
        silent_wav = _make_wav_bytes(duration_ms=900, amplitude=0)
        res_silent = client.post(
            f"/api/v1/voice/sessions/{sess['id']}/transcribe",
            headers=ctx["stu_a_hdr"],
            data={"duration_ms": "900"},
            files={"file": ("silence.wav", silent_wav, "audio/wav")},
        )
        assert res_silent.status_code == 400
        assert res_silent.json()["error"]["code"] == "EMPTY_OR_SILENT_AUDIO"

        # 3. Clip under 300ms -> rejected 400
        tiny_wav = _make_wav_bytes(duration_ms=150, amplitude=4000)
        res_short = client.post(
            f"/api/v1/voice/sessions/{sess['id']}/transcribe",
            headers=ctx["stu_a_hdr"],
            files={"file": ("short.wav", tiny_wav, "audio/wav")},
        )
        assert res_short.status_code == 400
        assert res_short.json()["error"]["code"] == "EMPTY_OR_SILENT_AUDIO"


def test_sarvam_stt_sync_codemix_batch_and_tts_with_http_mocks(tmp_path: Path) -> None:
    observed_calls: list[dict[str, Any]] = []
    fake_wav_response = _make_wav_bytes(duration_ms=500, amplitude=3500)
    fake_wav_b64 = base64.b64encode(fake_wav_response).decode("ascii")

    async def sarvam_handler(request: httpx.Request) -> httpx.Response:
        observed_calls.append({"method": request.method, "url": str(request.url)})
        if request.url.host not in {"upload.local", "download.local"}:
            assert request.headers.get("api-subscription-key") == "test-sarvam-key"

        if request.url.path.endswith("/speech-to-text"):
            body_text = request.content.decode("latin1")
            assert "saaras:v4" in body_text
            assert "codemix" in body_text
            assert "keyterms" in body_text
            return httpx.Response(
                200,
                json={
                    "transcript": "Deadlock tab hota hai jab circular wait aur mutual exclusion hold karte hain",
                    "language_code": "hi-IN",
                    "language_probability": 0.91,
                },
            )

        if request.url.path.endswith("/speech-to-text/job/v1"):
            return httpx.Response(200, json={"job_id": "job-batch-1"})
        if request.url.path.endswith("/speech-to-text/job/v1/upload-files"):
            return httpx.Response(200, json={"upload_urls": {"long.wav": {"file_url": "https://upload.local/long.wav"}}})
        if request.url.host == "upload.local":
            return httpx.Response(200, json={"ok": True})
        if request.url.path.endswith("/speech-to-text/job/v1/job-batch-1/start"):
            return httpx.Response(200, json={"status": "Running"})
        if request.url.path.endswith("/speech-to-text/job/v1/job-batch-1/status"):
            return httpx.Response(200, json={"job_state": "Completed", "successful_files_count": 1})
        if request.url.path.endswith("/speech-to-text/job/v1/download-files"):
            payload = json.loads(request.content.decode("utf-8"))
            assert payload["job_id"] == "job-batch-1"
            return httpx.Response(200, json={"download_urls": {"0.json": {"file_url": "https://download.local/out.json"}}})
        if request.url.host == "download.local":
            return httpx.Response(
                200,
                json={
                    "transcript": "Long answer covering all four Coffman conditions carefully",
                    "language_code": "en-IN",
                    "language_probability": 0.94,
                },
            )
        if request.url.path.endswith("/text-to-speech"):
            payload = json.loads(request.content.decode("utf-8"))
            assert payload["model"] == "bulbul:v4-flash"
            assert payload["speaker"] == "kavya_hi_conversational"
            return httpx.Response(200, json={"audios": [fake_wav_b64]})
        return httpx.Response(404)

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(sarvam_handler))
    app, settings = _make_app_and_settings(tmp_path, sarvam_api_key="test-sarvam-key")
    stt_mock = SarvamSttService(settings, http_client=mock_http)
    tts_mock = SarvamBulbulTtsService(settings, http_client=mock_http)
    app.dependency_overrides[get_stt_service] = lambda: stt_mock
    app.dependency_overrides[get_tts_service] = lambda: tts_mock

    with TestClient(app) as client:
        ctx = _setup_course_inside_client(client)
        sess = client.post(
            "/api/v1/voice/sessions",
            headers=ctx["stu_a_hdr"],
            json={
                "courseId": ctx["course"]["id"],
                "topicId": ctx["topic"]["id"],
                "languageMode": "hi-en",
                "learningMode": "diagnostic",
                "modality": "voice",
            },
        ).json()["data"]["session"]

        # 1. Sync STT (<=30s) in codemix Hinglish with keyterms & zero permanent raw student audio
        good_wav = _make_wav_bytes(duration_ms=1200, amplitude=4500)
        tr = client.post(
            f"/api/v1/voice/sessions/{sess['id']}/transcribe",
            headers=ctx["stu_a_hdr"],
            data={"duration_ms": "1200", "client_turn_id": "turn-sync-1"},
            files={"file": ("answer.wav", good_wav, "audio/wav")},
        )
        assert tr.status_code == 200
        tr_data = tr.json()["data"]
        assert tr_data["sttModel"] == "saaras:v4"
        assert tr_data["sttMode"] == "codemix"
        assert tr_data["usedBatchPipeline"] is False
        assert tr_data["audioDeleted"] is True
        assert tr_data["turn"]["audioDeletedAt"] is not None
        assert tr_data["turn"]["audioStoragePath"] is None
        assert len(tr_data["keytermsUsed"]) >= 1

        # Verify raw student audio file was never stored in tmp_path
        conn = sqlite3.connect(tmp_path / "arete_dev.db")
        stored_path = conn.execute(
            "SELECT audio_storage_path, audio_deleted_at FROM session_turns WHERE id = ?",
            (tr_data["turnId"],),
        ).fetchone()
        conn.close()
        assert stored_path[0] is None
        assert stored_path[1] is not None

        # 2. Student edits transcript -> submits turn -> gets diagnostic response + Bulbul TTS audio
        turn_res = client.post(
            "/api/v1/voice/turns",
            headers=ctx["stu_a_hdr"],
            json={
                "sessionId": sess["id"],
                "turnId": tr_data["turnId"],
                "clientTurnId": "turn-sync-1",
                "modality": "voice",
                "transcriptText": tr_data["rawTranscript"],
                "editedTranscript": (
                    "Deadlock tab hota hai jab mutual exclusion, hold and wait, "
                    "no preemption aur circular wait charo conditions saath mein hold hoti hain."
                ),
                "generateSpeech": True,
            },
        )
        assert turn_res.status_code == 200
        t_data = turn_res.json()["data"]
        assert t_data["ttsAvailable"] is True
        assert t_data["ttsAudioUrl"].endswith(f"/api/v1/voice/turns/{t_data['tutorTurn']['id']}/audio")

        audio_dl = client.get(t_data["ttsAudioUrl"], headers=ctx["stu_a_hdr"])
        assert audio_dl.status_code == 200
        assert audio_dl.headers["content-type"].startswith("audio/wav")
        assert audio_dl.content == fake_wav_response

        # 3. Idempotency check: re-submitting same clientTurnId returns existing pair without duplicating
        replay = client.post(
            "/api/v1/voice/turns",
            headers=ctx["stu_a_hdr"],
            json={
                "sessionId": sess["id"],
                "clientTurnId": "turn-sync-1",
                "modality": "voice",
                "editedTranscript": "Duplicate submit",
            },
        )
        assert replay.status_code == 200
        assert replay.json()["data"]["idempotentReplay"] is True
        assert replay.json()["data"]["session"]["turnCount"] == 1

        # 4. Long audio (>30s via client duration_ms=42000) routes to batch STT job API
        batch_tr = client.post(
            f"/api/v1/voice/sessions/{sess['id']}/transcribe",
            headers=ctx["stu_a_hdr"],
            data={"duration_ms": "42000", "language_hint": "en", "client_turn_id": "turn-batch-2"},
            files={"file": ("long.webm", b"WEBM_FAKE_LONG_BYTES_" * 60, "audio/webm")},
        )
        assert batch_tr.status_code == 200, batch_tr.text
        b_data = batch_tr.json()["data"]
        assert b_data["usedBatchPipeline"] is True
        assert "Coffman" in b_data["rawTranscript"]
        assert any("/speech-to-text/job/v1/download-files" in c["url"] for c in observed_calls)


def test_llm_malformed_hallucination_guard_noise_mode_switch_tts_retry_and_isolation(
    tmp_path: Path,
) -> None:
    app, settings = _make_app_and_settings(
        tmp_path,
        sarvam_api_key="test-sarvam-key",
        llm_provider="dev_fallback",
    )
    llm_settings = Settings(
        supabase_jwt_secret=TEST_JWT_SECRET,
        supabase_url="",
        supabase_anon_key="",
        supabase_service_role_key="",
        dev_local_fallback=True,
        dev_local_data_dir=str(tmp_path),
        sarvam_api_key="test-sarvam-key",
        llm_provider="openai",
        llm_api_key="test-openai-key",
    )

    with TestClient(app) as client:
        ctx = _setup_course_inside_client(client)
        obj = ctx["objectives"][0]

        # Configure scripted LLM HTTP mock:
        # Call 1: returns malformed JSON (triggers deterministic curriculum fallback cleanly)
        # Call 2: returns valid structured JSON with a HALLUCINATED objective ID alongside real one
        llm_call_count = 0

        async def llm_handler(request: httpx.Request) -> httpx.Response:
            nonlocal llm_call_count
            llm_call_count += 1
            if llm_call_count == 1:
                return httpx.Response(200, json={"choices": [{"message": {"content": "{not-valid-json"}}]})
            content = {
                "studentResponseText": "Strong insight on mutual exclusion! What happens when circular wait breaks?",
                "responseLanguage": "en",
                "conversationIntent": "confirm_concept",
                "learningMode": "diagnostic",
                "questionRequired": True,
                "nextQuestion": "What happens when circular wait breaks?",
                "relevantObjectiveIds": [obj["id"], "00000000-0000-0000-0000-hallucinated"],
                "candidateEvidence": [
                    {
                        "objectiveId": obj["id"],
                        "classification": "demonstrated",
                        "confidenceScore": 0.91,
                        "reasoningSummary": "Student clearly explained mutual exclusion and circular wait.",
                    },
                    {
                        "objectiveId": "00000000-0000-0000-0000-hallucinated",
                        "classification": "demonstrated",
                        "confidenceScore": 0.99,
                        "reasoningSummary": "Hallucinated objective must be stripped.",
                    },
                ],
                "supportingResponseRefs": [],
                "sourcePages": [1],
                "sufficientEvidenceToEnd": False,
            }
            return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(content)}}]})

        tts_should_fail = True
        fake_wav_b64 = base64.b64encode(_make_wav_bytes(duration_ms=400, amplitude=3000)).decode("ascii")

        async def tts_handler(request: httpx.Request) -> httpx.Response:
            if tts_should_fail:
                return httpx.Response(503, json={"error": "upstream busy"})
            return httpx.Response(200, json={"audios": [fake_wav_b64]})

        llm_http = httpx.AsyncClient(transport=httpx.MockTransport(llm_handler))
        tts_http = httpx.AsyncClient(transport=httpx.MockTransport(tts_handler))
        app.dependency_overrides[get_diagnostic_engine] = lambda: DiagnosticReasoningEngine(
            llm_settings, llm_client=LlmJsonClient(llm_settings, http_client=llm_http)
        )
        app.dependency_overrides[get_tts_service] = lambda: SarvamBulbulTtsService(
            settings, http_client=tts_http
        )

        # Student A uploads supplementary notes to test RAG inclusion without cross-student leakage
        sup = client.post(
            "/api/v1/documents/upload",
            headers=ctx["stu_a_hdr"],
            data={"course_id": ctx["course"]["id"], "scope": "student_supplementary"},
            files={"file": ("my_os_notes.txt", b"Coffman deadlock circular wait prevention notes.\n", "text/plain")},
        )
        assert sup.status_code == 201

        start_res = client.post(
            "/api/v1/voice/sessions",
            headers=ctx["stu_a_hdr"],
            json={
                "courseId": ctx["course"]["id"],
                "topicId": ctx["topic"]["id"],
                "languageMode": "en",
                "learningMode": "teaching",
                "maxTurns": 4,
            },
        )
        assert start_res.status_code == 201
        sess_id = start_res.json()["data"]["session"]["id"]

        # 1. Noisy short transcript -> clarify_noise with ZERO mastery evidence emitted
        noise_turn = client.post(
            "/api/v1/voice/turns",
            headers=ctx["stu_a_hdr"],
            json={"sessionId": sess_id, "modality": "text", "transcriptText": "uh"},
        )
        assert noise_turn.status_code == 200
        assert noise_turn.json()["data"]["structuredResponse"]["conversationIntent"] == "clarify_noise"
        assert noise_turn.json()["data"]["structuredResponse"]["candidateEvidence"] == []

        # 2. Pause & resume persistence check + mode switch teaching -> diagnostic
        paused = client.post(f"/api/v1/voice/sessions/{sess_id}/pause", headers=ctx["stu_a_hdr"])
        assert paused.status_code == 200
        assert paused.json()["data"]["session"]["status"] == "paused"

        switched = client.post(
            f"/api/v1/voice/sessions/{sess_id}/mode",
            headers=ctx["stu_a_hdr"],
            json={"learningMode": "diagnostic"},
        )
        assert switched.status_code == 200
        assert switched.json()["data"]["session"]["learningMode"] == "diagnostic"

        resumed = client.post(f"/api/v1/voice/sessions/{sess_id}/resume", headers=ctx["stu_a_hdr"])
        assert resumed.status_code == 200
        assert resumed.json()["data"]["session"]["status"] == "active"

        # 3. Malformed LLM JSON + TTS 503 failure -> graceful fallback + ttsAvailable=False + TTS retry works!
        t2 = client.post(
            "/api/v1/voice/turns",
            headers=ctx["stu_a_hdr"],
            json={
                "sessionId": sess_id,
                "modality": "text",
                "transcriptText": "Deadlock uses mutual exclusion and Banker algorithm checks safe sequences.",
                "generateSpeech": True,
            },
        )
        assert t2.status_code == 200
        t2_data = t2.json()["data"]
        assert t2_data["structuredResponse"]["providerMetadata"]["isFallback"] is True
        assert t2_data["ttsAvailable"] is False
        assert t2_data["ttsError"] is not None

        # Retry TTS after transient provider outage resolves
        tts_should_fail = False
        retry_res = client.post(
            f"/api/v1/voice/turns/{t2_data['tutorTurn']['id']}/tts",
            headers=ctx["stu_a_hdr"],
        )
        assert retry_res.status_code == 200
        assert retry_res.json()["data"]["ttsAvailable"] is True
        assert retry_res.json()["data"]["ttsAudioUrl"].endswith("/audio")

        # 4. Valid LLM JSON with hallucinated objective ID -> hallucinated ID stripped; real objective persisted!
        t3 = client.post(
            "/api/v1/voice/turns",
            headers=ctx["stu_a_hdr"],
            json={
                "sessionId": sess_id,
                "modality": "text",
                "transcriptText": "Circular wait and mutual exclusion cause processes to wait forever unless broken.",
                "generateSpeech": False,
            },
        )
        assert t3.status_code == 200
        t3_struct = t3.json()["data"]["structuredResponse"]
        assert "00000000-0000-0000-0000-hallucinated" not in t3_struct["relevantObjectiveIds"]
        assert all(ev["objectiveId"] == obj["id"] for ev in t3_struct["candidateEvidence"])

        # 5. Stopping policy via maxTurns=4 auto-completes session and builds diagnostic report + updates progress
        t4 = client.post(
            "/api/v1/voice/turns",
            headers=ctx["stu_a_hdr"],
            json={
                "sessionId": sess_id,
                "modality": "text",
                "transcriptText": "Breaking circular wait via resource ordering resolves the deadlock safely.",
                "generateSpeech": False,
            },
        )
        assert t4.status_code == 200
        t4_data = t4.json()["data"]
        assert t4_data["session"]["status"] == "completed"
        assert t4_data["autoCompletedReport"] is not None
        assert t4_data["autoCompletedReport"]["insufficientEvidenceFlag"] is False

        progress = client.get("/api/v1/student/progress", headers=ctx["stu_a_hdr"])
        assert progress.status_code == 200
        assert len(progress.json()["data"]["reports"]) == 1

        # 6. Cross-student 403 isolation: Student B cannot inspect, pause, or download audio from Student A
        for method, path in (
            ("GET", f"/api/v1/voice/sessions/{sess_id}"),
            ("POST", f"/api/v1/voice/sessions/{sess_id}/pause"),
            ("GET", f"/api/v1/voice/turns/{t2_data['tutorTurn']['id']}/audio"),
        ):
            iso_res = client.request(method, path, headers=ctx["stu_b_hdr"])
            assert iso_res.status_code == 403

        # 7. Spoken-intent resolution endpoint matches authorized student curriculum & handles ambiguity cleanly
        ri_ok = client.post(
            "/api/v1/voice/resolve-intent",
            data={"utterance": "Let's review deadlock resource ordering"},
            headers=ctx["stu_a_hdr"],
        )
        assert ri_ok.status_code == 200
        ri_data = ri_ok.json()["data"]
        assert ri_data["status"] == "resolved"
        assert ri_data["topicId"] == obj["topicId"]

        ri_amb = client.post(
            "/api/v1/voice/resolve-intent",
            data={"utterance": "something completely unrelated"},
            headers=ctx["stu_a_hdr"],
        )
        assert ri_amb.status_code == 200
        assert ri_amb.json()["data"]["status"] == "ambiguous"
        assert ri_amb.json()["data"]["topicId"] is None

        # Non-enrolled student B must not resolve Student A's course topic
        ri_b = client.post(
            "/api/v1/voice/resolve-intent",
            data={"utterance": "deadlock"},
            headers=ctx["stu_b_hdr"],
        )
        assert ri_b.status_code == 200
        assert ri_b.json()["data"]["topicId"] is None


def test_deterministic_mastery_state_machine_transitions() -> None:
    # 1. Partial reasoning -> emerging
    s1 = compute_next_mastery_state(
        None,
        [{"classification": "incomplete_reasoning", "confidenceScore": 0.6, "createdAt": "2026-01-01T00:00:00Z"}],
    )
    assert s1["state"] == "emerging"

    # 2. Suspected misconception -> uncertain
    s2 = compute_next_mastery_state(
        "emerging",
        [
            {"classification": "incomplete_reasoning", "confidenceScore": 0.6, "createdAt": "2026-01-01T00:00:00Z"},
            {"classification": "possible_misconception", "confidenceScore": 0.75, "createdAt": "2026-01-01T00:01:00Z"},
        ],
    )
    assert s2["state"] == "uncertain"

    # 3. Repeated high-confidence demonstrated -> demonstrated
    s3 = compute_next_mastery_state(
        "uncertain",
        [
            {"classification": "possible_misconception", "confidenceScore": 0.75, "createdAt": "2026-01-01T00:01:00Z"},
            {"classification": "demonstrated", "confidenceScore": 0.88, "createdAt": "2026-01-01T00:02:00Z"},
            {"classification": "demonstrated", "confidenceScore": 0.90, "createdAt": "2026-01-01T00:03:00Z"},
        ],
    )
    assert s3["state"] == "demonstrated"


def test_sanitize_structured_output_always_includes_followup_question() -> None:
    from app.schemas.contracts import StructuredDiagnosticLLMOutput
    from app.services.diagnostic_engine import _sanitize_structured_output

    raw = StructuredDiagnosticLLMOutput(
        student_response_text="Inertia isn't a force itself. Let's think about the actual forces during a sudden stop.",
        response_language="en",
        conversation_intent="probe",
        learning_mode="diagnostic",
        question_required=True,
        next_question="What happens to your upper body when the bus wheels stop?",
        relevant_objective_ids=["obj-1"],
        candidate_evidence=[],
        supporting_response_refs=[],
        source_pages=[],
        sufficient_evidence_to_end=False,
    )
    sanitized = _sanitize_structured_output(
        raw,
        valid_objective_ids={"obj-1"},
        valid_pages=set(),
        requested_mode="diagnostic",
        next_turn_number=2,
        max_turns=10,
        fallback_question="Fallback?",
    )
    assert sanitized.student_response_text.endswith(
        "What happens to your upper body when the bus wheels stop?"
    )

    raw_no_q = StructuredDiagnosticLLMOutput(
        student_response_text="Half right, gravity pulls downward.",
        response_language="en",
        conversation_intent="probe",
        learning_mode="diagnostic",
        question_required=False,
        next_question=None,
        relevant_objective_ids=["obj-1"],
        candidate_evidence=[],
        supporting_response_refs=[],
        source_pages=[],
        sufficient_evidence_to_end=False,
    )
    sanitized2 = _sanitize_structured_output(
        raw_no_q,
        valid_objective_ids={"obj-1"},
        valid_pages=set(),
        requested_mode="diagnostic",
        next_turn_number=2,
        max_turns=10,
        fallback_question="Which direction does inertia keep passengers moving?",
    )
    assert sanitized2.student_response_text.endswith(
        "Which direction does inertia keep passengers moving?"
    )
    assert sanitized2.question_required is True
