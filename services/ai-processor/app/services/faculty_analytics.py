"""Phase 5 Faculty Analytics, Cohort Privacy Guardrails, Misconception Clustering & Interventions."""

from __future__ import annotations

import json
import re
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from app.core.config import Settings
from app.schemas.contracts import StructuredMisconceptionClusterOutput
from app.services.llm_client import LlmClientError, LlmJsonClient
from app.services.repository import (
    AreteRepository,
    LocalDevRepository,
    RepositoryError,
    SupabaseRepository,
    _camel_keys,
    _now_iso,
)

PERIOD_DAYS_MAP = {"7d": 7, "30d": 30, "90d": 90, "all": 0}

_DIFFICULTY_PATTERNS: list[tuple[str, str, str, tuple[str, ...]]] = [
    (
        "termination_base_case",
        "Missing or unclear base-case termination condition",
        "termination",
        ("base case", "terminat", "infinite loop", "stop condition", "stopping condition"),
    ),
    (
        "nested_call_stack",
        "Difficulty tracing nested call stack frames",
        "execution_trace",
        ("nested", "call stack", "frame", "stack depth", "stack"),
    ),
    (
        "return_unwind_order",
        "Confusion around return value propagation / unwind sequence",
        "control_flow",
        ("return", "unwind", "backtrack", "reverse order", "propagat"),
    ),
    (
        "asymptotic_bound_confusion",
        "Conflating upper bound (Big-O) with tight or exact bound (Big-Theta)",
        "asymptotic_bounds",
        ("exact runtime", "tight bound", "upper bound", "big-o", "theta", "omega"),
    ),
    (
        "deadlock_conditions",
        "Omitting necessary Coffman condition (circular wait / no preemption)",
        "concurrency",
        ("circular wait", "preemption", "hold and wait", "mutual exclusion", "deadlock"),
    ),
]


def _slugify_key(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "_", text.strip().lower()).strip("_")
    return cleaned[:64] or "conceptual_gap"


def _parse_dt(val: str | None) -> datetime | None:
    if not val:
        return None
    try:
        normalized = val.replace("Z", "+00:00")
        dt = datetime.fromisoformat(normalized)
        return dt if dt.tzinfo else dt.replace(tzinfo=UTC)
    except ValueError:
        return None


def _within_period(iso_ts: str | None, period: str, now_dt: datetime) -> bool:
    days = PERIOD_DAYS_MAP.get(period, 0)
    if days <= 0:
        return True
    dt = _parse_dt(iso_ts)
    if dt is None:
        return False
    return dt >= now_dt - timedelta(days=days)


def _classify_evidence_cluster(
    ev: dict[str, Any],
    objective: dict[str, Any],
) -> tuple[str, str, str]:
    """
    Deterministically assigns a granular `(cluster_key, canonical_label, category)` to a difficulty
    evidence item so distinct conceptual errors under one topic/objective stay separated.
    """
    label = (ev.get("misconceptionLabel") or "").strip()
    if label:
        lower = label.lower()
        for key, canonical, cat, needles in _DIFFICULTY_PATTERNS:
            if any(n in lower for n in needles):
                return key, canonical, cat
        return _slugify_key(label), label[:140], "identified_misconception"

    combined = " ".join(
        part
        for part in [
            str(ev.get("reasoningSummary") or ""),
            str(ev.get("quoteExcerpt") or ""),
        ]
        if part
    ).lower()

    for m in objective.get("commonMisconceptions") or []:
        m_str = str(m).strip()
        if m_str and any(tok in combined for tok in re.findall(r"[a-z]{4,}", m_str.lower())[:3]):
            return _slugify_key(m_str), m_str[:140], "curriculum_misconception"

    for key, canonical, cat, needles in _DIFFICULTY_PATTERNS:
        if any(n in combined for n in needles):
            return key, canonical, cat

    if ev.get("classification") == "incomplete_reasoning":
        concepts = [str(c) for c in (objective.get("keyConcepts") or []) if str(c).strip()]
        if concepts:
            label_text = f"Incomplete explanation of {concepts[0]}"
            return f"incomplete_{_slugify_key(concepts[0])}", label_text[:140], "incomplete_reasoning"
        return "incomplete_step_reasoning", "Partial causal explanation without full step-by-step trace", "incomplete_reasoning"

    return "ambiguous_conceptual_understanding", "Ambiguous or conflicting reasoning requiring clarification", "uncertain_concept"


