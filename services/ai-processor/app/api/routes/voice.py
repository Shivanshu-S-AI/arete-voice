import re
import time
from typing import Annotated, Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status

from app.core.auth import AuthenticatedActor, get_current_actor
from app.core.config import Settings, get_settings
from app.core.deps import get_repo
from app.schemas.contracts import (
    ApiResponse,
    CompleteVoiceSessionRequest,
    StartVoiceSessionRequest,
    SubmitVoiceTurnRequest,
    SwitchSessionModeRequest,
)
from app.services.audio_validation import AudioValidationError, validate_student_audio
from app.services.diagnostic_engine import DiagnosticReasoningEngine
from app.services.repository import AreteRepository, RepositoryError
from app.services.retrieval import AcademicContextRetriever
from app.services.sarvam_stt import SarvamSttError, SarvamSttService, build_technical_keyterms
from app.services.sarvam_tts import SarvamBulbulTtsService, SarvamTtsError, TtsSynthesizer
from app.services.student_repository import StudentDataService
from app.services.voice_repository import VoiceDataService

router = APIRouter(prefix="/voice", tags=["voice-tutoring"])


def get_stt_service(settings: Annotated[Settings, Depends(get_settings)]) -> SarvamSttService:
    return SarvamSttService(settings)


def get_tts_service(settings: Annotated[Settings, Depends(get_settings)]) -> TtsSynthesizer:
    return SarvamBulbulTtsService(settings)


def get_diagnostic_engine(
    settings: Annotated[Settings, Depends(get_settings)],
) -> DiagnosticReasoningEngine:
    return DiagnosticReasoningEngine(settings)


def _assert_student_caller(actor: AuthenticatedActor) -> None:
    if actor.role in {"faculty", "institution_admin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Voice tutoring sessions are restricted to enrolled student accounts.",
        )


def _svc(repo: AreteRepository) -> VoiceDataService:
    return VoiceDataService(repo)


async def _attempt_tts_for_turn(
    *,
    tts: TtsSynthesizer,
    voice_svc: VoiceDataService,
    session: dict[str, Any],
    turn_id: str,
    text: str,
    language: str,
) -> tuple[str | None, bool, str | None, str | None]:
    if not text.strip():
        return None, False, "Empty response text.", None
    try:
        tts_res = await tts.synthesize(text=text, language_mode=language)
        url = await voice_svc.save_turn_tts_audio(
            session=session,
            turn_id=turn_id,
            wav_bytes=tts_res.audio_bytes,
        )
        return url, True, None, tts_res.tts_model
    except SarvamTtsError as exc:
        return None, False, str(exc), None


@router.post("/sessions", response_model=ApiResponse[dict[str, Any]], status_code=201)
async def start_voice_session(
    payload: StartVoiceSessionRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    tts: Annotated[TtsSynthesizer, Depends(get_tts_service)],
) -> ApiResponse[dict[str, Any]]:
    _assert_student_caller(actor)
    voice_svc = _svc(repo)
    detail = await voice_svc.start_session(
        student_id=actor.user_id,
        course_id=payload.course_id,
        topic_id=payload.topic_id,
        language_mode=payload.language_mode,
        learning_mode=payload.learning_mode,
        modality=payload.modality,
        selected_objective_ids=payload.selected_objective_ids,
        max_turns=payload.max_turns,
    )

    # Best-effort TTS for the opening tutor prompt so voice sessions start immediately with audio
    opening_turn = detail["turns"][0] if detail.get("turns") else None
    if opening_turn and payload.modality != "text_fallback":
        url, ok, err, _model = await _attempt_tts_for_turn(
            tts=tts,
            voice_svc=voice_svc,
            session=detail["session"],
            turn_id=opening_turn["id"],
            text=opening_turn.get("assistantResponseText") or "",
            language=payload.language_mode,
        )
        opening_turn["ttsAudioUrl"] = url
        detail["ttsAvailable"] = ok
        detail["ttsError"] = err
    else:
        detail["ttsAvailable"] = False
        detail["ttsError"] = None

    return ApiResponse(ok=True, data=detail, error=None)


