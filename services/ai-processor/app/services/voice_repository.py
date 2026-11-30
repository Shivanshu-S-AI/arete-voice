import json
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx

from app.services.diagnostic_engine import (
    synthesize_diagnostic_report,
)
from app.services.learner_intelligence import (
    LearnerIntelligenceService,
    evaluate_mastery_policy,
)
from app.services.repository import (
    AreteRepository,
    LocalDevRepository,
    RepositoryError,
    SupabaseRepository,
    _camel_keys,
    _now_iso,
)
from app.services.student_repository import StudentDataService

_TURN_JSON_FIELDS = {"cited_chunk_ids", "cited_pages", "diagnostic_signal"}
_REPORT_JSON_FIELDS = {
    "strengths",
    "gaps",
    "suspected_misconceptions",
    "recommended_next_steps",
    "model_metadata",
}


def _opening_prompt(
    *,
    topic_title: str,
    first_objective: dict[str, Any] | None,
    language_mode: str,
    learning_mode: str,
) -> str:
    obj_text = (
        first_objective["statement"]
        if first_objective
        else f"the core ideas of {topic_title}"
    ).strip().rstrip(".।?!")
    if language_mode == "hi":
        if learning_mode == "teaching":
            return (
                f"नमस्ते! आज हम {topic_title} को मिलकर समझेंगे। "
                f"पहले आप बताइए, '{obj_text}' के बारे में आप अभी तक क्या जानते हैं?"
            )
        return (
            f"नमस्ते! चलिए {topic_title} पर एक छोटा डायग्नोस्टिक सत्र शुरू करते हैं। "
            f"अपने शब्दों में समझाइए: {obj_text}।"
        )
    if language_mode == "hi-en":
        if learning_mode == "teaching":
            return (
                f"Namaste! Aaj hum {topic_title} ko step-by-step samjhenge. "
                f"Start karne ke liye, aap '{obj_text}' ke baare mein apna current idea batayein?"
            )
        return (
            f"Namaste! Chaliye {topic_title} par ek short diagnostic check karte hain. "
            f"Apne words mein explain karein: {obj_text}."
        )
    if learning_mode == "teaching":
        return (
            f"Welcome! Today we'll work through {topic_title} step by step. "
            f"To start, what do you already know about '{obj_text}'?"
        )
    return (
        f"Welcome! Let's begin a focused diagnostic check on {topic_title}. "
        f"In your own words, how would you explain: {obj_text}?"
    )