class FacultyAnalyticsService:
    """Privacy-preserving institutional & course cohort intelligence service (zero private transcripts/PII)."""

    def __init__(self, repo: AreteRepository, settings: Settings) -> None:
        self.repo = repo
        self.settings = settings
        self._is_local = isinstance(repo, LocalDevRepository)
        self._local = repo if isinstance(repo, LocalDevRepository) else None
        self._sb = repo if isinstance(repo, SupabaseRepository) else None

    async def _require_course_manager(self, actor_id: str, course_id: str) -> dict[str, Any]:
        if not await self.repo.can_manage_course(actor_id, course_id):
            raise RepositoryError(
                "Only course faculty or institution admins can view course analytics.",
                403,
                "FORBIDDEN",
            )
        course = await self.repo.get_course(course_id)
        if not course:
            raise RepositoryError("Course not found.", 404, "NOT_FOUND")
        return course

    async def _load_institution(self, institution_id: str) -> dict[str, Any]:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                row = self._local._conn.execute(
                    "SELECT * FROM institutions WHERE id = ?", (institution_id,)
                ).fetchone()
            return self._local._row_to_dict(row) or {}
        assert self._sb is not None
        rows = await self._sb._rest(
            "GET", "institutions", params={"id": f"eq.{institution_id}", "limit": "1"}
        )
        return _camel_keys(rows[0]) or {} if rows else {}

    async def update_institution_analytics_settings(
        self,
        *,
        actor_id: str,
        institution_id: str,
        min_cohort_size: int,
    ) -> dict[str, Any]:
        is_admin = await self.repo.is_institution_member(
            actor_id, institution_id, {"institution_admin"}
        )
        if not is_admin:
            raise RepositoryError(
                "Only institution administrators can update analytics privacy thresholds.",
                403,
                "FORBIDDEN",
            )
        if min_cohort_size < 5 or min_cohort_size > 50:
            raise RepositoryError(
                "Minimum cohort privacy threshold must be between 5 and 50 students.",
                422,
                "VALIDATION_ERROR",
            )
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                self._local._conn.execute(
                    "UPDATE institutions SET analytics_min_cohort_size = ? WHERE id = ?",
                    (min_cohort_size, institution_id),
                )
                self._local._conn.commit()
        else:
            assert self._sb is not None
            await self._sb._rest(
                "PATCH",
                "institutions",
                params={"id": f"eq.{institution_id}"},
                json_body={"analytics_min_cohort_size": min_cohort_size},
                prefer="return=minimal",
            )
        return await self._load_institution(institution_id)

    async def _load_course_analytics_raw(self, course_id: str) -> dict[str, Any]:
        """
        Loads strictly structured curriculum, anonymized enrollment count/IDs (for distinct cohort sizing only),
        mastery states, state history, structured assessment_evidence, clusters, and interventions.
        NEVER reads profiles names/emails, session_turns, raw audio, or diagnostic_reports.
        """
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                subjects = [
                    self._local._row_to_dict(r) or {}
                    for r in self._local._conn.execute(
                        "SELECT id, title, sort_order FROM subjects WHERE course_id = ? AND review_status = 'published' ORDER BY sort_order ASC",
                        (course_id,),
                    ).fetchall()
                ]
                chapters = [
                    self._local._row_to_dict(r) or {}
                    for r in self._local._conn.execute(
                        "SELECT id, subject_id, title, sort_order FROM chapters WHERE course_id = ? AND review_status = 'published' ORDER BY sort_order ASC",
                        (course_id,),
                    ).fetchall()
                ]
                topics = [
                    self._local._row_to_dict(r, {"source_pages"}) or {}
                    for r in self._local._conn.execute(
                        "SELECT id, subject_id, chapter_id, title, summary, sort_order, source_pages FROM topics WHERE course_id = ? AND review_status = 'published' ORDER BY sort_order ASC",
                        (course_id,),
                    ).fetchall()
                ]
                objectives = [
                    self._local._row_to_dict(r, {"key_concepts", "common_misconceptions", "source_pages"}) or {}
                    for r in self._local._conn.execute(
                        "SELECT id, topic_id, course_id, code, statement, key_concepts, common_misconceptions, sort_order, source_pages FROM learning_objectives WHERE course_id = ? AND review_status = 'published' ORDER BY sort_order ASC",
                        (course_id,),
                    ).fetchall()
                ]
                enrollments = [
                    self._local._row_to_dict(r) or {}
                    for r in self._local._conn.execute(
                        "SELECT student_id FROM course_enrollments WHERE course_id = ? AND status = 'active'",
                        (course_id,),
                    ).fetchall()
                ]
                mastery_rows = [
                    self._local._row_to_dict(r, bool_fields={"has_conflicting_evidence"}) or {}
                    for r in self._local._conn.execute(
                        """
                        SELECT student_id, objective_id, topic_id, state, confidence, evidence_count,
                               attempt_count, reassessment_count, has_conflicting_evidence, last_assessed_at
                        FROM objective_mastery_states WHERE course_id = ?
                        """,
                        (course_id,),
                    ).fetchall()
                ]
                evidence_rows = [
                    self._local._row_to_dict(r) or {}
                    for r in self._local._conn.execute(
                        """
                        SELECT id, student_id, topic_id, objective_id, classification,
                               confidence_score, reasoning_summary, quote_excerpt,
                               misconception_label, created_at
                        FROM assessment_evidence WHERE course_id = ?
                        ORDER BY created_at ASC
                        """,
                        (course_id,),
                    ).fetchall()
                ]
                history_rows = [
                    self._local._row_to_dict(r, bool_fields={"conflicting_signal", "is_reassessment"}) or {}
                    for r in self._local._conn.execute(
                        """
                        SELECT id, student_id, topic_id, objective_id, previous_state, new_state,
                               trigger_classification, conflicting_signal, is_reassessment, created_at
                        FROM learning_objective_state_history WHERE course_id = ?
                        ORDER BY created_at ASC
                        """,
                        (course_id,),
                    ).fetchall()
                ]
                prereq_rows = [
                    self._local._row_to_dict(r) or {}
                    for r in self._local._conn.execute(
                        """
                        SELECT tp.* FROM topic_prerequisites tp
                        JOIN topics t ON t.id = tp.topic_id
                        WHERE t.course_id = ?
                        """,
                        (course_id,),
                    ).fetchall()
                ]
                clusters = [
                    self._local._row_to_dict(r, {"sample_quotes", "model_metadata"}, {"ai_assisted"}) or {}
                    for r in self._local._conn.execute(
                        "SELECT * FROM misconception_clusters WHERE course_id = ? ORDER BY observation_count DESC",
                        (course_id,),
                    ).fetchall()
                ]
                interventions = [
                    self._local._row_to_dict(r, {"supporting_metrics"}, {"ai_assisted"}) or {}
                    for r in self._local._conn.execute(
                        "SELECT * FROM faculty_intervention_recommendations WHERE course_id = ? ORDER BY created_at DESC",
                        (course_id,),
                    ).fetchall()
                ]
        else:
            assert self._sb is not None
            subjects = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "subjects",
                        params={
                            "course_id": f"eq.{course_id}",
                            "review_status": "eq.published",
                            "select": "id,title,sort_order",
                            "order": "sort_order.asc",
                        },
                    )
                    or []
                )
            ]
            chapters = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "chapters",
                        params={
                            "course_id": f"eq.{course_id}",
                            "review_status": "eq.published",
                            "select": "id,subject_id,title,sort_order",
                            "order": "sort_order.asc",
                        },
                    )
                    or []
                )
            ]
            topics = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "topics",
                        params={
                            "course_id": f"eq.{course_id}",
                            "review_status": "eq.published",
                            "select": "id,subject_id,chapter_id,title,summary,sort_order,source_pages",
                            "order": "sort_order.asc",
                        },
                    )
                    or []
                )
            ]
            objectives = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "learning_objectives",
                        params={
                            "course_id": f"eq.{course_id}",
                            "review_status": "eq.published",
                            "select": "id,topic_id,course_id,code,statement,key_concepts,common_misconceptions,sort_order,source_pages",
                            "order": "sort_order.asc",
                        },
                    )
                    or []
                )
            ]
            enrollments = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "course_enrollments",
                        params={"course_id": f"eq.{course_id}", "status": "eq.active", "select": "student_id"},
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
                        params={
                            "course_id": f"eq.{course_id}",
                            "select": "student_id,objective_id,topic_id,state,confidence_score,evidence_count,attempt_count,reassessment_count,has_conflicting_evidence,last_assessed_at",
                        },
                    )
                    or []
                )
            ]
            evidence_rows = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "assessment_evidence",
                        params={
                            "course_id": f"eq.{course_id}",
                            "select": "id,student_id,topic_id,objective_id,classification,confidence_score,reasoning_summary,quote_excerpt,misconception_label,created_at",
                            "order": "created_at.asc",
                        },
                    )
                    or []
                )
            ]
            history_rows = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "learning_objective_state_history",
                        params={
                            "course_id": f"eq.{course_id}",
                            "select": "id,student_id,topic_id,objective_id,previous_state,new_state,trigger_classification,conflicting_signal,is_reassessment,created_at",
                            "order": "created_at.asc",
                        },
                    )
                    or []
                )
            ]
            topic_ids = [t["id"] for t in topics]
            prereq_rows = []
            if topic_ids:
                prereq_rows = [
                    _camel_keys(r) or {}
                    for r in (
                        await self._sb._rest(
                            "GET",
                            "topic_prerequisites",
                            params={"topic_id": f"in.({','.join(topic_ids)})"},
                        )
                        or []
                    )
                ]
            clusters = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "misconception_clusters",
                        params={"course_id": f"eq.{course_id}", "order": "observation_count.desc"},
                    )
                    or []
                )
            ]
            interventions = [
                _camel_keys(r) or {}
                for r in (
                    await self._sb._rest(
                        "GET",
                        "faculty_intervention_recommendations",
                        params={"course_id": f"eq.{course_id}", "order": "created_at.desc"},
                    )
                    or []
                )
            ]

        return {
            "subjects": subjects,
            "chapters": chapters,
            "topics": topics,
            "objectives": objectives,
            "enrolledIds": {e["studentId"] for e in enrollments if e.get("studentId")},
            "masteryRows": mastery_rows,
            "evidenceRows": evidence_rows,
            "historyRows": history_rows,
            "prereqRows": prereq_rows,
            "clusters": clusters,
            "interventions": interventions,
        }

    async def recompute_course_clusters_and_interventions(
        self,
        *,
        actor_id: str,
        course_id: str,
    ) -> dict[str, Any]:
        """Clusters structured cohort difficulties & refreshes evidence-grounded faculty interventions."""
        course = await self._require_course_manager(actor_id, course_id)
        raw = await self._load_course_analytics_raw(course_id)

        objectives_by_id = {o["id"]: o for o in raw["objectives"]}
        topics_by_id = {t["id"]: t for t in raw["topics"]}
        enrolled_ids: set[str] = raw["enrolledIds"]

        # Group non-clear evidence items per objective -> granular sub-pattern clusters
        diff_ev_by_obj: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for ev in raw["evidenceRows"]:
            if ev.get("classification") in {"possible_misconception", "incomplete_reasoning", "uncertain"}:
                oid = ev.get("objectiveId")
                if oid in objectives_by_id:
                    diff_ev_by_obj[oid].append(ev)

        now = _now_iso()
        new_clusters: list[dict[str, Any]] = []

        for oid, ev_list in diff_ev_by_obj.items():
            obj = objectives_by_id[oid]
            grouped: dict[tuple[str, str, str], list[dict[str, Any]]] = defaultdict(list)
            for ev in ev_list:
                key, label, cat = _classify_evidence_cluster(ev, obj)
                grouped[(key, label, cat)].append(ev)

            # Optional LLM grouping enhancement only when configured AND sufficient evidence (>=4 items)
            ai_assisted = False
            llm_model_meta: dict[str, Any] = {}
            if self.settings.llm_configured and len(ev_list) >= 4:
                ai_clusters = await self._try_llm_cluster_objective(obj, ev_list)
                if ai_clusters:
                    valid_ids = {e["id"] for e in ev_list}
                    ev_by_id = {e["id"]: e for e in ev_list}
                    rebuilt: dict[tuple[str, str, str], list[dict[str, Any]]] = {}
                    for cl in ai_clusters:
                        matched = [ev_by_id[eid] for eid in cl.matched_evidence_ids if eid in valid_ids]
                        if len(matched) >= 2:
                            rebuilt[(_slugify_key(cl.cluster_key), cl.canonical_label, cl.category)] = matched
                    if rebuilt:
                        grouped = rebuilt
                        ai_assisted = True
                        llm_model_meta = {"model": self.settings.llm_model, "provider": self.settings.llm_provider}

            for (ckey, clabel, cat), items in grouped.items():
                # Never claim a cohort misconception trend without >= 2 observations
                if len(items) < 2:
                    continue
                distinct_students = {it["studentId"] for it in items if it.get("studentId")}
                affected_count = len(distinct_students)
                # Privacy invariant (Section 7): never expose verbatim student transcript excerpts
                # to faculty analytics by default, regardless of cohort size.
                sample_quotes: list[str] = []

                latest_ts = max((it.get("createdAt") or now for it in items), default=now)
                cid = str(uuid4())
                summary = (
                    f"{len(items)} structured observation(s) across {affected_count} learner(s) on "
                    f"{obj.get('code') or 'objective'}: {clabel}."
                )
                cluster_row = {
                    "id": cid,
                    "institutionId": course["institutionId"],
                    "courseId": course_id,
                    "topicId": obj["topicId"],
                    "objectiveId": oid,
                    "clusterKey": ckey,
                    "canonicalLabel": clabel,
                    "category": cat,
                    "evidenceSummary": summary,
                    "observationCount": len(items),
                    "affectedStudentCount": affected_count,
                    "sampleQuotes": sample_quotes,
                    "latestObservedAt": latest_ts,
                    "aiAssisted": ai_assisted,
                    "modelMetadata": llm_model_meta,
                }
                new_clusters.append(cluster_row)

        await self._replace_course_clusters(course_id, new_clusters, now)

        # Build evidence-grounded intervention suggestions cleanly
        existing_interventions = raw["interventions"]
        preserved_statuses = {
            (i.get("objectiveId"), i.get("interventionType")): i["status"]
            for i in existing_interventions
            if i.get("status") in {"acknowledged", "applied", "dismissed"}
        }
        prereq_by_topic: dict[str, list[str]] = defaultdict(list)
        for pr in raw["prereqRows"]:
            prereq_by_topic[pr["topicId"]].append(pr["prerequisiteTopicId"])

        suggested: list[dict[str, Any]] = []
        mastery_by_obj: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for ms in raw["masteryRows"]:
            if ms.get("studentId") in enrolled_ids:
                mastery_by_obj[ms["objectiveId"]].append(ms)

        for cl in new_clusters:
            oid = cl["objectiveId"]
            tid = cl["topicId"]
            obj = objectives_by_id.get(oid, {})
            topic = topics_by_id.get(tid, {})
            cat = cl["category"]

            if prereq_by_topic.get(tid):
                pt_id = prereq_by_topic[tid][0]
                pt_title = (topics_by_id.get(pt_id) or {}).get("title") or "prerequisite concept"
                itype = "revisit_prerequisite"
                title = f"Revisit prerequisite '{pt_title}' before '{topic.get('title')}'"
                rationale = (
                    f"{cl['observationCount']} observation(s) on {obj.get('code') or 'objective'} "
                    f"({cl['canonicalLabel']}) suggest reviewing '{pt_title}' with the class."
                )
            elif cat in {"termination", "execution_trace", "control_flow", "incomplete_reasoning"}:
                itype = "add_examples"
                title = f"Walk through worked step-by-step examples for {obj.get('code') or topic.get('title')}"
                rationale = (
                    f"Cluster '{cl['canonicalLabel']}' appeared in {cl['observationCount']} assessments "
                    f"across {cl['affectedStudentCount']} learner(s). Stepwise worked examples address this pattern."
                )
            else:
                itype = "re_explain"
                title = f"Re-explain core distinction in {obj.get('code') or topic.get('title')}"
                rationale = (
                    f"{cl['observationCount']} structured observations flagged '{cl['canonicalLabel']}' "
                    f"on '{obj.get('statement')}'."
                )

            suggested.append(
                {
                    "id": str(uuid4()),
                    "institutionId": course["institutionId"],
                    "courseId": course_id,
                    "topicId": tid,
                    "objectiveId": oid,
                    "clusterId": cl["id"],
                    "interventionType": itype,
                    "title": title[:180],
                    "rationale": rationale,
                    "supportingMetrics": {
                        "observationCount": cl["observationCount"],
                        "affectedStudentCount": cl["affectedStudentCount"],
                        "clusterKey": cl["clusterKey"],
                    },
                    "aiAssisted": False,
                    "status": preserved_statuses.get((oid, itype), "suggested"),
                }
            )

        # Follow-up diagnostic suggestion for objectives with elevated uncertain/conflicting counts
        for oid, obj in objectives_by_id.items():
            states = mastery_by_obj.get(oid, [])
            uncertain_cnt = sum(1 for m in states if m.get("state") == "uncertain")
            conflict_cnt = sum(1 for m in states if m.get("hasConflictingEvidence"))
            if uncertain_cnt >= 2 or conflict_cnt >= 2:
                itype = "follow_up_diagnostic"
                topic = topics_by_id.get(obj["topicId"], {})
                suggested.append(
                    {
                        "id": str(uuid4()),
                        "institutionId": course["institutionId"],
                        "courseId": course_id,
                        "topicId": obj["topicId"],
                        "objectiveId": oid,
                        "clusterId": None,
                        "interventionType": itype,
                        "title": f"Assign targeted follow-up diagnostic on {obj.get('code') or topic.get('title')}",
                        "rationale": (
                            f"{uncertain_cnt} learner(s) show Uncertain mastery and {conflict_cnt} have "
                            f"conflicting signals on '{obj['statement']}'."
                        ),
                        "supportingMetrics": {
                            "uncertainCount": uncertain_cnt,
                            "conflictingCount": conflict_cnt,
                        },
                        "aiAssisted": False,
                        "status": preserved_statuses.get((oid, itype), "suggested"),
                    }
                )

        await self._replace_course_interventions(course_id, suggested, now)
        return {
            "clustersCount": len(new_clusters),
            "interventionsCount": len(suggested),
        }

    async def _try_llm_cluster_objective(
        self,
        objective: dict[str, Any],
        evidence_items: list[dict[str, Any]],
    ) -> list[Any]:
        try:
            llm = LlmJsonClient(self.settings)
            snippets = [
                {
                    "id": e["id"],
                    "classification": e.get("classification"),
                    "label": e.get("misconceptionLabel"),
                    "summary": e.get("reasoningSummary"),
                }
                for e in evidence_items[:25]
            ]
            system_prompt = (
                "You group anonymized student assessment evidence items on a single learning objective into "
                "distinct conceptual difficulty clusters. Keep distinct failure modes separate. "
                "NEVER invent patterns unsupported by matchedEvidenceIds. Respond ONLY in valid JSON matching:\n"
                '{"clusters":[{"clusterKey":"short_snake_key","canonicalLabel":"Short gap title",'
                '"category":"conceptual_gap","evidenceSummary":"1 concise sentence summary",'
                '"matchedEvidenceIds":["exact id from evidenceItems"]}],'
                '"recommendedInterventionType":"re_explain | add_examples | revisit_prerequisite | classroom_discussion | follow_up_diagnostic",'
                '"interventionTitle":"Short action title","interventionRationale":"1 short sentence rationale"}'
            )
            user_prompt = json.dumps(
                {
                    "objectiveCode": objective.get("code"),
                    "objectiveStatement": objective.get("statement"),
                    "evidenceItems": snippets,
                }
            )
            out = await llm.complete_json(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                schema=StructuredMisconceptionClusterOutput,
            )
            return out.clusters
        except LlmClientError:
            return []

    async def _replace_course_clusters(
        self,
        course_id: str,
        clusters: list[dict[str, Any]],
        now: str,
    ) -> None:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                self._local._conn.execute(
                    "DELETE FROM misconception_clusters WHERE course_id = ?", (course_id,)
                )
                for cl in clusters:
                    self._local._conn.execute(
                        """
                        INSERT INTO misconception_clusters (
                          id, institution_id, course_id, topic_id, objective_id,
                          cluster_key, canonical_label, category, evidence_summary,
                          observation_count, affected_student_count, sample_quotes,
                          latest_observed_at, ai_assisted, model_metadata, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            cl["id"],
                            cl["institutionId"],
                            course_id,
                            cl["topicId"],
                            cl["objectiveId"],
                            cl["clusterKey"],
                            cl["canonicalLabel"],
                            cl["category"],
                            cl["evidenceSummary"],
                            cl["observationCount"],
                            cl["affectedStudentCount"],
                            json.dumps(cl["sampleQuotes"]),
                            cl["latestObservedAt"],
                            1 if cl["aiAssisted"] else 0,
                            json.dumps(cl["modelMetadata"]),
                            now,
                            now,
                        ),
                    )
                self._local._conn.commit()
            return

        assert self._sb is not None
        await self._sb._rest(
            "DELETE", "misconception_clusters", params={"course_id": f"eq.{course_id}"}, prefer="return=minimal"
        )
        for cl in clusters:
            await self._sb._rest(
                "POST",
                "misconception_clusters",
                json_body={
                    "id": cl["id"],
                    "institution_id": cl["institutionId"],
                    "course_id": course_id,
                    "topic_id": cl["topicId"],
                    "objective_id": cl["objectiveId"],
                    "cluster_key": cl["clusterKey"],
                    "canonical_label": cl["canonicalLabel"],
                    "category": cl["category"],
                    "evidence_summary": cl["evidenceSummary"],
                    "observation_count": cl["observationCount"],
                    "affected_student_count": cl["affectedStudentCount"],
                    "sample_quotes": cl["sampleQuotes"],
                    "latest_observed_at": cl["latestObservedAt"],
                    "ai_assisted": cl["aiAssisted"],
                    "model_metadata": cl["modelMetadata"],
                },
                prefer="return=minimal",
            )

    async def _replace_course_interventions(
        self,
        course_id: str,
        interventions: list[dict[str, Any]],
        now: str,
    ) -> None:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                self._local._conn.execute(
                    "DELETE FROM faculty_intervention_recommendations WHERE course_id = ?",
                    (course_id,),
                )
                for item in interventions:
                    self._local._conn.execute(
                        """
                        INSERT INTO faculty_intervention_recommendations (
                          id, institution_id, course_id, topic_id, objective_id,
                          cluster_id, intervention_type, title, rationale,
                          supporting_metrics, ai_assisted, status, updated_by, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
                        """,
                        (
                            item["id"],
                            item["institutionId"],
                            course_id,
                            item["topicId"],
                            item["objectiveId"],
                            item["clusterId"],
                            item["interventionType"],
                            item["title"],
                            item["rationale"],
                            json.dumps(item["supportingMetrics"]),
                            1 if item["aiAssisted"] else 0,
                            item["status"],
                            now,
                            now,
                        ),
                    )
                self._local._conn.commit()
            return

        assert self._sb is not None
        await self._sb._rest(
            "DELETE",
            "faculty_intervention_recommendations",
            params={"course_id": f"eq.{course_id}"},
            prefer="return=minimal",
        )
        for item in interventions:
            await self._sb._rest(
                "POST",
                "faculty_intervention_recommendations",
                json_body={
                    "id": item["id"],
                    "institution_id": item["institutionId"],
                    "course_id": course_id,
                    "topic_id": item["topicId"],
                    "objective_id": item["objectiveId"],
                    "cluster_id": item["clusterId"],
                    "intervention_type": item["interventionType"],
                    "title": item["title"],
                    "rationale": item["rationale"],
                    "supporting_metrics": item["supportingMetrics"],
                    "ai_assisted": item["aiAssisted"],
                    "status": item["status"],
                },
                prefer="return=minimal",
            )

    async def update_intervention_status(
        self,
        *,
        actor_id: str,
        intervention_id: str,
        status: str,
    ) -> dict[str, Any]:
        if self._is_local:
            assert self._local is not None
            with self._local._lock:
                row = self._local._conn.execute(
                    "SELECT * FROM faculty_intervention_recommendations WHERE id = ?",
                    (intervention_id,),
                ).fetchone()
            item = self._local._row_to_dict(row, {"supporting_metrics"}, {"ai_assisted"})
            if not item:
                raise RepositoryError("Intervention recommendation not found.", 404, "NOT_FOUND")
            await self._require_course_manager(actor_id, item["courseId"])
            now = _now_iso()
            with self._local._lock:
                self._local._conn.execute(
                    """
                    UPDATE faculty_intervention_recommendations
                    SET status = ?, updated_by = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (status, actor_id, now, intervention_id),
                )
                self._local._conn.commit()
            item["status"] = status
            item["updatedBy"] = actor_id
            item["updatedAt"] = now
            return item

        assert self._sb is not None
        rows = await self._sb._rest(
            "GET",
            "faculty_intervention_recommendations",
            params={"id": f"eq.{intervention_id}", "limit": "1"},
        )
        if not rows:
            raise RepositoryError("Intervention recommendation not found.", 404, "NOT_FOUND")
        item = _camel_keys(rows[0]) or {}
        await self._require_course_manager(actor_id, item["courseId"])
        await self._sb._rest(
            "PATCH",
            "faculty_intervention_recommendations",
            params={"id": f"eq.{intervention_id}"},
            json_body={"status": status, "updated_by": actor_id},
            prefer="return=minimal",
        )
        item["status"] = status
        item["updatedBy"] = actor_id
        return item

    async def get_course_analytics_dashboard(
        self,
        *,
        actor_id: str,
        course_id: str,
        subject_id: str | None = None,
        topic_id: str | None = None,
        period: str = "all",
    ) -> dict[str, Any]:
        course = await self._require_course_manager(actor_id, course_id)
        inst = await self._load_institution(course["institutionId"])
        min_cohort = max(
            5, int(inst.get("analyticsMinCohortSize") or self.settings.analytics_min_cohort_size)
        )

        raw = await self._load_course_analytics_raw(course_id)
        if not raw["clusters"] and any(
            e.get("classification") in {"possible_misconception", "incomplete_reasoning", "uncertain"}
            for e in raw["evidenceRows"]
        ):
            # Auto-materialize initial clusters & interventions on first view without requiring manual button click
            await self.recompute_course_clusters_and_interventions(
                actor_id=actor_id, course_id=course_id
            )
            raw = await self._load_course_analytics_raw(course_id)

        now_dt = datetime.now(UTC)
        subjects_by_id = {s["id"]: s for s in raw["subjects"]}
        chapters_by_id = {c["id"]: c for c in raw["chapters"]}
        topics_by_id = {t["id"]: t for t in raw["topics"]}
        objectives_by_id = {o["id"]: o for o in raw["objectives"]}

        # Apply subject / topic filters to objectives
        filtered_topics = [
            t
            for t in raw["topics"]
            if (not subject_id or t.get("subjectId") == subject_id)
            and (not topic_id or t["id"] == topic_id)
        ]
        filtered_topic_ids = {t["id"] for t in filtered_topics}
        filtered_objs = [o for o in raw["objectives"] if o["topicId"] in filtered_topic_ids]
        filtered_obj_ids = {o["id"] for o in filtered_objs}

        enrolled_ids: set[str] = raw["enrolledIds"]
        enrolled_count = len(enrolled_ids)

        # Scope evidence and state history cleanly to assessment period + curriculum filter
        ev_filtered = [
            e
            for e in raw["evidenceRows"]
            if e.get("objectiveId") in filtered_obj_ids
            and e.get("studentId") in enrolled_ids
            and _within_period(e.get("createdAt"), period, now_dt)
        ]
        hist_filtered = [
            h
            for h in raw["historyRows"]
            if h.get("objectiveId") in filtered_obj_ids
            and h.get("studentId") in enrolled_ids
            and _within_period(h.get("createdAt"), period, now_dt)
        ]

        assessed_students_set = {
            m["studentId"]
            for m in raw["masteryRows"]
            if m.get("objectiveId") in filtered_obj_ids
            and m.get("studentId") in enrolled_ids
            and m.get("state") in {"demonstrated", "emerging", "uncertain"}
        }
        if period != "all":
            assessed_students_set = {e["studentId"] for e in ev_filtered if e.get("studentId")}
        assessed_student_count = len(assessed_students_set)

        # Privacy check: suppress detailed breakdown when enrolled cohort < min_cohort OR when a narrowed
        # filter (subject/topic/period) would expose 1..(min_cohort - 1) assessed students individually.
        is_filtered = bool(subject_id or topic_id or period != "all")
        enrolled_too_small = 0 < enrolled_count < min_cohort
        filtered_cohort_too_small = is_filtered and 0 < assessed_student_count < min_cohort
        privacy_suppressed = enrolled_too_small or filtered_cohort_too_small
        if enrolled_too_small:
            suppression_reason = (
                f"Active cohort has {enrolled_count} enrolled student(s), below the institutional privacy minimum of {min_cohort}. "
                "Per-objective distributions, weekly transitions, and misconception patterns are hidden to prevent re-identification."
            )
        elif filtered_cohort_too_small:
            suppression_reason = (
                f"Filtered selection matches {assessed_student_count} assessed student(s), below the institutional privacy minimum of {min_cohort}. "
                "Clear narrow filters or wait for more cohort participation before viewing subgroup insights."
            )
        else:
            suppression_reason = None

        # Build mastery lookup per (student_id, objective_id)
        state_lookup: dict[tuple[str, str], dict[str, Any]] = {}
        if period == "all":
            for m in raw["masteryRows"]:
                if m.get("objectiveId") in filtered_obj_ids and m.get("studentId") in enrolled_ids:
                    state_lookup[(m["studentId"], m["objectiveId"])] = m
        else:
            # Latest state within selected assessment period from state history
            for h in hist_filtered:
                key = (h["studentId"], h["objectiveId"])
                state_lookup[key] = {
                    "state": h["newState"],
                    "reassessmentCount": 1 if h.get("isReassessment") else 0,
                    "hasConflictingEvidence": bool(h.get("conflictingSignal")),
                }

        objective_rows: list[dict[str, Any]] = []
        tot_demo = tot_emerg = tot_unc = tot_nya = 0
        insufficient_objs = 0

        for obj in filtered_objs:
            t = topics_by_id.get(obj["topicId"], {})
            subj = subjects_by_id.get(t.get("subjectId", ""), {})
            chap = chapters_by_id.get(t.get("chapterId") or "", {})

            demo_c = emerg_c = unc_c = nya_c = reass_c = conf_c = 0
            for sid in enrolled_ids:
                ms = state_lookup.get((sid, obj["id"]))
                st = ms.get("state") if ms else "not_yet_assessed"
                if st == "demonstrated":
                    demo_c += 1
                elif st == "emerging":
                    emerg_c += 1
                elif st == "uncertain":
                    unc_c += 1
                else:
                    nya_c += 1
                if ms:
                    reass_c += int(ms.get("reassessmentCount") or 0)
                    if ms.get("hasConflictingEvidence"):
                        conf_c += 1

            assessed_obs = demo_c + emerg_c + unc_c
            if assessed_obs == 0:
                insufficient_objs += 1

            tot_demo += demo_c
            tot_emerg += emerg_c
            tot_unc += unc_c
            tot_nya += nya_c

            diff_idx = (
                round((unc_c + 0.5 * emerg_c) / assessed_obs, 3) if assessed_obs > 0 else None
            )

            objective_rows.append(
                {
                    "objectiveId": obj["id"],
                    "objectiveCode": obj.get("code"),
                    "objectiveStatement": obj["statement"],
                    "topicId": obj["topicId"],
                    "topicTitle": t.get("title") or "Topic",
                    "subjectId": subj.get("id") or "",
                    "subjectTitle": subj.get("title") or "Subject",
                    "chapterId": t.get("chapterId"),
                    "chapterTitle": chap.get("title") if chap else None,
                    "totalEnrolledStudents": enrolled_count,
                    "assessedStudents": 0 if privacy_suppressed else assessed_obs,
                    "demonstratedCount": 0 if privacy_suppressed else demo_c,
                    "emergingCount": 0 if privacy_suppressed else emerg_c,
                    "uncertainCount": 0 if privacy_suppressed else unc_c,
                    "notYetAssessedCount": 0 if privacy_suppressed else nya_c,
                    "difficultyIndex": None if privacy_suppressed else diff_idx,
                    "reassessmentCount": 0 if privacy_suppressed else reass_c,
                    "conflictingStudentCount": 0 if privacy_suppressed else conf_c,
                    "privacySuppressed": privacy_suppressed,
                }
            )

        topic_breakdowns: list[dict[str, Any]] = []
        for t in filtered_topics:
            t_objs = [o for o in objective_rows if o["topicId"] == t["id"]]
            subj = subjects_by_id.get(t.get("subjectId", ""), {})
            chap = chapters_by_id.get(t.get("chapterId") or "", {})
            incomp_c = sum(
                1
                for e in ev_filtered
                if e.get("topicId") == t["id"] and e.get("classification") == "incomplete_reasoning"
            )
            topic_breakdowns.append(
                {
                    "topicId": t["id"],
                    "topicTitle": t["title"],
                    "subjectId": subj.get("id") or "",
                    "subjectTitle": subj.get("title") or "Subject",
                    "chapterId": t.get("chapterId"),
                    "chapterTitle": chap.get("title") if chap else None,
                    "objectiveCount": len(t_objs),
                    "assessedObjectiveObservations": 0 if privacy_suppressed else sum(o["assessedStudents"] for o in t_objs),
                    "demonstratedCount": 0 if privacy_suppressed else sum(o["demonstratedCount"] for o in t_objs),
                    "emergingCount": 0 if privacy_suppressed else sum(o["emergingCount"] for o in t_objs),
                    "uncertainCount": 0 if privacy_suppressed else sum(o["uncertainCount"] for o in t_objs),
                    "notYetAssessedCount": 0 if privacy_suppressed else sum(o["notYetAssessedCount"] for o in t_objs),
                    "incompleteReasoningCount": 0 if privacy_suppressed else incomp_c,
                    "privacySuppressed": privacy_suppressed,
                }
            )

        # Weekly cohort assessment periods series (from history_rows)
        period_buckets: dict[str, dict[str, int]] = {}
        if not privacy_suppressed:
            for h in hist_filtered:
                dt = _parse_dt(h.get("createdAt"))
                if not dt:
                    continue
                week_start = (dt - timedelta(days=dt.weekday())).date().isoformat()
                bucket = period_buckets.setdefault(
                    week_start,
                    {
                        "assessmentEvents": 0,
                        "reassessmentEvents": 0,
                        "demonstratedTransitions": 0,
                        "emergingTransitions": 0,
                        "uncertainTransitions": 0,
                        "improvedOnReassessment": 0,
                    },
                )
                bucket["assessmentEvents"] += 1
                if h.get("isReassessment"):
                    bucket["reassessmentEvents"] += 1
                    prev_s, new_s = h.get("previousState"), h.get("newState")
                    if (prev_s in {"not_yet_assessed", "uncertain"} and new_s in {"emerging", "demonstrated"}) or (
                        prev_s == "emerging" and new_s == "demonstrated"
                    ):
                        bucket["improvedOnReassessment"] += 1
                if h.get("newState") == "demonstrated":
                    bucket["demonstratedTransitions"] += 1
                elif h.get("newState") == "emerging":
                    bucket["emergingTransitions"] += 1
                elif h.get("newState") == "uncertain":
                    bucket["uncertainTransitions"] += 1

        period_series = [
            {"periodStart": k, **v} for k, v in sorted(period_buckets.items())
        ]

        hardest = sorted(
            [o for o in objective_rows if o["difficultyIndex"] is not None],
            key=lambda x: (-float(x["difficultyIndex"] or 0.0), -x["uncertainCount"]),
        )[:5]

        # Scope misconception clusters & interventions to filters + suppress if cohort too small
        clusters_out = []
        if not privacy_suppressed:
            for cl in raw["clusters"]:
                if cl["objectiveId"] not in filtered_obj_ids:
                    continue
                obj = objectives_by_id.get(cl["objectiveId"], {})
                topic = topics_by_id.get(cl["topicId"], {})
                clusters_out.append(
                    {
                        **cl,
                        "topicTitle": topic.get("title"),
                        "objectiveCode": obj.get("code"),
                        "objectiveStatement": obj.get("statement"),
                    }
                )

        interventions_out = []
        if not privacy_suppressed:
            for iv in raw["interventions"]:
                if iv["topicId"] not in filtered_topic_ids:
                    continue
                if iv.get("objectiveId") and iv["objectiveId"] not in filtered_obj_ids:
                    continue
                obj = objectives_by_id.get(iv.get("objectiveId") or "", {})
                topic = topics_by_id.get(iv["topicId"], {})
                interventions_out.append(
                    {
                        **iv,
                        "topicTitle": topic.get("title"),
                        "objectiveCode": obj.get("code"),
                        "objectiveStatement": obj.get("statement"),
                    }
                )

        total_reassessments = 0 if privacy_suppressed else sum(p["reassessmentEvents"] for p in period_series)
        reassess_improved = 0 if privacy_suppressed else sum(p["improvedOnReassessment"] for p in period_series)

        return {
            "course": {
                "id": course["id"],
                "code": course["code"],
                "title": course["title"],
                "academicTerm": course.get("academicTerm"),
                "status": course["status"],
                "institutionId": course["institutionId"],
                "programmeId": course.get("programmeId"),
            },
            "filters": {
                "subjectId": subject_id,
                "topicId": topic_id,
                "period": period,
            },
            "privacy": {
                "minCohortSize": min_cohort,
                "enrolledStudentCount": enrolled_count,
                "assessedStudentCount": 0 if privacy_suppressed else assessed_student_count,
                "privacySuppressed": privacy_suppressed,
                "suppressionReason": suppression_reason,
                "note": (
                    "Aggregated from structured diagnostic evidence only. Raw student audio, "
                    "private conversation transcripts, and individual student identifiers are excluded."
                ),
            },
            "summary": {
                "totalPublishedObjectives": len(filtered_objs),
                "cohortDistribution": {
                    "totalStudents": enrolled_count,
                    "assessedStudents": 0 if privacy_suppressed else assessed_student_count,
                    "notYetAssessedStudents": 0 if privacy_suppressed else max(0, enrolled_count - assessed_student_count),
                    "demonstrated": 0 if privacy_suppressed else tot_demo,
                    "emerging": 0 if privacy_suppressed else tot_emerg,
                    "uncertain": 0 if privacy_suppressed else tot_unc,
                    "notYetAssessed": 0 if privacy_suppressed else tot_nya,
                },
                "totalEvidenceObservations": 0 if privacy_suppressed else len(ev_filtered),
                "totalReassessments": total_reassessments,
                "reassessmentImprovedCount": reassess_improved,
                "insufficientDataObjectivesCount": insufficient_objs,
            },
            "filterOptions": {
                "subjects": [{"id": s["id"], "title": s["title"]} for s in raw["subjects"]],
                "topics": [
                    {
                        "id": t["id"],
                        "title": t["title"],
                        "subjectId": t["subjectId"],
                        "chapterId": t.get("chapterId"),
                    }
                    for t in raw["topics"]
                ],
            },
            "topicBreakdowns": topic_breakdowns,
            "objectiveBreakdowns": objective_rows,
            "hardestObjectives": hardest,
            "periodSeries": period_series,
            "misconceptionClusters": clusters_out,
            "interventions": interventions_out,
        }

    async def get_institution_overview(
        self,
        *,
        actor_id: str,
        institution_id: str | None = None,
        programme_id: str | None = None,
        period: str = "all",
    ) -> dict[str, Any]:
        institutions = await self.repo.list_user_institutions(actor_id)
        # Keep only institutions where caller holds faculty or institution_admin membership
        managed_insts: list[dict[str, Any]] = []
        for inst in institutions:
            role = await self.repo.get_institution_role(actor_id, inst["id"])
            if role in {"faculty", "institution_admin"}:
                loaded = await self._load_institution(inst["id"])
                managed_insts.append(
                    {
                        "id": inst["id"],
                        "name": inst["name"],
                        "code": inst["code"],
                        "slug": inst["slug"],
                        "analyticsMinCohortSize": max(
                            5,
                            int(
                                loaded.get("analyticsMinCohortSize")
                                or self.settings.analytics_min_cohort_size
                            ),
                        ),
                        "viewerRole": role,
                    }
                )

        if not managed_insts:
            raise RepositoryError(
                "Institutional analytics requires faculty or institution_admin role.",
                403,
                "FORBIDDEN",
            )

        active = next((i for i in managed_insts if i["id"] == institution_id), managed_insts[0])
        programmes = await self.repo.list_programmes(active["id"])
        all_courses = await self.repo.list_courses([active["id"]])

        courses_out = []
        for c in all_courses:
            if programme_id and c.get("programmeId") != programme_id:
                continue
            if not await self.repo.can_manage_course(actor_id, c["id"]):
                continue
            dash = await self.get_course_analytics_dashboard(
                actor_id=actor_id, course_id=c["id"], period=period
            )
            dist = dash["summary"]["cohortDistribution"]
            courses_out.append(
                {
                    "course": {
                        "id": c["id"],
                        "code": c["code"],
                        "title": c["title"],
                        "academicTerm": c.get("academicTerm"),
                        "status": c["status"],
                        "programmeId": c.get("programmeId"),
                    },
                    "enrolledStudents": dist["totalStudents"],
                    "assessedStudents": dist["assessedStudents"],
                    "objectiveCount": dash["summary"]["totalPublishedObjectives"],
                    "demonstratedCount": dist["demonstrated"],
                    "emergingCount": dist["emerging"],
                    "uncertainCount": dist["uncertain"],
                    "notYetAssessedCount": dist["notYetAssessed"],
                    "misconceptionClusterCount": len(dash["misconceptionClusters"]),
                    "activeInterventionCount": sum(
                        1 for iv in dash["interventions"] if iv["status"] in {"suggested", "acknowledged"}
                    ),
                    "privacySuppressed": dash["privacy"]["privacySuppressed"],
                }
            )

        return {
            "institutions": managed_insts,
            "activeInstitution": active,
            "programmes": [{"id": p["id"], "code": p["code"], "title": p["title"]} for p in programmes],
            "period": period,
            "courses": courses_out,
        }