@router.get("/sessions", response_model=ApiResponse[dict[str, Any]])
async def list_voice_sessions(
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    course_id: str | None = None,
    topic_id: str | None = None,
) -> ApiResponse[dict[str, Any]]:
    _assert_student_caller(actor)
    sessions = await _svc(repo).list_sessions(
        student_id=actor.user_id,
        course_id=course_id,
        topic_id=topic_id,
    )
    return ApiResponse(ok=True, data={"sessions": sessions}, error=None)


@router.get("/sessions/{session_id}", response_model=ApiResponse[dict[str, Any]])
async def get_voice_session(
    session_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    _assert_student_caller(actor)
    detail = await _svc(repo).get_session_detail(actor.user_id, session_id)
    return ApiResponse(ok=True, data=detail, error=None)


@router.post("/sessions/{session_id}/pause", response_model=ApiResponse[dict[str, Any]])
async def pause_voice_session(
    session_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    _assert_student_caller(actor)
    detail = await _svc(repo).update_session_status(
        student_id=actor.user_id, session_id=session_id, new_status="paused"
    )
    return ApiResponse(ok=True, data=detail, error=None)


@router.post("/sessions/{session_id}/resume", response_model=ApiResponse[dict[str, Any]])
async def resume_voice_session(
    session_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    _assert_student_caller(actor)
    detail = await _svc(repo).update_session_status(
        student_id=actor.user_id, session_id=session_id, new_status="active"
    )
    return ApiResponse(ok=True, data=detail, error=None)


@router.post("/sessions/{session_id}/mode", response_model=ApiResponse[dict[str, Any]])
async def switch_voice_session_mode(
    session_id: str,
    payload: SwitchSessionModeRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> ApiResponse[dict[str, Any]]:
    _assert_student_caller(actor)
    detail = await _svc(repo).switch_learning_mode(
        student_id=actor.user_id,
        session_id=session_id,
        learning_mode=payload.learning_mode,
    )
    return ApiResponse(ok=True, data=detail, error=None)


@router.post("/sessions/{session_id}/complete", response_model=ApiResponse[dict[str, Any]])
async def complete_voice_session(
    session_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    payload: CompleteVoiceSessionRequest | None = None,
) -> ApiResponse[dict[str, Any]]:
    _assert_student_caller(actor)
    reason = payload.reason if payload and payload.reason else "student_completed"
    detail = await _svc(repo).complete_session(
        student_id=actor.user_id,
        session_id=session_id,
        reason=reason,
    )
    return ApiResponse(
        ok=True,
        data={
            "session": detail["session"],
            "report": detail.get("report"),
            "masteryStates": detail["masteryStates"],
            **detail,
        },
        error=None,
    )


@router.post("/sessions/{session_id}/transcribe", response_model=ApiResponse[dict[str, Any]])
async def transcribe_session_audio(
    session_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    settings: Annotated[Settings, Depends(get_settings)],
    stt: Annotated[SarvamSttService, Depends(get_stt_service)],
    file: Annotated[UploadFile, File(...)],
    duration_ms: Annotated[int | None, Form()] = None,
    language_hint: Annotated[str | None, Form()] = None,
    client_turn_id: Annotated[str | None, Form()] = None,
) -> ApiResponse[dict[str, Any]]:
    _assert_student_caller(actor)
    voice_svc = _svc(repo)
    detail = await voice_svc.get_session_detail(actor.user_id, session_id)
    session = detail["session"]
    if session["status"] == "completed":
        raise RepositoryError("Cannot record turns into a completed session.", 409, "SESSION_COMPLETED")

    raw_bytes = await file.read()
    try:
        validated = validate_student_audio(
            raw_bytes=raw_bytes,
            filename=file.filename or "recording.m4a",
            mime_type=file.content_type,
            duration_ms=duration_ms,
        )
    except AudioValidationError as exc:
        raise RepositoryError(str(exc), 400, exc.code) from exc
    finally:
        # Clear upload handle promptly; raw student audio is never stored permanently
        await file.close()

    keyterms = build_technical_keyterms(
        topic_title=detail["topic"]["title"],
        objectives=detail["objectives"],
    )
    eff_lang = language_hint or session["languageMode"]

    try:
        stt_result = await stt.transcribe(
            audio_bytes=raw_bytes,
            filename=validated.filename,
            mime_type=validated.mime_type,
            language_mode=eff_lang,
            duration_ms=validated.duration_ms,
            keyterms=keyterms,
        )
    except SarvamSttError as exc:
        raise RepositoryError(str(exc), exc.status_code, exc.code) from exc
    finally:
        # Drop reference to raw audio bytes immediately after STT completes
        del raw_bytes

    turn = await voice_svc.create_transcribed_student_turn(
        student_id=actor.user_id,
        session_id=session_id,
        raw_transcript=stt_result.raw_transcript,
        confidence=stt_result.confidence,
        detected_language=stt_result.detected_language or eff_lang,
        duration_ms=validated.duration_ms,
        client_turn_id=client_turn_id,
        learning_mode=session.get("learningMode") or "diagnostic",
    )

    return ApiResponse(
        ok=True,
        data={
            "turnId": turn["id"],
            "sessionId": session_id,
            "turn": turn,
            "rawTranscript": stt_result.raw_transcript,
            "transcript": stt_result.raw_transcript,
            "confidence": stt_result.confidence,
            "detectedLanguage": stt_result.detected_language or eff_lang,
            "unclearAudio": stt_result.unclear_audio,
            "needsClarification": stt_result.unclear_audio,
            "isFallback": stt_result.is_fallback,
            "sttAvailable": not stt_result.is_fallback,
            "sttProvider": stt_result.stt_provider,
            "sttModel": stt_result.stt_model or settings.sarvam_stt_model,
            "sttMode": "codemix" if eff_lang == "hi-en" else "transcribe",
            "usedBatchPipeline": bool(
                validated.duration_ms and validated.duration_ms > settings.voice_sync_stt_max_seconds * 1000
            ),
            "warnings": stt_result.warnings,
            "keytermsUsed": stt_result.keyterms_used,
            "fallbackReason": stt_result.warnings[0] if stt_result.is_fallback and stt_result.warnings else None,
            "audioDeleted": True,
            "rawAudioDeleted": True,
        },
        error=None,
    )


@router.post("/turns", response_model=ApiResponse[dict[str, Any]])
async def submit_voice_turn(
    payload: SubmitVoiceTurnRequest,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    settings: Annotated[Settings, Depends(get_settings)],
    tts: Annotated[TtsSynthesizer, Depends(get_tts_service)],
    engine: Annotated[DiagnosticReasoningEngine, Depends(get_diagnostic_engine)],
) -> ApiResponse[dict[str, Any]]:
    _assert_student_caller(actor)
    started_perf = time.perf_counter()
    voice_svc = _svc(repo)

    # Idempotent replay if the same clientTurnId already finished processing
    if payload.client_turn_id:
        existing_pair = await voice_svc.find_completed_pair_by_client_id(
            payload.session_id, payload.client_turn_id
        )
        if existing_pair:
            detail = await voice_svc.get_session_detail(actor.user_id, payload.session_id)
            t_turn = existing_pair[1]
            sig = t_turn.get("diagnosticSignal") or {}
            structured_replay = {
                "studentResponseText": t_turn.get("assistantResponseText") or "",
                "responseLanguage": t_turn.get("detectedLanguage") or detail["session"]["languageMode"],
                "conversationIntent": sig.get("conversationIntent") or "probe",
                "learningMode": t_turn.get("learningMode") or detail["session"].get("learningMode") or "diagnostic",
                "questionRequired": bool(sig.get("questionRequired", True)),
                "nextQuestion": sig.get("nextQuestion"),
                "relevantObjectiveIds": sig.get("relevantObjectiveIds") or [],
                "candidateEvidence": [],
                "supportingResponseRefs": t_turn.get("citedChunkIds") or [],
                "sourceReferences": [
                    {
                        "documentId": p["documentId"],
                        "documentTitle": p.get("documentTitle"),
                        "scope": p.get("scope"),
                        "page": p.get("pageNumber") or 1,
                        "unitLabel": p.get("unitLabel"),
                    }
                    for p in (t_turn.get("citedPages") or [])
                ],
                "sufficientEvidenceToEnd": bool(sig.get("sufficientEvidenceToEnd", False)),
                "stoppingReason": sig.get("stoppingReason"),
                "providerMetadata": {"aiProvider": "cached", "aiModel": "idempotent_replay", "isFallback": False},
            }
            return ApiResponse(
                ok=True,
                data={
                    "session": detail["session"],
                    "studentTurn": existing_pair[0],
                    "tutorTurn": t_turn,
                    "structuredResponse": structured_replay,
                    "masteryStates": detail["masteryStates"],
                    "sourceReferences": structured_replay["sourceReferences"],
                    "autoCompletedReport": detail.get("report"),
                    "ttsAvailable": bool(t_turn.get("ttsAudioUrl")),
                    "ttsAudioUrl": t_turn.get("ttsAudioUrl"),
                    "ttsError": None,
                    "idempotentReplay": True,
                },
                error=None,
            )

    detail = await voice_svc.get_session_detail(actor.user_id, payload.session_id)
    session = detail["session"]
    if session["status"] == "completed":
        raise RepositoryError("Voice session is already completed.", 409, "SESSION_COMPLETED")
    if session["status"] == "paused":
        # Submitting a turn resumes a paused session smoothly
        await voice_svc.update_session_status(
            student_id=actor.user_id, session_id=session["id"], new_status="active"
        )

    raw_text = (payload.transcript_text or "").strip()
    edited_text = (payload.edited_transcript or "").strip() or None
    submitted_text = edited_text or raw_text
    if not submitted_text:
        raise RepositoryError(
            "Provide a transcript or explanation before submitting this turn.",
            400,
            "EMPTY_TRANSCRIPT",
        )

    effective_lang = payload.language_hint or session["languageMode"]
    effective_mode = payload.learning_mode or session.get("learningMode") or "diagnostic"
    next_turn_number = int(session.get("turnCount") or 0) + 1
    max_turns = int(session.get("maxTurns") or settings.voice_default_max_turns)

    retriever = AcademicContextRetriever(settings, repo)
    retrieved_refs = await retriever.retrieve_for_turn(
        student_id=actor.user_id,
        course_id=session["courseId"],
        topic_id=session["topicId"],
        query=submitted_text,
        limit=6,
    )

    diag_output, model_meta = await engine.evaluate_turn(
        course=detail["course"],
        topic=detail["topic"],
        objectives=detail["objectives"],
        mastery_states=detail["masteryStates"],
        recent_turns=detail["turns"],
        retrieved_refs=retrieved_refs,
        student_input=submitted_text,
        language_mode=effective_lang,
        learning_mode=effective_mode,
        selected_objective_ids=session.get("selectedObjectiveIds") or [],
        next_turn_number=next_turn_number,
        max_turns=max_turns,
    )

    latency_ms = int((time.perf_counter() - started_perf) * 1000)
    student_turn, tutor_turn, updated_mastery = await voice_svc.persist_turn_pair_and_evidence(
        session=session,
        existing_turn_id=payload.turn_id,
        client_turn_id=payload.client_turn_id,
        modality=payload.modality,
        raw_transcript=raw_text or submitted_text,
        edited_transcript=edited_text,
        submitted_text=submitted_text,
        duration_ms=payload.duration_ms,
        effective_mode=diag_output.learning_mode,
        language_mode=effective_lang,
        diagnostic_output=diag_output,
        retrieved_refs=retrieved_refs,
        latency_ms=latency_ms,
    )

    tts_available = False
    tts_error: str | None = None
    tts_url: str | None = None
    if payload.generate_speech:
        tts_url, tts_available, tts_error, _tts_model = await _attempt_tts_for_turn(
            tts=tts,
            voice_svc=voice_svc,
            session=session,
            turn_id=tutor_turn["id"],
            text=diag_output.student_response_text,
            language=diag_output.response_language,
        )
        tutor_turn["ttsAudioUrl"] = tts_url

    diagnostic_report = None
    if diag_output.sufficient_evidence_to_end:
        completed_detail = await voice_svc.complete_session(
            student_id=actor.user_id,
            session_id=session["id"],
            reason=diag_output.stopping_reason or "sufficient_evidence",
            model_metadata=model_meta,
        )
        updated_session = completed_detail["session"]
        diagnostic_report = completed_detail.get("report")
        updated_mastery = completed_detail["masteryStates"]
    else:
        updated_session = (await voice_svc.get_session_detail(actor.user_id, session["id"]))["session"]

    structured_payload = diag_output.model_dump(by_alias=True)
    source_refs_formatted = [
        {
            "documentId": r["documentId"],
            "documentTitle": r["documentTitle"],
            "scope": r["scope"],
            "page": r.get("pageNumber") or 1,
            "unitLabel": r.get("unitLabel"),
            "excerpt": r.get("excerpt"),
        }
        for r in retrieved_refs
    ]
    structured_payload["sourceReferences"] = source_refs_formatted
    structured_payload["providerMetadata"] = {
        "aiProvider": model_meta.get("provider", "dev_fallback"),
        "aiModel": model_meta.get("model", "curriculum_heuristic_v1"),
        "isFallback": bool(model_meta.get("isFallback", True)),
    }

    return ApiResponse(
        ok=True,
        data={
            "session": updated_session,
            "studentTurn": student_turn,
            "tutorTurn": tutor_turn,
            "structuredResponse": structured_payload,
            "masteryStates": updated_mastery,
            "sourceReferences": source_refs_formatted,
            "autoCompletedReport": diagnostic_report,
            "diagnosticReport": diagnostic_report,
            "ttsAvailable": tts_available,
            "ttsAudioUrl": tts_url,
            "ttsError": tts_error,
            "modelMetadata": model_meta,
            "idempotentReplay": False,
        },
        error=None,
    )


@router.post("/turns/{turn_id}/tts", response_model=ApiResponse[dict[str, Any]])
async def retry_turn_tts(
    turn_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    tts: Annotated[TtsSynthesizer, Depends(get_tts_service)],
) -> ApiResponse[dict[str, Any]]:
    _assert_student_caller(actor)
    voice_svc = _svc(repo)
    turn = await voice_svc.get_turn_checked(actor.user_id, turn_id)
    session = await voice_svc.get_session_checked(actor.user_id, turn["sessionId"])
    text = turn.get("assistantResponseText") or ""
    if not text.strip():
        raise RepositoryError("Turn has no tutor text to synthesize.", 400, "NO_TUTOR_TEXT")
    tts_url, ok, err, model = await _attempt_tts_for_turn(
        tts=tts,
        voice_svc=voice_svc,
        session=session,
        turn_id=turn_id,
        text=text,
        language=turn.get("detectedLanguage") or session["languageMode"],
    )
    return ApiResponse(
        ok=True,
        data={
            "turnId": turn_id,
            "ttsAudioUrl": tts_url,
            "ttsAvailable": ok,
            "ttsError": err,
            "ttsModel": model,
        },
        error=None,
    )


@router.get("/turns/{turn_id}/audio")
async def get_turn_audio(
    turn_id: str,
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
) -> Response:
    _assert_student_caller(actor)
    wav_bytes = await _svc(repo).load_turn_tts_audio(actor.user_id, turn_id)
    return Response(
        content=wav_bytes,
        media_type="audio/wav",
        headers={"Cache-Control": "private, max-age=300"},
    )


@router.post("/speak")
async def speak_short_prompt(
    payload: dict[str, Any],
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    tts: Annotated[TtsSynthesizer, Depends(get_tts_service)],
) -> Response:
    _assert_student_caller(actor)
    text = str(payload.get("text") or "").strip()
    if not text:
        raise RepositoryError("Prompt text is required.", 400, "EMPTY_TEXT")
    language_mode = str(payload.get("languageMode") or "en").strip() or "en"
    try:
        tts_res = await tts.synthesize(text=text[:600], language_mode=language_mode)
    except SarvamTtsError as exc:
        raise RepositoryError(str(exc), exc.status_code, exc.code) from exc
    return Response(
        content=tts_res.audio_bytes,
        media_type="audio/wav",
        headers={"Cache-Control": "no-store"},
    )


def _tokenize_intent(text: str) -> set[str]:
    return {t for t in re.findall(r"[a-z0-9]+", text.lower()) if len(t) >= 2}


@router.post("/resolve-intent", response_model=ApiResponse[dict[str, Any]])
async def resolve_spoken_context_intent(
    actor: Annotated[AuthenticatedActor, Depends(get_current_actor)],
    repo: Annotated[AreteRepository, Depends(get_repo)],
    stt: Annotated[SarvamSttService, Depends(get_stt_service)],
    file: Annotated[UploadFile | None, File()] = None,
    utterance: Annotated[str | None, Form()] = None,
    duration_ms: Annotated[int | None, Form()] = None,
    language_hint: Annotated[str | None, Form()] = None,
) -> ApiResponse[dict[str, Any]]:
    _assert_student_caller(actor)
    student_svc = StudentDataService(repo)
    dash = await student_svc.get_student_dashboard(
        actor.user_id,
        email=actor.email or f"{actor.user_id}@arete.local",
        full_name=actor.full_name,
    )
    enrolled = dash.get("enrolledCourses") or []

    # Collect authorized published topics across enrolled courses
    topic_candidates: list[dict[str, Any]] = []
    keyterms: list[str] = []
    for item in enrolled:
        course = item.get("course") or {}
        cid = course.get("id")
        if not cid:
            continue
        keyterms.extend([course.get("code") or "", course.get("title") or ""])
        c_detail = await student_svc.get_student_course_detail(actor.user_id, cid)
        for topic in c_detail.get("topics") or []:
            keyterms.append(topic.get("title") or "")
            topic_candidates.append(
                {
                    "courseId": cid,
                    "courseCode": course.get("code"),
                    "courseTitle": course.get("title"),
                    "topicId": topic["id"],
                    "topicTitle": topic["title"],
                    "summary": topic.get("summary") or "",
                }
            )

    transcript = (utterance or "").strip()
    if file is not None:
        raw_bytes = await file.read()
        try:
            validated = validate_student_audio(
                raw_bytes=raw_bytes,
                filename=file.filename or "intent.m4a",
                mime_type=file.content_type,
                duration_ms=duration_ms,
            )
            stt_res = await stt.transcribe(
                audio_bytes=raw_bytes,
                filename=validated.filename,
                mime_type=validated.mime_type,
                language_mode=language_hint or "en",
                duration_ms=validated.duration_ms,
                keyterms=[k for k in keyterms if k.strip()][:18],
            )
            transcript = (stt_res.raw_transcript or "").strip()
        except AudioValidationError as exc:
            raise RepositoryError(str(exc), 400, exc.code) from exc
        except SarvamSttError as exc:
            raise RepositoryError(str(exc), exc.status_code, exc.code) from exc
        finally:
            await file.close()
            del raw_bytes

    if not transcript:
        return ApiResponse(
            ok=True,
            data={
                "status": "ambiguous",
                "transcript": "",
                "courseId": None,
                "courseCode": None,
                "courseTitle": None,
                "topicId": None,
                "topicTitle": None,
                "clarificationQuestion": "I didn't catch that. Which course or topic would you like to practice?",
                "candidates": topic_candidates[:3],
            },
            error=None,
        )

    query_tokens = _tokenize_intent(transcript)
    query_lower = transcript.lower()

    scored: list[tuple[int, dict[str, Any]]] = []
    for cand in topic_candidates:
        title_lower = cand["topicTitle"].lower()
        code_lower = (cand.get("courseCode") or "").lower()
        course_tokens = _tokenize_intent(f"{cand.get('courseCode', '')} {cand.get('courseTitle', '')}")
        topic_tokens = _tokenize_intent(f"{cand['topicTitle']} {cand.get('summary', '')}")
        score = len(query_tokens & topic_tokens) * 2 + len(query_tokens & course_tokens)
        if title_lower and title_lower in query_lower:
            score += 6
        if code_lower and code_lower in query_lower:
            score += 3
        if score > 0:
            scored.append((score, cand))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    if scored:
        top_score, top = scored[0]
        second_score = scored[1][0] if len(scored) > 1 else 0
        if top_score >= 2 and (len(scored) == 1 or top_score > second_score):
            return ApiResponse(
                ok=True,
                data={
                    "status": "resolved",
                    "transcript": transcript,
                    "courseId": top["courseId"],
                    "courseCode": top["courseCode"],
                    "courseTitle": top["courseTitle"],
                    "topicId": top["topicId"],
                    "topicTitle": top["topicTitle"],
                    "clarificationQuestion": None,
                    "candidates": [c for _, c in scored[:3]],
                },
                error=None,
            )

    shown = [c for _, c in scored[:3]] if scored else topic_candidates[:3]
    names = ", ".join(c["topicTitle"] for c in shown[:2])
    prompt = (
        f"Did you want {names}? Say the topic name or tap Change above."
        if names
        else "Which enrolled course or topic would you like to practice?"
    )
    return ApiResponse(
        ok=True,
        data={
            "status": "ambiguous",
            "transcript": transcript,
            "courseId": None,
            "courseCode": None,
            "courseTitle": None,
            "topicId": None,
            "topicTitle": None,
            "clarificationQuestion": prompt,
            "candidates": shown,
        },
        error=None,
    )