class VoiceDataService:
    """Persistence and domain state orchestration for Phase 4 voice sessions, turns, evidence, and mastery."""

    def __init__(self, repo: AreteRepository) -> None:
        self.repo = repo
        self.student_svc = StudentDataService(repo)
        self._is_local = isinstance(repo, LocalDevRepository)
        self._local = repo if isinstance(repo, LocalDevRepository) else None
        self._sb = repo if isinstance(repo, SupabaseRepository) else None

    # ------------------------------------------------------------------------
    # Internal loaders & authorization helpers
    # ------------------------------------------------------------------------
    def _local_tts_dir(self, session_id: str) -> Path:
        assert self._local is not None
        target = self._local.base_dir / "voice-tts" / session_id
        target.mkdir(parents=True, exist_ok=True)
        return target

    async def _load_session_raw(self, session_id: str) -> dict[str, Any] | None:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                row = self._local._conn.execute(
                    "SELECT * FROM voice_sessions WHERE id = ?", (session_id,)
                ).fetchone()
            return self._local._row_to_dict(row, {"selected_objective_ids"}) if row else None

        assert self._sb is not None
        rows = await self._sb._rest(
            "GET", "voice_sessions", params={"id": f"eq.{session_id}", "limit": "1"}
        )
        return _camel_keys(rows[0]) if rows else None

    async def get_session_checked(self, student_id: str, session_id: str) -> dict[str, Any]:
        session = await self._load_session_raw(session_id)
        if not session:
            raise RepositoryError("Voice session not found.", 404, "NOT_FOUND")
        if session["studentId"] != student_id:
            raise RepositoryError(
                "You do not have access to this voice session.", 403, "FORBIDDEN"
            )
        if not await self.repo.can_access_course(student_id, session["courseId"]):
            raise RepositoryError(
                "You are no longer enrolled in this course.", 403, "FORBIDDEN"
            )
        return session

    async def _list_session_turns(self, session_id: str) -> list[dict[str, Any]]:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                rows = self._local._conn.execute(
                    "SELECT * FROM session_turns WHERE session_id = ? ORDER BY turn_index ASC",
                    (session_id,),
                ).fetchall()
            return [
                self._local._row_to_dict(r, _TURN_JSON_FIELDS) or {}
                for r in rows
            ]

        assert self._sb is not None
        rows = await self._sb._rest(
            "GET",
            "session_turns",
            params={"session_id": f"eq.{session_id}", "order": "turn_index.asc"},
        )
        return [_camel_keys(r) or {} for r in (rows or [])]

    async def _list_topic_objectives(self, topic_id: str) -> list[dict[str, Any]]:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                rows = self._local._conn.execute(
                    """
                    SELECT * FROM learning_objectives
                    WHERE topic_id = ? AND review_status = 'published'
                    ORDER BY sort_order ASC, created_at ASC
                    """,
                    (topic_id,),
                ).fetchall()
            return [
                self._local._row_to_dict(
                    r,
                    {"key_concepts", "common_misconceptions", "assessment_criteria", "source_pages"},
                )
                or {}
                for r in rows
            ]

        assert self._sb is not None
        rows = await self._sb._rest(
            "GET",
            "learning_objectives",
            params={
                "topic_id": f"eq.{topic_id}",
                "review_status": "eq.published",
                "order": "sort_order.asc,created_at.asc",
            },
        )
        return [_camel_keys(r) or {} for r in (rows or [])]

    async def _list_topic_mastery(self, student_id: str, topic_id: str) -> list[dict[str, Any]]:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                rows = self._local._conn.execute(
                    "SELECT * FROM objective_mastery_states WHERE student_id = ? AND topic_id = ?",
                    (student_id, topic_id),
                ).fetchall()
            out = []
            for r in rows:
                d = self._local._row_to_dict(r) or {}
                if "confidenceScore" not in d and "confidence" in d:
                    d["confidenceScore"] = d["confidence"]
                out.append(d)
            return out

        assert self._sb is not None
        rows = await self._sb._rest(
            "GET",
            "objective_mastery_states",
            params={"student_id": f"eq.{student_id}", "topic_id": f"eq.{topic_id}"},
        )
        return [_camel_keys(r) or {} for r in (rows or [])]

    async def _list_session_evidence(self, session_id: str) -> list[dict[str, Any]]:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                rows = self._local._conn.execute(
                    "SELECT * FROM assessment_evidence WHERE session_id = ? ORDER BY created_at ASC",
                    (session_id,),
                ).fetchall()
            return [self._local._row_to_dict(r) or {} for r in rows]

        assert self._sb is not None
        rows = await self._sb._rest(
            "GET",
            "assessment_evidence",
            params={"session_id": f"eq.{session_id}", "order": "created_at.asc"},
        )
        return [_camel_keys(r) or {} for r in (rows or [])]

    async def _get_session_report(self, session_id: str) -> dict[str, Any] | None:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                row = self._local._conn.execute(
                    "SELECT * FROM diagnostic_reports WHERE session_id = ?", (session_id,)
                ).fetchone()
            return (
                self._local._row_to_dict(
                    row, _REPORT_JSON_FIELDS, {"insufficient_evidence_flag"}
                )
                if row
                else None
            )

        assert self._sb is not None
        rows = await self._sb._rest(
            "GET",
            "diagnostic_reports",
            params={"session_id": f"eq.{session_id}", "limit": "1"},
        )
        return _camel_keys(rows[0]) if rows else None

    async def _next_turn_index(self, session_id: str) -> int:
        turns = await self._list_session_turns(session_id)
        if not turns:
            return 0
        return max(int(t["turnIndex"]) for t in turns) + 1

    def _enrich_turns_audio_url(self, turns: list[dict[str, Any]]) -> list[dict[str, Any]]:
        enriched = []
        for t in turns:
            copy_t = dict(t)
            if copy_t.get("ttsAudioPath"):
                copy_t["ttsAudioUrl"] = f"/api/v1/voice/turns/{copy_t['id']}/audio"
            else:
                copy_t["ttsAudioUrl"] = None
            enriched.append(copy_t)
        return enriched

    # ------------------------------------------------------------------------
    # Public Session Lifecycle Operations
    # ------------------------------------------------------------------------
    async def start_session(
        self,
        *,
        student_id: str,
        course_id: str,
        topic_id: str,
        language_mode: str,
        learning_mode: str,
        modality: str,
        selected_objective_ids: list[str],
        max_turns: int,
    ) -> dict[str, Any]:
        if not await self.repo.can_access_course(student_id, course_id):
            raise RepositoryError(
                "You must be enrolled in this course to start a voice session.",
                403,
                "FORBIDDEN",
            )
        topic_detail = await self.student_svc.get_student_topic_detail(student_id, topic_id)
        course = topic_detail["course"]
        topic = topic_detail["topic"]
        if course["id"] != course_id:
            raise RepositoryError(
                "Topic does not belong to the specified course.",
                400,
                "TOPIC_COURSE_MISMATCH",
            )

        objectives = topic_detail["learningObjectives"]
        valid_ids = {o["id"] for o in objectives}
        chosen_ids = [oid for oid in selected_objective_ids if oid in valid_ids]
        first_obj = (
            next((o for o in objectives if o["id"] in chosen_ids), None)
            if chosen_ids
            else (objectives[0] if objectives else None)
        )

        now = _now_iso()
        session_id = str(uuid4())
        initial_turn_id = str(uuid4())
        opening_text = _opening_prompt(
            topic_title=topic["title"],
            first_objective=first_obj,
            language_mode=language_mode,
            learning_mode=learning_mode,
        )

        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                self._local._conn.execute(
                    """
                    INSERT INTO voice_sessions (
                      id, student_id, institution_id, course_id, topic_id,
                      status, modality, language_mode, learning_mode,
                      selected_objective_ids, max_turns, stop_reason,
                      started_at, last_active_at, turn_count, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, NULL, ?, ?, 0, ?, ?)
                    """,
                    (
                        session_id,
                        student_id,
                        course["institutionId"],
                        course_id,
                        topic_id,
                        modality,
                        language_mode,
                        learning_mode,
                        json.dumps(chosen_ids),
                        max_turns,
                        now,
                        now,
                        now,
                        now,
                    ),
                )
                self._local._conn.execute(
                    """
                    INSERT INTO session_turns (
                      id, session_id, turn_index, speaker, modality,
                      assistant_response_text, cited_chunk_ids, cited_pages,
                      target_objective_id, diagnostic_signal, learning_mode,
                      processing_status, created_at
                    ) VALUES (?, ?, 0, 'tutor', 'text', ?, '[]', ?, ?, ?, ?, 'completed', ?)
                    """,
                    (
                        initial_turn_id,
                        session_id,
                        opening_text,
                        json.dumps(topic.get("sourcePages") or []),
                        first_obj["id"] if first_obj else None,
                        json.dumps({"conversationIntent": "probe" if learning_mode == "diagnostic" else "explain"}),
                        learning_mode,
                        now,
                    ),
                )
                self._local._conn.commit()
        else:
            assert self._sb is not None
            await self._sb._rest(
                "POST",
                "voice_sessions",
                json_body={
                    "id": session_id,
                    "student_id": student_id,
                    "institution_id": course["institutionId"],
                    "course_id": course_id,
                    "topic_id": topic_id,
                    "status": "active",
                    "modality": modality,
                    "language_mode": language_mode,
                    "learning_mode": learning_mode,
                    "selected_objective_ids": chosen_ids,
                    "max_turns": max_turns,
                    "started_at": now,
                    "last_active_at": now,
                    "turn_count": 0,
                },
                prefer="return=minimal",
            )
            await self._sb._rest(
                "POST",
                "session_turns",
                json_body={
                    "id": initial_turn_id,
                    "session_id": session_id,
                    "turn_index": 0,
                    "speaker": "tutor",
                    "modality": "text",
                    "assistant_response_text": opening_text,
                    "cited_chunk_ids": [],
                    "cited_pages": topic.get("sourcePages") or [],
                    "target_objective_id": first_obj["id"] if first_obj else None,
                    "diagnostic_signal": {
                        "conversationIntent": "probe" if learning_mode == "diagnostic" else "explain"
                    },
                    "learning_mode": learning_mode,
                    "processing_status": "completed",
                },
                prefer="return=minimal",
            )

        return await self.get_session_detail(student_id, session_id)

    async def list_sessions(
        self,
        *,
        student_id: str,
        course_id: str | None = None,
        topic_id: str | None = None,
    ) -> list[dict[str, Any]]:
        if self._is_local:
            assert self._local is not None
            clauses = ["student_id = ?"]
            params: list[Any] = [student_id]
            if course_id:
                clauses.append("course_id = ?")
                params.append(course_id)
            if topic_id:
                clauses.append("topic_id = ?")
                params.append(topic_id)
            sql = f"SELECT * FROM voice_sessions WHERE {' AND '.join(clauses)} ORDER BY last_active_at DESC"
            with self._local._lock:
                rows = self._local._conn.execute(sql, tuple(params)).fetchall()
            return [self._local._row_to_dict(r, {"selected_objective_ids"}) or {} for r in rows]

        assert self._sb is not None
        query: dict[str, str] = {"student_id": f"eq.{student_id}", "order": "last_active_at.desc"}
        if course_id:
            query["course_id"] = f"eq.{course_id}"
        if topic_id:
            query["topic_id"] = f"eq.{topic_id}"
        rows = await self._sb._rest("GET", "voice_sessions", params=query)
        return [_camel_keys(r) or {} for r in (rows or [])]

    async def get_session_detail(self, student_id: str, session_id: str) -> dict[str, Any]:
        session = await self.get_session_checked(student_id, session_id)
        course = await self.repo.get_course(session["courseId"])
        if not course:
            raise RepositoryError("Course not found.", 404, "NOT_FOUND")

        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                trow = self._local._conn.execute(
                    "SELECT * FROM topics WHERE id = ?", (session["topicId"],)
                ).fetchone()
            topic = self._local._row_to_dict(trow, {"source_pages"}) if trow else None
        else:
            assert self._sb is not None
            trows = await self._sb._rest(
                "GET", "topics", params={"id": f"eq.{session['topicId']}", "limit": "1"}
            )
            topic = _camel_keys(trows[0]) if trows else None

        if not topic:
            raise RepositoryError("Topic not found.", 404, "NOT_FOUND")

        turns = self._enrich_turns_audio_url(await self._list_session_turns(session_id))
        objectives = await self._list_topic_objectives(session["topicId"])
        mastery_states = await self._list_topic_mastery(student_id, session["topicId"])
        evidence = await self._list_session_evidence(session_id)
        report = await self._get_session_report(session_id)

        return {
            "session": session,
            "course": course,
            "topic": topic,
            "objectives": objectives,
            "masteryStates": mastery_states,
            "turns": turns,
            "evidence": evidence,
            "report": report,
        }

    async def update_session_status(
        self,
        *,
        student_id: str,
        session_id: str,
        new_status: str,
    ) -> dict[str, Any]:
        session = await self.get_session_checked(student_id, session_id)
        if session["status"] == "completed":
            raise RepositoryError(
                "Completed sessions cannot change pause/active status.",
                409,
                "SESSION_ALREADY_COMPLETED",
            )
        now = _now_iso()
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                self._local._conn.execute(
                    "UPDATE voice_sessions SET status = ?, last_active_at = ?, updated_at = ? WHERE id = ?",
                    (new_status, now, now, session_id),
                )
                self._local._conn.commit()
        else:
            assert self._sb is not None
            await self._sb._rest(
                "PATCH",
                "voice_sessions",
                params={"id": f"eq.{session_id}"},
                json_body={"status": new_status, "last_active_at": now},
                prefer="return=minimal",
            )
        return await self.get_session_detail(student_id, session_id)

    async def switch_learning_mode(
        self,
        *,
        student_id: str,
        session_id: str,
        learning_mode: str,
    ) -> dict[str, Any]:
        session = await self.get_session_checked(student_id, session_id)
        if session["status"] == "completed":
            raise RepositoryError(
                "Cannot switch mode on a completed session.",
                409,
                "SESSION_ALREADY_COMPLETED",
            )
        now = _now_iso()
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                self._local._conn.execute(
                    "UPDATE voice_sessions SET learning_mode = ?, last_active_at = ?, updated_at = ? WHERE id = ?",
                    (learning_mode, now, now, session_id),
                )
                self._local._conn.commit()
        else:
            assert self._sb is not None
            await self._sb._rest(
                "PATCH",
                "voice_sessions",
                params={"id": f"eq.{session_id}"},
                json_body={"learning_mode": learning_mode, "last_active_at": now},
                prefer="return=minimal",
            )
        return await self.get_session_detail(student_id, session_id)

    # ------------------------------------------------------------------------
    # Transcription & Turn Processing
    # ------------------------------------------------------------------------
    async def create_transcribed_student_turn(
        self,
        *,
        student_id: str,
        session_id: str,
        raw_transcript: str,
        confidence: float | None,
        detected_language: str,
        duration_ms: int | None,
        client_turn_id: str | None,
        learning_mode: str,
    ) -> dict[str, Any]:
        session = await self.get_session_checked(student_id, session_id)
        if session["status"] == "completed":
            raise RepositoryError("Voice session is already completed.", 409, "SESSION_COMPLETED")

        if client_turn_id:
            existing = await self._find_turn_by_client_id(session_id, client_turn_id)
            if existing:
                return existing

        now = _now_iso()
        turn_id = str(uuid4())
        turn_index = await self._next_turn_index(session_id)

        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                self._local._conn.execute(
                    """
                    INSERT INTO session_turns (
                      id, session_id, turn_index, speaker, modality,
                      audio_storage_path, raw_transcript, transcript_confidence,
                      detected_language, client_turn_id, duration_ms,
                      learning_mode, processing_status, audio_deleted_at, created_at
                    ) VALUES (?, ?, ?, 'student', 'voice', NULL, ?, ?, ?, ?, ?, ?, 'awaiting_confirmation', ?, ?)
                    """,
                    (
                        turn_id,
                        session_id,
                        turn_index,
                        raw_transcript,
                        confidence,
                        detected_language,
                        client_turn_id,
                        duration_ms,
                        learning_mode,
                        now,
                        now,
                    ),
                )
                self._local._conn.execute(
                    "UPDATE voice_sessions SET last_active_at = ?, updated_at = ? WHERE id = ?",
                    (now, now, session_id),
                )
                self._local._conn.commit()
                row = self._local._conn.execute(
                    "SELECT * FROM session_turns WHERE id = ?", (turn_id,)
                ).fetchone()
            return self._local._row_to_dict(row, _TURN_JSON_FIELDS) or {}

        assert self._sb is not None
        rows = await self._sb._rest(
            "POST",
            "session_turns",
            json_body={
                "id": turn_id,
                "session_id": session_id,
                "turn_index": turn_index,
                "speaker": "student",
                "modality": "voice",
                "audio_storage_path": None,
                "raw_transcript": raw_transcript,
                "transcript_confidence": confidence,
                "detected_language": detected_language if detected_language in {"en", "hi", "hi-en"} else None,
                "client_turn_id": client_turn_id,
                "duration_ms": duration_ms,
                "learning_mode": learning_mode,
                "processing_status": "awaiting_confirmation",
                "audio_deleted_at": now,
            },
            prefer="return=representation",
        )
        await self._sb._rest(
            "PATCH",
            "voice_sessions",
            params={"id": f"eq.{session_id}"},
            json_body={"last_active_at": now},
            prefer="return=minimal",
        )
        return _camel_keys(rows[0]) or {}

    async def _find_turn_by_client_id(
        self, session_id: str, client_turn_id: str
    ) -> dict[str, Any] | None:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                row = self._local._conn.execute(
                    "SELECT * FROM session_turns WHERE session_id = ? AND client_turn_id = ?",
                    (session_id, client_turn_id),
                ).fetchone()
            return self._local._row_to_dict(row, _TURN_JSON_FIELDS) if row else None

        assert self._sb is not None
        rows = await self._sb._rest(
            "GET",
            "session_turns",
            params={
                "session_id": f"eq.{session_id}",
                "client_turn_id": f"eq.{client_turn_id}",
                "limit": "1",
            },
        )
        return _camel_keys(rows[0]) if rows else None

    async def get_turn_checked(self, student_id: str, turn_id: str) -> dict[str, Any]:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                row = self._local._conn.execute(
                    "SELECT * FROM session_turns WHERE id = ?", (turn_id,)
                ).fetchone()
            turn = self._local._row_to_dict(row, _TURN_JSON_FIELDS) if row else None
        else:
            assert self._sb is not None
            rows = await self._sb._rest(
                "GET", "session_turns", params={"id": f"eq.{turn_id}", "limit": "1"}
            )
            turn = _camel_keys(rows[0]) if rows else None

        if not turn:
            raise RepositoryError("Session turn not found.", 404, "NOT_FOUND")
        await self.get_session_checked(student_id, turn["sessionId"])
        return turn

    async def find_completed_pair_by_client_id(
        self, session_id: str, client_turn_id: str
    ) -> tuple[dict[str, Any], dict[str, Any]] | None:
        student_turn = await self._find_turn_by_client_id(session_id, client_turn_id)
        if not student_turn or student_turn.get("processingStatus") != "completed":
            return None
        turns = self._enrich_turns_audio_url(await self._list_session_turns(session_id))
        tutor_turn = next(
            (
                t
                for t in turns
                if t["turnIndex"] > student_turn["turnIndex"] and t["speaker"] == "tutor"
            ),
            None,
        )
        if not tutor_turn:
            return None
        return student_turn, tutor_turn

    async def persist_turn_pair_and_evidence(
        self,
        *,
        session: dict[str, Any],
        existing_turn_id: str | None,
        client_turn_id: str | None,
        modality: str,
        raw_transcript: str | None,
        edited_transcript: str | None,
        submitted_text: str,
        duration_ms: int | None,
        effective_mode: str,
        language_mode: str,
        diagnostic_output: Any,
        retrieved_refs: list[dict[str, Any]],
        latency_ms: int,
    ) -> tuple[dict[str, Any], dict[str, Any], list[dict[str, Any]]]:
        now = _now_iso()
        session_id = session["id"]
        student_id = session["studentId"]
        course_id = session["courseId"]
        topic_id = session["topicId"]

        # Create or update the student turn cleanly
        if existing_turn_id:
            student_turn = await self.get_turn_checked(student_id, existing_turn_id)
            if student_turn["sessionId"] != session_id:
                raise RepositoryError("Turn does not belong to this session.", 400, "TURN_MISMATCH")
            student_turn_id = student_turn["id"]
            tutor_turn_index = int(student_turn["turnIndex"]) + 1
            if self._is_local:
                assert self._local is not None
                with self._local._lock:
                    self._local._conn.execute(
                        """
                        UPDATE session_turns
                        SET edited_transcript = ?, modality = ?, learning_mode = ?,
                            processing_status = 'completed', client_turn_id = COALESCE(?, client_turn_id)
                        WHERE id = ?
                        """,
                        (edited_transcript, modality, effective_mode, client_turn_id, student_turn_id),
                    )
                    self._local._conn.commit()
            else:
                assert self._sb is not None
                await self._sb._rest(
                    "PATCH",
                    "session_turns",
                    params={"id": f"eq.{student_turn_id}"},
                    json_body={
                        "edited_transcript": edited_transcript,
                        "modality": modality,
                        "learning_mode": effective_mode,
                        "processing_status": "completed",
                        **({"client_turn_id": client_turn_id} if client_turn_id else {}),
                    },
                    prefer="return=minimal",
                )
        else:
            student_turn_id = str(uuid4())
            student_turn_index = await self._next_turn_index(session_id)
            tutor_turn_index = student_turn_index + 1
            if self._is_local:
                assert self._local is not None
                with self._local._lock:
                    self._local._conn.execute(
                        """
                        INSERT INTO session_turns (
                          id, session_id, turn_index, speaker, modality,
                          raw_transcript, edited_transcript, detected_language,
                          client_turn_id, duration_ms, learning_mode, processing_status,
                          audio_deleted_at, created_at
                        ) VALUES (?, ?, ?, 'student', ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)
                        """,
                        (
                            student_turn_id,
                            session_id,
                            student_turn_index,
                            modality,
                            raw_transcript or submitted_text,
                            edited_transcript,
                            language_mode if language_mode in {"en", "hi", "hi-en"} else None,
                            client_turn_id,
                            duration_ms,
                            effective_mode,
                            now if modality == "voice" else None,
                            now,
                        ),
                    )
                    self._local._conn.commit()
            else:
                assert self._sb is not None
                await self._sb._rest(
                    "POST",
                    "session_turns",
                    json_body={
                        "id": student_turn_id,
                        "session_id": session_id,
                        "turn_index": student_turn_index,
                        "speaker": "student",
                        "modality": modality,
                        "raw_transcript": raw_transcript or submitted_text,
                        "edited_transcript": edited_transcript,
                        "detected_language": language_mode if language_mode in {"en", "hi", "hi-en"} else None,
                        "client_turn_id": client_turn_id,
                        "duration_ms": duration_ms,
                        "learning_mode": effective_mode,
                        "processing_status": "completed",
                        "audio_deleted_at": now if modality == "voice" else None,
                    },
                    prefer="return=minimal",
                )

        # Insert tutor response turn
        tutor_turn_id = str(uuid4())
        target_obj_id = (
            diagnostic_output.relevant_objective_ids[0]
            if diagnostic_output.relevant_objective_ids
            else None
        )
        cited_chunk_ids = [r["chunkId"] for r in retrieved_refs[:4]]
        cited_pages = [
            {
                "documentId": r["documentId"],
                "documentTitle": r["documentTitle"],
                "scope": r["scope"],
                "pageNumber": r.get("pageNumber"),
                "unitLabel": r.get("unitLabel"),
            }
            for r in retrieved_refs[:4]
        ]
        diag_signal = {
            "conversationIntent": diagnostic_output.conversation_intent,
            "questionRequired": diagnostic_output.question_required,
            "nextQuestion": diagnostic_output.next_question,
            "sufficientEvidenceToEnd": diagnostic_output.sufficient_evidence_to_end,
            "stoppingReason": diagnostic_output.stopping_reason,
            "relevantObjectiveIds": diagnostic_output.relevant_objective_ids,
        }

        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                self._local._conn.execute(
                    """
                    INSERT INTO session_turns (
                      id, session_id, turn_index, speaker, modality,
                      detected_language, assistant_response_text,
                      cited_chunk_ids, cited_pages, target_objective_id,
                      diagnostic_signal, latency_ms, learning_mode,
                      processing_status, created_at
                    ) VALUES (?, ?, ?, 'tutor', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)
                    """,
                    (
                        tutor_turn_id,
                        session_id,
                        tutor_turn_index,
                        modality,
                        diagnostic_output.response_language,
                        diagnostic_output.student_response_text,
                        json.dumps(cited_chunk_ids),
                        json.dumps(cited_pages),
                        target_obj_id,
                        json.dumps(diag_signal),
                        latency_ms,
                        diagnostic_output.learning_mode,
                        now,
                    ),
                )
                self._local._conn.commit()
        else:
            assert self._sb is not None
            await self._sb._rest(
                "POST",
                "session_turns",
                json_body={
                    "id": tutor_turn_id,
                    "session_id": session_id,
                    "turn_index": tutor_turn_index,
                    "speaker": "tutor",
                    "modality": modality,
                    "detected_language": diagnostic_output.response_language,
                    "assistant_response_text": diagnostic_output.student_response_text,
                    "cited_chunk_ids": cited_chunk_ids,
                    "cited_pages": cited_pages,
                    "target_objective_id": target_obj_id,
                    "diagnostic_signal": diag_signal,
                    "latency_ms": latency_ms,
                    "learning_mode": diagnostic_output.learning_mode,
                    "processing_status": "completed",
                },
                prefer="return=minimal",
            )

        # Persist assessment evidence & update objective_mastery_states deterministically
        touched_events: dict[str, tuple[str, str]] = {}
        for ev in diagnostic_output.candidate_evidence:
            ev_id = str(uuid4())
            touched_events[ev.objective_id] = (ev_id, ev.classification)
            if self._is_local:
                assert self._local is not None
                with self._local._lock:
                    self._local._conn.execute(
                        """
                        INSERT INTO assessment_evidence (
                          id, report_id, session_id, turn_id, student_id,
                          course_id, topic_id, objective_id, classification,
                          confidence_score, reasoning_summary, quote_excerpt,
                          misconception_label, assessment_version, created_at
                        ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'phase4-v1', ?)
                        """,
                        (
                            ev_id,
                            session_id,
                            student_turn_id,
                            student_id,
                            course_id,
                            topic_id,
                            ev.objective_id,
                            ev.classification,
                            ev.confidence_score,
                            ev.reasoning_summary,
                            ev.quote_excerpt,
                            ev.misconception_label,
                            now,
                        ),
                    )
                    self._local._conn.commit()
            else:
                assert self._sb is not None
                await self._sb._rest(
                    "POST",
                    "assessment_evidence",
                    json_body={
                        "id": ev_id,
                        "report_id": None,
                        "session_id": session_id,
                        "turn_id": student_turn_id,
                        "student_id": student_id,
                        "course_id": course_id,
                        "topic_id": topic_id,
                        "objective_id": ev.objective_id,
                        "classification": ev.classification,
                        "confidence_score": ev.confidence_score,
                        "reasoning_summary": ev.reasoning_summary,
                        "quote_excerpt": ev.quote_excerpt,
                        "misconception_label": ev.misconception_label,
                        "assessment_version": "phase4-v1",
                    },
                    prefer="return=minimal",
                )

        for oid, (ev_id, trigger_cls) in touched_events.items():
            await self._recompute_objective_mastery(
                student_id=student_id,
                course_id=course_id,
                topic_id=topic_id,
                objective_id=oid,
                session_id=session_id,
                turn_id=student_turn_id,
                evidence_id=ev_id,
                trigger_classification=trigger_cls,
            )

        if touched_events:
            await LearnerIntelligenceService(self.repo).refresh_student_recommendations(
                student_id=student_id,
                course_id=course_id,
                topic_id=topic_id,
            )

        # Increment completed student turn count + update session mode
        new_turn_count = int(session.get("turnCount") or 0) + 1
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                self._local._conn.execute(
                    """
                    UPDATE voice_sessions
                    SET turn_count = ?, learning_mode = ?, last_active_at = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (new_turn_count, diagnostic_output.learning_mode, now, now, session_id),
                )
                self._local._conn.commit()
        else:
            assert self._sb is not None
            await self._sb._rest(
                "PATCH",
                "voice_sessions",
                params={"id": f"eq.{session_id}"},
                json_body={
                    "turn_count": new_turn_count,
                    "learning_mode": diagnostic_output.learning_mode,
                    "last_active_at": now,
                },
                prefer="return=minimal",
            )

        all_turns = self._enrich_turns_audio_url(await self._list_session_turns(session_id))
        student_turn_out = next(t for t in all_turns if t["id"] == student_turn_id)
        tutor_turn_out = next(t for t in all_turns if t["id"] == tutor_turn_id)
        updated_mastery = await self._list_topic_mastery(student_id, topic_id)
        return student_turn_out, tutor_turn_out, updated_mastery

    async def _recompute_objective_mastery(
        self,
        *,
        student_id: str,
        course_id: str,
        topic_id: str,
        objective_id: str,
        session_id: str | None = None,
        turn_id: str | None = None,
        evidence_id: str | None = None,
        trigger_classification: str = "uncertain",
    ) -> None:
        now = _now_iso()
        intel_svc = LearnerIntelligenceService(self.repo)
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                existing_row = self._local._conn.execute(
                    "SELECT state, last_state_changed_at FROM objective_mastery_states WHERE student_id = ? AND objective_id = ?",
                    (student_id, objective_id),
                ).fetchone()
                ev_rows = self._local._conn.execute(
                    """
                    SELECT * FROM assessment_evidence
                    WHERE student_id = ? AND objective_id = ?
                    ORDER BY created_at ASC
                    """,
                    (student_id, objective_id),
                ).fetchall()
            existing_state = existing_row["state"] if existing_row else None
            ev_history = [self._local._row_to_dict(r) or {} for r in ev_rows]
            evaluation = evaluate_mastery_policy(existing_state, ev_history)
            prev_state = existing_state or "not_yet_assessed"
            state_changed_at = (
                now
                if evaluation.state != prev_state
                else (existing_row["last_state_changed_at"] if existing_row else now)
            )
            with self._local._lock:
                self._local._conn.execute(
                    """
                    INSERT INTO objective_mastery_states (
                      id, student_id, objective_id, course_id, topic_id,
                      state, confidence, evidence_count, attempt_count,
                      reassessment_count, has_conflicting_evidence,
                      last_state_change_reason, last_updated_session_id,
                      last_state_changed_at, last_assessed_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(student_id, objective_id) DO UPDATE SET
                      state = excluded.state,
                      confidence = excluded.confidence,
                      evidence_count = excluded.evidence_count,
                      attempt_count = excluded.attempt_count,
                      reassessment_count = excluded.reassessment_count,
                      has_conflicting_evidence = excluded.has_conflicting_evidence,
                      last_state_change_reason = excluded.last_state_change_reason,
                      last_updated_session_id = excluded.last_updated_session_id,
                      last_state_changed_at = COALESCE(excluded.last_state_changed_at, objective_mastery_states.last_state_changed_at),
                      last_assessed_at = excluded.last_assessed_at,
                      updated_at = excluded.updated_at
                    """,
                    (
                        str(uuid4()),
                        student_id,
                        objective_id,
                        course_id,
                        topic_id,
                        evaluation.state,
                        evaluation.confidence,
                        evaluation.evidence_count,
                        evaluation.attempt_count,
                        evaluation.reassessment_count,
                        1 if evaluation.has_conflicting_evidence else 0,
                        evaluation.reason,
                        session_id,
                        state_changed_at,
                        evaluation.last_assessed_at or now,
                        now,
                    ),
                )
                self._local._conn.commit()
            await intel_svc.record_state_evaluation(
                student_id=student_id,
                course_id=course_id,
                topic_id=topic_id,
                objective_id=objective_id,
                session_id=session_id,
                turn_id=turn_id,
                evidence_id=evidence_id,
                previous_state=prev_state,
                evaluation=evaluation,
                trigger_classification=trigger_classification,
            )
            return

        assert self._sb is not None
        existing_rows = await self._sb._rest(
            "GET",
            "objective_mastery_states",
            params={"student_id": f"eq.{student_id}", "objective_id": f"eq.{objective_id}", "limit": "1"},
        )
        ev_rows = await self._sb._rest(
            "GET",
            "assessment_evidence",
            params={
                "student_id": f"eq.{student_id}",
                "objective_id": f"eq.{objective_id}",
                "order": "created_at.asc",
            },
        )
        existing_state = existing_rows[0]["state"] if existing_rows else None
        existing_changed_at = existing_rows[0].get("last_state_changed_at") if existing_rows else None
        ev_history = [_camel_keys(r) or {} for r in (ev_rows or [])]
        evaluation = evaluate_mastery_policy(existing_state, ev_history)
        prev_state = existing_state or "not_yet_assessed"
        state_changed_at = now if evaluation.state != prev_state else (existing_changed_at or now)
        await self._sb._rest(
            "POST",
            "objective_mastery_states",
            params={"on_conflict": "student_id,objective_id"},
            json_body={
                "student_id": student_id,
                "objective_id": objective_id,
                "course_id": course_id,
                "topic_id": topic_id,
                "state": evaluation.state,
                "confidence_score": evaluation.confidence,
                "evidence_count": evaluation.evidence_count,
                "attempt_count": evaluation.attempt_count,
                "reassessment_count": evaluation.reassessment_count,
                "has_conflicting_evidence": evaluation.has_conflicting_evidence,
                "last_state_change_reason": evaluation.reason,
                "last_updated_session_id": session_id,
                "last_state_changed_at": state_changed_at,
                "last_evidence_id": evidence_id,
                "last_assessed_at": evaluation.last_assessed_at or now,
            },
            prefer="resolution=merge-duplicates",
        )
        await intel_svc.record_state_evaluation(
            student_id=student_id,
            course_id=course_id,
            topic_id=topic_id,
            objective_id=objective_id,
            session_id=session_id,
            turn_id=turn_id,
            evidence_id=evidence_id,
            previous_state=prev_state,
            evaluation=evaluation,
            trigger_classification=trigger_classification,
        )

    # ------------------------------------------------------------------------
    # TTS Audio Persistence & Streaming
    # ------------------------------------------------------------------------
    async def save_turn_tts_audio(
        self,
        *,
        session: dict[str, Any],
        turn_id: str,
        wav_bytes: bytes,
    ) -> str:
        session_id = session["id"]
        if self._is_local:
            assert self._local is not None
            file_path = self._local_tts_dir(session_id) / f"{turn_id}.wav"
            file_path.write_bytes(wav_bytes)
            rel_path = f"{session_id}/{turn_id}.wav"
            with self._local._lock:
                self._local._conn.execute(
                    "UPDATE session_turns SET tts_audio_path = ? WHERE id = ?",
                    (rel_path, turn_id),
                )
                self._local._conn.commit()
            return f"/api/v1/voice/turns/{turn_id}/audio"

        assert self._sb is not None
        storage_path = (
            f"{session['institutionId']}/{session['studentId']}/{session_id}/tts_{turn_id}.wav"
        )
        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.post(
                    f"{self._sb.base_url}/storage/v1/object/voice-audio/{storage_path}",
                    content=wav_bytes,
                    headers={
                        "apikey": self._sb.service_key,
                        "Authorization": f"Bearer {self._sb.service_key}",
                        "Content-Type": "audio/wav",
                        "x-upsert": "true",
                    },
                )
        except (httpx.TimeoutException, httpx.HTTPError) as exc:
            raise RepositoryError(
                "Voice audio storage temporarily unavailable.",
                503,
                "SERVICE_UNAVAILABLE",
            ) from exc
        if resp.status_code >= 400:
            raise RepositoryError(
                f"Failed to persist TTS audio ({resp.status_code})",
                502,
                "TTS_STORAGE_FAILED",
            )
        await self._sb._rest(
            "PATCH",
            "session_turns",
            params={"id": f"eq.{turn_id}"},
            json_body={"tts_audio_path": storage_path},
            prefer="return=minimal",
        )
        return f"/api/v1/voice/turns/{turn_id}/audio"

    async def load_turn_tts_audio(self, student_id: str, turn_id: str) -> bytes:
        turn = await self.get_turn_checked(student_id, turn_id)
        tts_path = turn.get("ttsAudioPath")
        if not tts_path:
            raise RepositoryError("Spoken audio not available for this turn.", 404, "AUDIO_NOT_FOUND")
        if self._is_local:
            assert self._local is not None
            target = self._local.base_dir / "voice-tts" / tts_path
            if not target.exists():
                raise RepositoryError("TTS audio file missing on disk.", 404, "AUDIO_NOT_FOUND")
            return target.read_bytes()

        assert self._sb is not None
        return await self._sb.download_document_bytes("voice-audio", tts_path)

    # ------------------------------------------------------------------------
    # Session Completion & Diagnostic Report
    # ------------------------------------------------------------------------
    async def complete_session(
        self,
        *,
        student_id: str,
        session_id: str,
        reason: str,
        model_metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        session = await self.get_session_checked(student_id, session_id)
        existing_report = await self._get_session_report(session_id)
        if existing_report and session["status"] == "completed":
            return await self.get_session_detail(student_id, session_id)

        turns = await self._list_session_turns(session_id)
        objectives = await self._list_topic_objectives(session["topicId"])
        mastery_states = await self._list_topic_mastery(student_id, session["topicId"])
        evidence = await self._list_session_evidence(session_id)

        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                trow = self._local._conn.execute(
                    "SELECT * FROM topics WHERE id = ?", (session["topicId"],)
                ).fetchone()
            topic = self._local._row_to_dict(trow, {"source_pages"}) or {}
        else:
            assert self._sb is not None
            trows = await self._sb._rest(
                "GET", "topics", params={"id": f"eq.{session['topicId']}", "limit": "1"}
            )
            topic = _camel_keys(trows[0]) or {}

        report_payload = synthesize_diagnostic_report(
            topic=topic,
            objectives=objectives,
            evidence_rows=evidence,
            mastery_rows=mastery_states,
            turns=turns,
            model_metadata=model_metadata or {"assessmentVersion": "phase4-v1"},
        )

        now = _now_iso()
        report_id = str(uuid4())
        if not existing_report:
            if self._is_local:
                assert self._local is not None
                with self._local._lock:
                    self._local._conn.execute(
                        """
                        INSERT INTO diagnostic_reports (
                          id, session_id, student_id, course_id, topic_id,
                          overall_summary, strengths, gaps, suspected_misconceptions,
                          recommended_next_steps, confidence_level,
                          insufficient_evidence_flag, model_metadata, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            report_id,
                            session_id,
                            student_id,
                            session["courseId"],
                            session["topicId"],
                            report_payload["overallSummary"],
                            json.dumps(report_payload["strengths"]),
                            json.dumps(report_payload["gaps"]),
                            json.dumps(report_payload["suspectedMisconceptions"]),
                            json.dumps(report_payload["recommendedNextSteps"]),
                            report_payload["confidenceLevel"],
                            1 if report_payload["insufficientEvidenceFlag"] else 0,
                            json.dumps(report_payload["modelMetadata"]),
                            now,
                        ),
                    )
                    self._local._conn.execute(
                        "UPDATE assessment_evidence SET report_id = ? WHERE session_id = ? AND report_id IS NULL",
                        (report_id, session_id),
                    )
                    self._local._conn.commit()
            else:
                assert self._sb is not None
                inserted = await self._sb._rest(
                    "POST",
                    "diagnostic_reports",
                    json_body={
                        "id": report_id,
                        "session_id": session_id,
                        "student_id": student_id,
                        "course_id": session["courseId"],
                        "topic_id": session["topicId"],
                        "overall_summary": report_payload["overallSummary"],
                        "strengths": report_payload["strengths"],
                        "gaps": report_payload["gaps"],
                        "suspected_misconceptions": report_payload["suspectedMisconceptions"],
                        "recommended_next_steps": report_payload["recommendedNextSteps"],
                        "confidence_level": report_payload["confidenceLevel"],
                        "insufficient_evidence_flag": report_payload["insufficientEvidenceFlag"],
                        "model_metadata": report_payload["modelMetadata"],
                    },
                    prefer="return=representation",
                )
                persisted_id = inserted[0]["id"] if inserted else report_id
                await self._sb._rest(
                    "PATCH",
                    "assessment_evidence",
                    params={"session_id": f"eq.{session_id}", "report_id": "is.null"},
                    json_body={"report_id": persisted_id},
                    prefer="return=minimal",
                )

        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                self._local._conn.execute(
                    """
                    UPDATE voice_sessions
                    SET status = 'completed', ended_at = COALESCE(ended_at, ?),
                        stop_reason = COALESCE(stop_reason, ?),
                        last_active_at = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (now, reason, now, now, session_id),
                )
                self._local._conn.commit()
        else:
            assert self._sb is not None
            await self._sb._rest(
                "PATCH",
                "voice_sessions",
                params={"id": f"eq.{session_id}"},
                json_body={
                    "status": "completed",
                    "ended_at": now,
                    "stop_reason": reason,
                    "last_active_at": now,
                },
                prefer="return=minimal",
            )

        return await self.get_session_detail(student_id, session_id)
