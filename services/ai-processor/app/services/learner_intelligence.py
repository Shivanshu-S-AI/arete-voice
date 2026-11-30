"""Phase 5 Longitudinal Learner Intelligence & Evidence-Based Mastery Policy Engine."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any
from uuid import uuid4

from app.services.repository import (
    AreteRepository,
    LocalDevRepository,
    RepositoryError,
    SupabaseRepository,
    _camel_keys,
    _now_iso,
)

MASTERY_POLICY_VERSION = "phase5-v1"

SUBSTANTIVE_CLASSIFICATIONS = {
    "demonstrated",
    "incomplete_reasoning",
    "uncertain",
    "possible_misconception",
}


@dataclass(slots=True)
class MasteryEvaluation:
    state: str
    confidence: float
    evidence_count: int
    attempt_count: int
    reassessment_count: int
    has_conflicting_evidence: bool
    conflicting_signal: bool
    is_reassessment: bool
    reason: str
    policy_version: str
    last_assessed_at: str | None


def evaluate_mastery_policy(
    existing_state: str | None,
    evidence_history: list[dict[str, Any]],
) -> MasteryEvaluation:
    """
    Modular, deterministic evidence aggregation policy (`phase5-v1`).

    Core guarantees:
    1. Non-substantive / noisy turns (`insufficient_evidence`) never advance or penalize mastery.
    2. One single correct answer never establishes `demonstrated` alone; >=2 consistent
       substantive demonstrations (or cross-evidence high confidence + established trajectory)
       are required.
    3. One single minor partial/incomplete answer does not automatically revoke already
       established `demonstrated` understanding.
    4. Conflicting or suspected-misconception evidence preserves the conflict explicitly
       (`has_conflicting_evidence=True`) and uses `uncertain` / reassessment guidance rather
       than silently overwriting history.
    """
    substantive = [
        ev
        for ev in evidence_history
        if ev.get("classification") in SUBSTANTIVE_CLASSIFICATIONS
    ]
    prev = existing_state or "not_yet_assessed"

    if not substantive:
        return MasteryEvaluation(
            state=prev,
            confidence=0.0,
            evidence_count=len(evidence_history),
            attempt_count=0,
            reassessment_count=0,
            has_conflicting_evidence=False,
            conflicting_signal=False,
            is_reassessment=False,
            reason="Insufficient substantive diagnostic evidence collected so far.",
            policy_version=MASTERY_POLICY_VERSION,
            last_assessed_at=evidence_history[-1].get("createdAt") if evidence_history else None,
        )

    distinct_sessions: list[str] = []
    for ev in substantive:
        sid = ev.get("sessionId")
        if sid and sid not in distinct_sessions:
            distinct_sessions.append(sid)

    attempt_count = len(substantive)
    reassessment_count = max(0, len(distinct_sessions) - 1) if distinct_sessions else max(0, attempt_count - 1)
    is_reassessment = (
        len(distinct_sessions) > 1
        or (attempt_count > 1 and prev in {"uncertain", "emerging", "demonstrated"})
    )

    clear_items = [e for e in substantive if e.get("classification") == "demonstrated"]
    misconception_items = [e for e in substantive if e.get("classification") == "possible_misconception"]
    high_conf_clears = [
        e for e in clear_items if float(e.get("confidenceScore") or 0.0) >= 0.72
    ]

    latest = substantive[-1]
    latest_cls = str(latest.get("classification") or "uncertain")
    tail_two = [str(e.get("classification")) for e in substantive[-2:]]

    # Detect conflict when positive mastery signals coexist with recent misconception/uncertain turns
    conflicting_signal = bool(
        (clear_items and latest_cls in {"possible_misconception", "uncertain"})
        or (prev == "demonstrated" and latest_cls in {"possible_misconception", "uncertain"})
    )
    has_conflict = bool(
        misconception_items
        and clear_items
        and not (len(substantive) >= 2 and tail_two == ["demonstrated", "demonstrated"])
    ) or conflicting_signal

    reason: str
    if latest_cls == "possible_misconception":
        if len(high_conf_clears) >= 2 and len(misconception_items) == 1:
            new_state = "emerging"
            reason = (
                "Recent suspected misconception conflicted with prior strong demonstrations; "
                "downgraded conservatively to Emerging with conflict preserved."
            )
        else:
            new_state = "uncertain"
            reason = (
                "Suspected misconception detected; held at Uncertain until subsequent "
                "explanations resolve the ambiguity."
            )
    elif prev == "demonstrated" and latest_cls == "incomplete_reasoning":
        # Protect established mastery against one minor incomplete turn unless consecutive gaps repeat
        if len(tail_two) == 2 and all(
            c in {"incomplete_reasoning", "uncertain", "possible_misconception"} for c in tail_two
        ):
            new_state = "emerging"
            reason = (
                "Repeated incomplete explanations followed earlier demonstration; "
                "adjusted to Emerging for targeted practice."
            )
        else:
            new_state = "demonstrated"
            reason = (
                "Preserved Demonstrated state; a single partial explanation does not "
                "erase consistent prior mastery."
            )
    elif (
        (len(high_conf_clears) >= 2 and substantive[-2:] == high_conf_clears[-2:])
        or (prev == "demonstrated" and latest_cls == "demonstrated")
        or (
            len(high_conf_clears) == 1
            and float(high_conf_clears[0].get("confidenceScore") or 0.0) >= 0.85
            and len(substantive) >= 2
            and len(misconception_items) == 0
            and latest_cls == "demonstrated"
        )
    ):
        new_state = "demonstrated"
        reason = (
            f"Consistent clear evidence across {attempt_count} substantive assessment(s) "
            "confirms Demonstrated mastery."
        )
    elif len(clear_items) == 1 and attempt_count == 1:
        new_state = "emerging"
        reason = (
            "First correct explanation recorded as Emerging; one answer alone does not "
            "confirm long-term mastery without follow-up confirmation."
        )
    elif len(clear_items) >= 1 or any(
        e.get("classification") == "incomplete_reasoning" for e in substantive
    ):
        new_state = "emerging"
        reason = (
            "Partial or developing understanding observed; further guided explanation "
            "and confirmation will strengthen mastery."
        )
    else:
        new_state = "uncertain"
        reason = "Evidence remains ambiguous across turns; follow-up diagnostic probe recommended."

    avg_conf = sum(float(e.get("confidenceScore") or 0.0) for e in substantive[-5:]) / min(
        len(substantive), 5
    )

    return MasteryEvaluation(
        state=new_state,
        confidence=round(min(max(avg_conf, 0.0), 1.0), 3),
        evidence_count=len(evidence_history),
        attempt_count=attempt_count,
        reassessment_count=reassessment_count,
        has_conflicting_evidence=has_conflict,
        conflicting_signal=conflicting_signal,
        is_reassessment=is_reassessment,
        reason=reason,
        policy_version=MASTERY_POLICY_VERSION,
        last_assessed_at=latest.get("createdAt"),
    )


def compute_honest_progress_metrics(
    mastery_rows: list[dict[str, Any]],
    published_objective_ids: set[str],
) -> dict[str, Any]:
    """
    Computes strictly transparent learner coverage & understanding metrics.
    Never treats unassessed objectives as either mastered or failed in ratios.
    """
    total = len(published_objective_ids)
    by_obj = {m.get("objectiveId"): m for m in mastery_rows if m.get("objectiveId") in published_objective_ids}
    assessed_rows = [
        m for m in by_obj.values() if m.get("state") in {"demonstrated", "emerging", "uncertain"}
    ]
    assessed = len(assessed_rows)
    unassessed = max(0, total - assessed)
    demonstrated = sum(1 for m in assessed_rows if m.get("state") == "demonstrated")

    coverage_pct = round((assessed / total) * 100.0, 1) if total > 0 else 0.0
    demo_among_assessed = round((demonstrated / assessed) * 100.0, 1) if assessed > 0 else None

    if total == 0:
        explanation = "No published learning objectives available yet."
    elif assessed == 0:
        explanation = (
            f"0 of {total} published objectives assessed so far. Mastery percentage is omitted "
            "until real diagnostic evidence is collected."
        )
    else:
        explanation = (
            f"{assessed} of {total} published objectives assessed ({unassessed} unassessed excluded from mastery ratio); "
            f"{demonstrated} of {assessed} assessed objectives are Demonstrated."
        )

    return {
        "totalPublishedObjectives": total,
        "assessedObjectives": assessed,
        "unassessedObjectives": unassessed,
        "coveragePercentage": coverage_pct,
        "demonstratedAmongAssessedPercentage": demo_among_assessed,
        "explanation": explanation,
    }


def _count_states(
    mastery_rows: list[dict[str, Any]],
    objective_ids: list[str],
) -> dict[str, int]:
    by_obj = {m.get("objectiveId"): m.get("state") for m in mastery_rows}
    counts = {"demonstrated": 0, "emerging": 0, "uncertain": 0, "notYetAssessed": 0}
    for oid in objective_ids:
        st = by_obj.get(oid) or "not_yet_assessed"
        if st == "demonstrated":
            counts["demonstrated"] += 1
        elif st == "emerging":
            counts["emerging"] += 1
        elif st == "uncertain":
            counts["uncertain"] += 1
        else:
            counts["notYetAssessed"] += 1
    return counts


class LearnerIntelligenceService:
    """Manages longitudinal state history, prerequisite-aware recommendations, and learner insights."""

    def __init__(self, repo: AreteRepository) -> None:
        self.repo = repo
        self._is_local = isinstance(repo, LocalDevRepository)
        self._local = repo if isinstance(repo, LocalDevRepository) else None
        self._sb = repo if isinstance(repo, SupabaseRepository) else None

    async def record_state_evaluation(
        self,
        *,
        student_id: str,
        course_id: str,
        topic_id: str,
        objective_id: str,
        session_id: str | None,
        turn_id: str | None,
        evidence_id: str | None,
        previous_state: str,
        evaluation: MasteryEvaluation,
        trigger_classification: str,
    ) -> dict[str, Any]:
        """Appends an immutable longitudinal evaluation/transition entry."""
        hid = str(uuid4())
        now = _now_iso()
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                self._local._conn.execute(
                    """
                    INSERT INTO learning_objective_state_history (
                      id, student_id, course_id, topic_id, objective_id,
                      session_id, turn_id, evidence_id,
                      previous_state, new_state, trigger_classification,
                      confidence_score, reason, policy_version,
                      conflicting_signal, is_reassessment, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        hid,
                        student_id,
                        course_id,
                        topic_id,
                        objective_id,
                        session_id,
                        turn_id,
                        evidence_id,
                        previous_state or "not_yet_assessed",
                        evaluation.state,
                        trigger_classification,
                        evaluation.confidence,
                        evaluation.reason,
                        evaluation.policy_version,
                        1 if evaluation.conflicting_signal else 0,
                        1 if evaluation.is_reassessment else 0,
                        now,
                    ),
                )
                self._local._conn.commit()
            return {"id": hid, "previousState": previous_state, "newState": evaluation.state}

        assert self._sb is not None
        rows = await self._sb._rest(
            "POST",
            "learning_objective_state_history",
            json_body={
                "id": hid,
                "student_id": student_id,
                "course_id": course_id,
                "topic_id": topic_id,
                "objective_id": objective_id,
                "session_id": session_id,
                "turn_id": turn_id,
                "evidence_id": evidence_id,
                "previous_state": previous_state or "not_yet_assessed",
                "new_state": evaluation.state,
                "trigger_classification": trigger_classification,
                "confidence_score": evaluation.confidence,
                "reason": evaluation.reason,
                "policy_version": evaluation.policy_version,
                "conflicting_signal": evaluation.conflicting_signal,
                "is_reassessment": evaluation.is_reassessment,
            },
            prefer="return=representation",
        )
        return _camel_keys(rows[0]) if rows else {"id": hid}

    async def refresh_student_recommendations(
        self,
        *,
        student_id: str,
        course_id: str,
        topic_id: str,
    ) -> None:
        """
        Deterministically synchronizes active revision, prerequisite_review, and reassessment
        recommendations for a student on a topic based strictly on real mastery & prerequisites.
        """
        now = _now_iso()
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                topic_row = self._local._conn.execute(
                    "SELECT * FROM topics WHERE id = ?", (topic_id,)
                ).fetchone()
                topic = self._local._row_to_dict(topic_row, {"source_pages"}) or {}
                obj_rows = self._local._conn.execute(
                    "SELECT * FROM learning_objectives WHERE topic_id = ? AND review_status = 'published'",
                    (topic_id,),
                ).fetchall()
                objectives = [
                    self._local._row_to_dict(r, {"key_concepts", "common_misconceptions", "source_pages"}) or {}
                    for r in obj_rows
                ]
                m_rows = self._local._conn.execute(
                    "SELECT * FROM objective_mastery_states WHERE student_id = ? AND course_id = ?",
                    (student_id, course_id),
                ).fetchall()
                mastery_rows = [self._local._row_to_dict(r, bool_fields={"has_conflicting_evidence"}) or {} for r in m_rows]
                p_rows = self._local._conn.execute(
                    "SELECT * FROM topic_prerequisites WHERE topic_id = ?", (topic_id,)
                ).fetchall()
                prereqs = [self._local._row_to_dict(r) or {} for r in p_rows]
                all_topics_rows = self._local._conn.execute(
                    "SELECT * FROM topics WHERE course_id = ? AND review_status = 'published'", (course_id,)
                ).fetchall()
                topics_by_id = {
                    t["id"]: t
                    for t in [self._local._row_to_dict(r, {"source_pages"}) or {} for r in all_topics_rows]
                }
                all_objs_rows = self._local._conn.execute(
                    "SELECT * FROM learning_objectives WHERE course_id = ? AND review_status = 'published'",
                    (course_id,),
                ).fetchall()
                all_objs = [self._local._row_to_dict(r, {"source_pages"}) or {} for r in all_objs_rows]
                existing_recs = [
                    self._local._row_to_dict(r, {"source_pages", "evidence_snapshot"}) or {}
                    for r in self._local._conn.execute(
                        "SELECT * FROM learner_recommendations WHERE student_id = ? AND topic_id = ?",
                        (student_id, topic_id),
                    ).fetchall()
                ]
        else:
            assert self._sb is not None
            trows = await self._sb._rest("GET", "topics", params={"id": f"eq.{topic_id}", "limit": "1"})
            topic = _camel_keys(trows[0]) or {} if trows else {}
            objectives = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "learning_objectives",
                        params={"topic_id": f"eq.{topic_id}", "review_status": "eq.published"},
                    )
                    or []
                )
            ]
            mastery_rows = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "objective_mastery_states",
                        params={"student_id": f"eq.{student_id}", "course_id": f"eq.{course_id}"},
                    )
                    or []
                )
            ]
            prereqs = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET", "topic_prerequisites", params={"topic_id": f"eq.{topic_id}"}
                    )
                    or []
                )
            ]
            topics_by_id = {
                t["id"]: t
                for t in [
                    _camel_keys(r) or {}
                    for r in (
                        await self._sb._rest(
                            "GET",
                            "topics",
                            params={"course_id": f"eq.{course_id}", "review_status": "eq.published"},
                        )
                        or []
                    )
                ]
            }
            all_objs = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "learning_objectives",
                        params={"course_id": f"eq.{course_id}", "review_status": "eq.published"},
                    )
                    or []
                )
            ]
            existing_recs = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "learner_recommendations",
                        params={"student_id": f"eq.{student_id}", "topic_id": f"eq.{topic_id}"},
                    )
                    or []
                )
            ]

        mastery_by_obj = {m["objectiveId"]: m for m in mastery_rows}
        source_doc_id = topic.get("sourceDocumentId")

        # Mark recommendations whose objective reached 'demonstrated' without conflict as completed
        for rec in existing_recs:
            if rec.get("status") != "active":
                continue
            oid = rec.get("objectiveId")
            ms = mastery_by_obj.get(oid) if oid else None
            if ms and ms.get("state") == "demonstrated" and not ms.get("hasConflictingEvidence"):
                await self._set_rec_status_internal(rec["id"], "completed", now)

        # Generate or maintain recommendations for weak / uncertain objectives
        for obj in objectives:
            oid = obj["id"]
            ms = mastery_by_obj.get(oid)
            if not ms:
                continue
            st = ms.get("state")
            has_conflict = bool(ms.get("hasConflictingEvidence"))
            pages = obj.get("sourcePages") or topic.get("sourcePages") or []

            if st == "uncertain" or has_conflict:
                rec_type = "reassessment"
                priority = "high"
                title = f"Reassess {obj.get('code') or 'objective'}: resolve conflicting or uncertain reasoning"
                rationale = (
                    ms.get("lastStateChangeReason")
                    or f"Conflicting or uncertain evidence observed on '{obj['statement']}'. Try another short voice check."
                )
            elif st == "emerging":
                rec_type = "revision"
                priority = "medium"
                concepts = ", ".join((obj.get("keyConcepts") or [])[:3])
                concept_note = f" focusing on {concepts}" if concepts else ""
                title = f"Strengthen {obj.get('code') or 'objective'} from Emerging to Demonstrated"
                rationale = (
                    f"Partial understanding captured for '{obj['statement']}'. Review source material"
                    f"{concept_note} and confirm with a follow-up explanation."
                )
            else:
                continue

            await self._upsert_active_recommendation(
                existing_recs=existing_recs,
                student_id=student_id,
                course_id=course_id,
                topic_id=topic_id,
                objective_id=oid,
                prerequisite_topic_id=None,
                recommendation_type=rec_type,
                priority=priority,
                title=title,
                rationale=rationale,
                source_document_id=source_doc_id,
                source_pages=pages,
                evidence_snapshot={
                    "state": st,
                    "attemptCount": ms.get("attemptCount", ms.get("evidenceCount", 0)),
                    "hasConflict": has_conflict,
                },
                now=now,
            )

        # Prerequisite-aware recommendation if current topic shows struggle and prerequisite isn't mastered
        topic_struggling = any(
            (mastery_by_obj.get(o["id"]) or {}).get("state") in {"uncertain", "emerging"}
            for o in objectives
        )
        if topic_struggling and prereqs:
            for pr in prereqs:
                pt_id = pr.get("prerequisiteTopicId")
                pt = topics_by_id.get(pt_id)
                if not pt:
                    continue
                pt_objs = [o for o in all_objs if o.get("topicId") == pt_id]
                pt_unmastered = any(
                    (mastery_by_obj.get(o["id"]) or {}).get("state") != "demonstrated"
                    for o in pt_objs
                )
                if not pt_objs or pt_unmastered:
                    await self._upsert_active_recommendation(
                        existing_recs=existing_recs,
                        student_id=student_id,
                        course_id=course_id,
                        topic_id=topic_id,
                        objective_id=None,
                        prerequisite_topic_id=pt_id,
                        recommendation_type="prerequisite_review",
                        priority="high",
                        title=f"Revisit prerequisite: {pt['title']}",
                        rationale=(
                            f"Before advancing further in '{topic.get('title')}', solidify prerequisite "
                            f"'{pt['title']}' ({pr.get('rationale') or 'foundational dependency'})."
                        ),
                        source_document_id=pt.get("sourceDocumentId") or source_doc_id,
                        source_pages=pt.get("sourcePages") or [],
                        evidence_snapshot={"prerequisiteTopicId": pt_id},
                        now=now,
                    )

    async def _set_rec_status_internal(self, rec_id: str, status: str, now: str) -> None:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                self._local._conn.execute(
                    "UPDATE learner_recommendations SET status = ?, updated_at = ? WHERE id = ?",
                    (status, now, rec_id),
                )
                self._local._conn.commit()
            return
        assert self._sb is not None
        await self._sb._rest(
            "PATCH",
            "learner_recommendations",
            params={"id": f"eq.{rec_id}"},
            json_body={"status": status},
            prefer="return=minimal",
        )

    async def _upsert_active_recommendation(
        self,
        *,
        existing_recs: list[dict[str, Any]],
        student_id: str,
        course_id: str,
        topic_id: str,
        objective_id: str | None,
        prerequisite_topic_id: str | None,
        recommendation_type: str,
        priority: str,
        title: str,
        rationale: str,
        source_document_id: str | None,
        source_pages: list[int],
        evidence_snapshot: dict[str, Any],
        now: str,
    ) -> None:
        match = next(
            (
                r
                for r in existing_recs
                if r.get("status") == "active"
                and r.get("recommendationType") == recommendation_type
                and r.get("objectiveId") == objective_id
                and r.get("prerequisiteTopicId") == prerequisite_topic_id
            ),
            None,
        )
        if match:
            if self._is_local:
                assert self._local is not None
                with self._local._lock:
                    self._local._conn.execute(
                        """
                        UPDATE learner_recommendations
                        SET priority = ?, title = ?, rationale = ?, source_document_id = ?,
                            source_pages = ?, evidence_snapshot = ?, updated_at = ?
                        WHERE id = ?
                        """,
                        (
                            priority,
                            title,
                            rationale,
                            source_document_id,
                            json.dumps(source_pages),
                            json.dumps(evidence_snapshot),
                            now,
                            match["id"],
                        ),
                    )
                    self._local._conn.commit()
            else:
                assert self._sb is not None
                await self._sb._rest(
                    "PATCH",
                    "learner_recommendations",
                    params={"id": f"eq.{match['id']}"},
                    json_body={
                        "priority": priority,
                        "title": title,
                        "rationale": rationale,
                        "source_document_id": source_document_id,
                        "source_pages": source_pages,
                        "evidence_snapshot": evidence_snapshot,
                    },
                    prefer="return=minimal",
                )
            return

        rec_id = str(uuid4())
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                self._local._conn.execute(
                    """
                    INSERT INTO learner_recommendations (
                      id, student_id, course_id, topic_id, objective_id,
                      prerequisite_topic_id, recommendation_type, priority,
                      title, rationale, source_document_id, source_pages,
                      status, evidence_snapshot, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
                    """,
                    (
                        rec_id,
                        student_id,
                        course_id,
                        topic_id,
                        objective_id,
                        prerequisite_topic_id,
                        recommendation_type,
                        priority,
                        title,
                        rationale,
                        source_document_id,
                        json.dumps(source_pages),
                        json.dumps(evidence_snapshot),
                        now,
                        now,
                    ),
                )
                self._local._conn.commit()
        else:
            assert self._sb is not None
            await self._sb._rest(
                "POST",
                "learner_recommendations",
                json_body={
                    "id": rec_id,
                    "student_id": student_id,
                    "course_id": course_id,
                    "topic_id": topic_id,
                    "objective_id": objective_id,
                    "prerequisite_topic_id": prerequisite_topic_id,
                    "recommendation_type": recommendation_type,
                    "priority": priority,
                    "title": title,
                    "rationale": rationale,
                    "source_document_id": source_document_id,
                    "source_pages": source_pages,
                    "status": "active",
                    "evidence_snapshot": evidence_snapshot,
                },
                prefer="return=minimal",
            )

    async def update_recommendation_status(
        self,
        *,
        student_id: str,
        recommendation_id: str,
        status: str,
    ) -> dict[str, Any]:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                row = self._local._conn.execute(
                    "SELECT * FROM learner_recommendations WHERE id = ?",
                    (recommendation_id,),
                ).fetchone()
            rec = self._local._row_to_dict(row, {"source_pages", "evidence_snapshot"})
            if not rec:
                raise RepositoryError("Recommendation not found.", 404, "NOT_FOUND")
            if rec["studentId"] != student_id:
                raise RepositoryError("Forbidden.", 403, "FORBIDDEN")
            now = _now_iso()
            await self._set_rec_status_internal(recommendation_id, status, now)
            rec["status"] = status
            rec["updatedAt"] = now
            return rec

        assert self._sb is not None
        rows = await self._sb._rest(
            "GET",
            "learner_recommendations",
            params={"id": f"eq.{recommendation_id}", "limit": "1"},
        )
        if not rows:
            raise RepositoryError("Recommendation not found.", 404, "NOT_FOUND")
        rec = _camel_keys(rows[0]) or {}
        if rec["studentId"] != student_id:
            raise RepositoryError("Forbidden.", 403, "FORBIDDEN")
        await self._set_rec_status_internal(recommendation_id, status, _now_iso())
        rec["status"] = status
        return rec

    async def _is_enrolled_student(self, user_id: str, course_id: str) -> bool:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                row = self._local._conn.execute(
                    """
                    SELECT 1 FROM course_enrollments e
                    JOIN courses c ON c.id = e.course_id
                    WHERE e.course_id = ? AND e.student_id = ? AND e.status = 'active'
                      AND c.status = 'published'
                    """,
                    (course_id, user_id),
                ).fetchone()
            return row is not None
        assert self._sb is not None
        crows = await self._sb._rest(
            "GET", "courses", params={"id": f"eq.{course_id}", "status": "eq.published", "select": "id"}
        )
        if not crows:
            return False
        erows = await self._sb._rest(
            "GET",
            "course_enrollments",
            params={
                "course_id": f"eq.{course_id}",
                "student_id": f"eq.{user_id}",
                "status": "eq.active",
                "select": "id",
            },
        )
        return bool(erows)

    async def get_student_objective_insight(
        self,
        *,
        student_id: str,
        objective_id: str,
    ) -> dict[str, Any]:
        """Returns complete historical reasoning, evidence, prerequisites & sources for one objective."""
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                obj_row = self._local._conn.execute(
                    "SELECT * FROM learning_objectives WHERE id = ? AND review_status = 'published'",
                    (objective_id,),
                ).fetchone()
                obj = self._local._row_to_dict(
                    obj_row,
                    {"key_concepts", "common_misconceptions", "assessment_criteria", "source_pages"},
                )
            if not obj:
                raise RepositoryError("Published learning objective not found.", 404, "NOT_FOUND")
            if not await self._is_enrolled_student(student_id, obj["courseId"]):
                raise RepositoryError("Not enrolled in this course.", 403, "FORBIDDEN")
            course = await self.repo.get_course(obj["courseId"]) or {}

            with self._local._lock:
                topic = self._local._row_to_dict(
                    self._local._conn.execute(
                        "SELECT * FROM topics WHERE id = ?", (obj["topicId"],)
                    ).fetchone(),
                    {"source_pages"},
                ) or {}
                subj = self._local._row_to_dict(
                    self._local._conn.execute(
                        "SELECT id, title FROM subjects WHERE id = ?", (topic.get("subjectId"),)
                    ).fetchone()
                )
                chap = (
                    self._local._row_to_dict(
                        self._local._conn.execute(
                            "SELECT id, title FROM chapters WHERE id = ?", (topic.get("chapterId"),)
                        ).fetchone()
                    )
                    if topic.get("chapterId")
                    else None
                )
                ms = self._local._row_to_dict(
                    self._local._conn.execute(
                        "SELECT * FROM objective_mastery_states WHERE student_id = ? AND objective_id = ?",
                        (student_id, objective_id),
                    ).fetchone(),
                    bool_fields={"has_conflicting_evidence"},
                )
                if ms and "confidenceScore" not in ms and "confidence" in ms:
                    ms["confidenceScore"] = ms["confidence"]
                hist = [
                    self._local._row_to_dict(r, bool_fields={"conflicting_signal", "is_reassessment"}) or {}
                    for r in self._local._conn.execute(
                        """
                        SELECT * FROM learning_objective_state_history
                        WHERE student_id = ? AND objective_id = ?
                        ORDER BY created_at DESC
                        """,
                        (student_id, objective_id),
                    ).fetchall()
                ]
                ev = [
                    self._local._row_to_dict(r) or {}
                    for r in self._local._conn.execute(
                        """
                        SELECT * FROM assessment_evidence
                        WHERE student_id = ? AND objective_id = ?
                        ORDER BY created_at DESC
                        """,
                        (student_id, objective_id),
                    ).fetchall()
                ]
                recs = [
                    self._local._row_to_dict(r, {"source_pages", "evidence_snapshot"}) or {}
                    for r in self._local._conn.execute(
                        """
                        SELECT * FROM learner_recommendations
                        WHERE student_id = ? AND topic_id = ?
                          AND (objective_id = ? OR objective_id IS NULL)
                        ORDER BY created_at DESC
                        """,
                        (student_id, topic["id"], objective_id),
                    ).fetchall()
                ]
                prereq_rows = [
                    self._local._row_to_dict(r) or {}
                    for r in self._local._conn.execute(
                        "SELECT * FROM topic_prerequisites WHERE topic_id = ?", (topic["id"],)
                    ).fetchall()
                ]
                course_objs = [
                    self._local._row_to_dict(r) or {}
                    for r in self._local._conn.execute(
                        "SELECT * FROM learning_objectives WHERE course_id = ? AND review_status = 'published'",
                        (course["id"],),
                    ).fetchall()
                ]
                course_topics = {
                    t["id"]: t
                    for t in [
                        self._local._row_to_dict(r) or {}
                        for r in self._local._conn.execute(
                            "SELECT * FROM topics WHERE course_id = ? AND review_status = 'published'",
                            (course["id"],),
                        ).fetchall()
                    ]
                }
                course_mstates = {
                    m["objectiveId"]: m["state"]
                    for m in [
                        self._local._row_to_dict(r) or {}
                        for r in self._local._conn.execute(
                            "SELECT objective_id, state FROM objective_mastery_states WHERE student_id = ? AND course_id = ?",
                            (student_id, course["id"]),
                        ).fetchall()
                    ]
                }
        else:
            assert self._sb is not None
            orows = await self._sb._rest(
                "GET",
                "learning_objectives",
                params={"id": f"eq.{objective_id}", "review_status": "eq.published", "limit": "1"},
            )
            if not orows:
                raise RepositoryError("Published learning objective not found.", 404, "NOT_FOUND")
            obj = _camel_keys(orows[0]) or {}
            if not await self._is_enrolled_student(student_id, obj["courseId"]):
                raise RepositoryError("Not enrolled in this course.", 403, "FORBIDDEN")

            trows = await self._sb._rest("GET", "topics", params={"id": f"eq.{obj['topicId']}", "limit": "1"})
            topic = _camel_keys(trows[0]) or {} if trows else {}
            course = await self.repo.get_course(obj["courseId"]) or {}
            srows = await self._sb._rest(
                "GET", "subjects", params={"id": f"eq.{topic.get('subjectId')}", "select": "id,title", "limit": "1"}
            )
            subj = _camel_keys(srows[0]) if srows else None
            chap = None
            if topic.get("chapterId"):
                crows = await self._sb._rest(
                    "GET", "chapters", params={"id": f"eq.{topic['chapterId']}", "select": "id,title", "limit": "1"}
                )
                chap = _camel_keys(crows[0]) if crows else None
            mrows = await self._sb._rest(
                "GET",
                "objective_mastery_states",
                params={"student_id": f"eq.{student_id}", "objective_id": f"eq.{objective_id}", "limit": "1"},
            )
            ms = _camel_keys(mrows[0]) if mrows else None
            hist = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "learning_objective_state_history",
                        params={
                            "student_id": f"eq.{student_id}",
                            "objective_id": f"eq.{objective_id}",
                            "order": "created_at.desc",
                        },
                    )
                    or []
                )
            ]
            ev = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "assessment_evidence",
                        params={
                            "student_id": f"eq.{student_id}",
                            "objective_id": f"eq.{objective_id}",
                            "order": "created_at.desc",
                        },
                    )
                    or []
                )
            ]
            recs = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "learner_recommendations",
                        params={
                            "student_id": f"eq.{student_id}",
                            "topic_id": f"eq.{topic['id']}",
                            "order": "created_at.desc",
                        },
                    )
                    or []
                )
            ]
            recs = [r for r in recs if r.get("objectiveId") in {None, objective_id}]
            prereq_rows = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest("GET", "topic_prerequisites", params={"topic_id": f"eq.{topic['id']}"})
                    or []
                )
            ]
            course_objs = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "learning_objectives",
                        params={"course_id": f"eq.{course['id']}", "review_status": "eq.published"},
                    )
                    or []
                )
            ]
            course_topics = {
                t["id"]: t
                for t in [
                    _camel_keys(r) or {}
                    for r in (
                        await self._sb._rest(
                            "GET",
                            "topics",
                            params={"course_id": f"eq.{course['id']}", "review_status": "eq.published"},
                        )
                        or []
                    )
                ]
            }
            course_mstates = {
                m["objectiveId"]: m["state"]
                for m in [
                    _camel_keys(r) or {}
                    for r in (
                        await self._sb._rest(
                            "GET",
                            "objective_mastery_states",
                            params={"student_id": f"eq.{student_id}", "course_id": f"eq.{course['id']}"},
                        )
                        or []
                    )
                ]
            }

        source_doc = None
        source_pages: list[dict[str, Any]] = []
        src_id = topic.get("sourceDocumentId")
        if src_id:
            detail = await self.repo.get_document_detail(src_id)
            if detail and detail["document"].get("status") == "published":
                d = detail["document"]
                source_doc = {
                    "id": d["id"],
                    "title": d["title"],
                    "originalFilename": d["originalFilename"],
                }
                cited = set(obj.get("sourcePages") or topic.get("sourcePages") or [])
                source_pages = [p for p in detail.get("pages", []) if not cited or p["pageNumber"] in cited][:5]

        prereq_out = []
        for pr in prereq_rows:
            pt = course_topics.get(pr.get("prerequisiteTopicId"))
            if not pt:
                continue
            p_objs = [o for o in course_objs if o.get("topicId") == pt["id"]]
            prereq_out.append(
                {
                    "topicId": pt["id"],
                    "topicTitle": pt["title"],
                    "rationale": pr.get("rationale"),
                    "objectiveStates": [
                        {
                            "objectiveId": po["id"],
                            "statement": po["statement"],
                            "state": course_mstates.get(po["id"], "not_yet_assessed"),
                        }
                        for po in p_objs
                    ],
                }
            )

        return {
            "course": {"id": course["id"], "code": course["code"], "title": course["title"]},
            "subject": subj,
            "chapter": chap,
            "topic": {
                "id": topic["id"],
                "title": topic["title"],
                "summary": topic.get("summary"),
                "sourceDocumentId": topic.get("sourceDocumentId"),
                "sourcePages": topic.get("sourcePages") or [],
            },
            "objective": obj,
            "masteryState": ms,
            "effectiveState": ms["state"] if ms else "not_yet_assessed",
            "stateHistory": hist,
            "evidence": ev,
            "recommendations": recs,
            "prerequisites": prereq_out,
            "sourceDocument": source_doc,
            "sourcePages": source_pages,
        }

    async def build_student_progress_extensions(
        self,
        *,
        student_id: str,
        courses_by_id: dict[str, dict[str, Any]],
        institutions_by_id: dict[str, dict[str, Any]],
        subjects: list[dict[str, Any]],
        chapters: list[dict[str, Any]],
        topics: list[dict[str, Any]],
        objectives: list[dict[str, Any]],
        mastery_rows: list[dict[str, Any]],
    ) -> dict[str, Any]:
        """Builds Phase 5 hierarchy, honest progress ratios, state history, and recommendations."""
        enrolled_ids = list(courses_by_id.keys())
        hist_rows: list[dict[str, Any]] = []
        rec_rows: list[dict[str, Any]] = []

        if enrolled_ids:
            if self._is_local:
                assert self._local is not None
                with self._local._lock:
                    hist_rows = [
                        self._local._row_to_dict(r, bool_fields={"conflicting_signal", "is_reassessment"}) or {}
                        for r in self._local._conn.execute(
                            """
                            SELECT * FROM learning_objective_state_history
                            WHERE student_id = ?
                            ORDER BY created_at DESC LIMIT 30
                            """,
                            (student_id,),
                        ).fetchall()
                    ]
                    rec_rows = [
                        self._local._row_to_dict(r, {"source_pages", "evidence_snapshot"}) or {}
                        for r in self._local._conn.execute(
                            """
                            SELECT * FROM learner_recommendations
                            WHERE student_id = ? AND status != 'dismissed'
                            ORDER BY CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,
                                     created_at DESC
                            """,
                            (student_id,),
                        ).fetchall()
                    ]
            else:
                assert self._sb is not None
                hist_rows = [
                    _camel_keys(r) or {}
                    for r in (
                        await self._sb._rest(
                            "GET",
                            "learning_objective_state_history",
                            params={"student_id": f"eq.{student_id}", "order": "created_at.desc", "limit": "30"},
                        )
                        or []
                    )
                ]
                rec_rows = [
                    _camel_keys(r) or {}
                    for r in (
                        await self._sb._rest(
                            "GET",
                            "learner_recommendations",
                            params={"student_id": f"eq.{student_id}", "status": "neq.dismissed", "order": "created_at.desc"},
                        )
                        or []
                    )
                ]

        # Ensure normalization of SQLite `confidence` -> `confidenceScore`
        norm_mastery: list[dict[str, Any]] = []
        for m in mastery_rows:
            copy_m = dict(m)
            if "confidenceScore" not in copy_m and "confidence" in copy_m:
                copy_m["confidenceScore"] = copy_m["confidence"]
            norm_mastery.append(copy_m)

        mastery_by_obj = {m["objectiveId"]: m for m in norm_mastery}
        objs_by_id = {o["id"]: o for o in objectives}
        topics_by_id = {t["id"]: t for t in topics}

        honest_overall = compute_honest_progress_metrics(
            norm_mastery, {o["id"] for o in objectives}
        )

        # Build Institution -> Course -> Subject -> Chapter -> Topic -> Objective hierarchy
        hierarchy = []
        for cid, course in courses_by_id.items():
            c_objs = [o for o in objectives if o["courseId"] == cid]
            c_obj_ids = [o["id"] for o in c_objs]
            c_mastery = [m for m in norm_mastery if m["courseId"] == cid]
            c_subjects = sorted([s for s in subjects if s["courseId"] == cid], key=lambda x: x.get("sortOrder", 0))
            c_chapters = sorted([ch for ch in chapters if ch["courseId"] == cid], key=lambda x: x.get("sortOrder", 0))
            c_topics = sorted([t for t in topics if t["courseId"] == cid], key=lambda x: x.get("sortOrder", 0))

            subj_nodes = []
            for subj in c_subjects:
                s_chaps = [ch for ch in c_chapters if ch["subjectId"] == subj["id"]]
                s_topics = [t for t in c_topics if t["subjectId"] == subj["id"]]

                chap_nodes = []
                for ch in s_chaps:
                    ch_topics = [t for t in s_topics if t.get("chapterId") == ch["id"]]
                    if ch_topics:
                        chap_nodes.append(
                            {
                                "chapter": {"id": ch["id"], "title": ch["title"]},
                                "topics": [
                                    self._build_topic_progress_node(t, c_objs, c_mastery, mastery_by_obj)
                                    for t in ch_topics
                                ],
                            }
                        )
                unchaptered = [t for t in s_topics if not t.get("chapterId")]
                if unchaptered:
                    chap_nodes.append(
                        {
                            "chapter": None,
                            "topics": [
                                self._build_topic_progress_node(t, c_objs, c_mastery, mastery_by_obj)
                                for t in unchaptered
                            ],
                        }
                    )
                if chap_nodes:
                    subj_nodes.append(
                        {"subject": {"id": subj["id"], "title": subj["title"]}, "chapters": chap_nodes}
                    )

            inst = institutions_by_id.get(course.get("institutionId", ""))
            hierarchy.append(
                {
                    "course": {
                        "id": course["id"],
                        "code": course["code"],
                        "title": course["title"],
                        "institutionId": course["institutionId"],
                        "programmeId": course.get("programmeId"),
                    },
                    "institutionName": inst["name"] if inst else None,
                    "metrics": compute_honest_progress_metrics(c_mastery, set(c_obj_ids)),
                    "counts": _count_states(c_mastery, c_obj_ids),
                    "subjects": subj_nodes,
                }
            )

        enriched_history = []
        for h in hist_rows:
            obj = objs_by_id.get(h["objectiveId"])
            t = topics_by_id.get(h["topicId"])
            c = courses_by_id.get(h["courseId"])
            if not obj or not t or not c:
                continue
            enriched_history.append(
                {
                    "history": h,
                    "objectiveStatement": obj["statement"],
                    "objectiveCode": obj.get("code"),
                    "topicTitle": t["title"],
                    "courseCode": c["code"],
                }
            )

        priority_rank = {"high": 0, "medium": 1, "low": 2}
        rec_rows.sort(
            key=lambda r: (
                0 if r.get("status") == "active" else 1,
                priority_rank.get(str(r.get("priority")), 9),
            )
        )
        enriched_recs = []
        for r in rec_rows:
            c = courses_by_id.get(r["courseId"])
            t = topics_by_id.get(r["topicId"])
            pt = topics_by_id.get(r.get("prerequisiteTopicId") or "")
            enriched_recs.append(
                {
                    **r,
                    "topicTitle": t["title"] if t else None,
                    "courseCode": c["code"] if c else None,
                    "prerequisiteTopicTitle": pt["title"] if pt else None,
                }
            )

        return {
            "honestMetrics": honest_overall,
            "hierarchy": hierarchy,
            "stateHistory": enriched_history,
            "recommendations": enriched_recs,
        }

    def _build_topic_progress_node(
        self,
        topic: dict[str, Any],
        course_objs: list[dict[str, Any]],
        course_mastery: list[dict[str, Any]],
        mastery_by_obj: dict[str, dict[str, Any]],
    ) -> dict[str, Any]:
        t_objs = sorted([o for o in course_objs if o["topicId"] == topic["id"]], key=lambda x: x.get("sortOrder", 0))
        t_obj_ids = [o["id"] for o in t_objs]
        entries = []
        for o in t_objs:
            ms = mastery_by_obj.get(o["id"])
            entries.append(
                {
                    "objective": o,
                    "state": ms,
                    "effectiveState": ms["state"] if ms else "not_yet_assessed",
                    "attemptCount": int((ms or {}).get("attemptCount") or (ms or {}).get("evidenceCount") or 0),
                    "reassessmentCount": int((ms or {}).get("reassessmentCount") or 0),
                    "hasConflictingEvidence": bool((ms or {}).get("hasConflictingEvidence")),
                    "lastAssessedAt": (ms or {}).get("lastAssessedAt"),
                    "lastStateChangeReason": (ms or {}).get("lastStateChangeReason"),
                }
            )
        return {
            "topic": {
                "id": topic["id"],
                "title": topic["title"],
                "summary": topic.get("summary"),
                "subjectId": topic["subjectId"],
                "chapterId": topic.get("chapterId"),
                "courseId": topic["courseId"],
                "sourceDocumentId": topic.get("sourceDocumentId"),
                "sourcePages": topic.get("sourcePages") or [],
            },
            "counts": _count_states(course_mastery, t_obj_ids),
            "objectives": entries,
        }
