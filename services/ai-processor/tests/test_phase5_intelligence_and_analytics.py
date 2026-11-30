import json
from pathlib import Path
from typing import Any

import jwt
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.services.learner_intelligence import (
    compute_honest_progress_metrics,
    evaluate_mastery_policy,
)

TEST_JWT_SECRET = "phase5-test-jwt-secret-key-at-least-32-bytes"


def _make_app_and_settings(tmp_path: Path, **overrides: Any):
    kwargs: dict[str, Any] = {
        "supabase_jwt_secret": TEST_JWT_SECRET,
        "supabase_url": "",
        "supabase_anon_key": "",
        "supabase_service_role_key": "",
        "dev_local_fallback": True,
        "dev_local_data_dir": str(tmp_path),
        "sarvam_api_key": "",
        "llm_provider": "dev_fallback",
        "llm_api_key": "",
        "analytics_min_cohort_size": 5,
    }
    kwargs.update(overrides)
    settings = Settings(**kwargs)
    return create_app(settings), settings


def _hdr(sub: str, email: str) -> dict[str, str]:
    tok = jwt.encode({"sub": sub, "email": email}, TEST_JWT_SECRET, algorithm="HS256")
    return {"Authorization": f"Bearer {tok}"}


def _seed_multi_student_course(client: TestClient) -> dict[str, Any]:
    fac_a_hdr = _hdr("fac-a", "fac.a@arete.edu")
    fac_b_hdr = _hdr("fac-b", "fac.b@arete.edu")
    stu_headers = [
        _hdr("stu-1", "s1@arete.edu"),
        _hdr("stu-2", "s2@arete.edu"),
        _hdr("stu-3", "s3@arete.edu"),
        _hdr("stu-4", "s4@arete.edu"),
        _hdr("stu-5", "s5@arete.edu"),
    ]
    outsider_stu_hdr = _hdr("stu-outsider", "outsider@arete.edu")

    # Institution A + Programme + Published Course
    inst_a = client.post(
        "/api/v1/institutions",
        headers=fac_a_hdr,
        json={"name": "Tech University A", "slug": "tech-a", "code": "TECHA"},
    ).json()["data"]
    prog_a = client.post(
        "/api/v1/programmes",
        headers=fac_a_hdr,
        json={"institutionId": inst_a["id"], "code": "CSBS", "title": "B.Tech CS"},
    ).json()["data"]
    course_a = client.post(
        "/api/v1/courses",
        headers=fac_a_hdr,
        json={
            "institutionId": inst_a["id"],
            "programmeId": prog_a["id"],
            "code": "CS201",
            "title": "Recursion & Algorithms",
            "academicTerm": "Fall 2026",
        },
    ).json()["data"]

    # Institution B (isolated tenant)
    inst_b = client.post(
        "/api/v1/institutions",
        headers=fac_b_hdr,
        json={"name": "Medical College B", "slug": "med-b", "code": "MEDB"},
    ).json()["data"]
    assert inst_b["id"] != inst_a["id"]

    content = (
        b"Chapter 1 Call Stack\n\n"
        b"Topic: Function Call Stack & Memory Frames\n"
        b"Every function call pushes parameters and return addresses onto the call stack.\n\n"
        b"Topic: Recursive Functions & Base Cases\n"
        b"A recursive algorithm relies on a clear base case for termination, tracks nested function calls on the stack, "
        b"and unwinds return values carefully."
    )

    up = client.post(
        "/api/v1/documents/upload",
        headers=fac_a_hdr,
        data={"course_id": course_a["id"], "scope": "institutional", "title": "Recursion Pack"},
        files={"file": ("recursion.txt", content, "text/plain")},
    ).json()["data"]
    doc_id = up["document"]["id"]
    draft = client.get(f"/api/v1/courses/{course_a['id']}/curriculum", headers=fac_a_hdr).json()["data"]["drafts"][0]

    # Publish structured curriculum with prerequisite dependency (Call Stack -> Recursion)
    edited_payload = {
        "subjects": [
            {
                "tempId": "subj-1",
                "title": "Programming Foundations",
                "description": "Execution models and recursion.",
                "sourcePages": [1],
                "chapters": [
                    {
                        "tempId": "chap-1",
                        "title": "Chapter 1: Stack & Recursion",
                        "description": None,
                        "sourcePages": [1],
                        "topics": [
                            {
                                "tempId": "top-prereq",
                                "title": "Function Call Stack & Frames",
                                "summary": "Stack frames store parameters and return addresses.",
                                "estimatedMinutes": 15,
                                "sourcePages": [1],
                                "learningObjectives": [
                                    {
                                        "tempId": "lo-prereq",
                                        "code": "LO-STACK",
                                        "statement": "Explain how nested calls push and pop stack frames.",
                                        "bloomLevel": "Understand",
                                        "keyConcepts": ["Call stack", "Stack frame", "Return address"],
                                        "commonMisconceptions": ["Variables are shared globally across frames"],
                                        "sourcePages": [1],
                                    }
                                ],
                            },
                            {
                                "tempId": "top-rec",
                                "title": "Recursive Execution & Termination",
                                "summary": "Design base cases, trace nested calls, and track return unwinding.",
                                "estimatedMinutes": 25,
                                "sourcePages": [1],
                                "learningObjectives": [
                                    {
                                        "tempId": "lo-rec-1",
                                        "code": "LO-REC-1",
                                        "statement": "Design a terminating base case and trace nested recursive calls.",
                                        "bloomLevel": "Analyze",
                                        "keyConcepts": ["Base case", "Termination", "Nested call stack", "Return unwind"],
                                        "commonMisconceptions": [
                                            "Recursion stops automatically without a base case",
                                            "Nested calls overwrite earlier parameters",
                                        ],
                                        "sourcePages": [1],
                                    },
                                    {
                                        "tempId": "lo-rec-unassessed",
                                        "code": "LO-REC-2",
                                        "statement": "Analyze tail recursion space complexity.",
                                        "bloomLevel": "Evaluate",
                                        "keyConcepts": ["Tail recursion", "Stack frame reuse"],
                                        "commonMisconceptions": [],
                                        "sourcePages": [1],
                                    },
                                ],
                            },
                        ],
                    }
                ],
            }
        ],
        "prerequisites": [
            {
                "topicTitle": "Recursive Execution & Termination",
                "prerequisiteTopicTitle": "Function Call Stack & Frames",
                "rationale": "Tracing recursive return order requires knowing stack frames.",
            }
        ],
    }

    assert client.put(
        f"/api/v1/curriculum/drafts/{draft['id']}",
        headers=fac_a_hdr,
        json={"editedPayload": edited_payload},
    ).status_code == 200
    assert client.post(
        f"/api/v1/curriculum/drafts/{draft['id']}/approve", headers=fac_a_hdr, json={"notes": "Approved"}
    ).status_code == 200
    assert client.post(
        f"/api/v1/curriculum/drafts/{draft['id']}/publish", headers=fac_a_hdr, json={"notes": "Published"}
    ).status_code == 200

    snap = client.get(f"/api/v1/courses/{course_a['id']}/curriculum", headers=fac_a_hdr).json()["data"]
    code_row = client.post(
        f"/api/v1/courses/{course_a['id']}/enrollment-codes",
        headers=fac_a_hdr,
        json={"courseId": course_a["id"], "code": "CS201-COHORT"},
    ).json()["data"]

    return {
        "inst_a": inst_a,
        "inst_b": inst_b,
        "course_a": course_a,
        "doc_id": doc_id,
        "fac_a_hdr": fac_a_hdr,
        "fac_b_hdr": fac_b_hdr,
        "stu_headers": stu_headers,
        "outsider_stu_hdr": outsider_stu_hdr,
        "enroll_code": code_row["code"],
        "topics": snap["topics"],
        "objectives": snap["learningObjectives"],
    }


def test_evidence_policy_longitudinal_stability_and_honest_metrics() -> None:
    # 1. Zero evidence -> honest metrics omit mastery percentage cleanly
    zero_metrics = compute_honest_progress_metrics([], {"o1", "o2", "o3"})
    assert zero_metrics["assessedObjectives"] == 0
    assert zero_metrics["unassessedObjectives"] == 3
    assert zero_metrics["demonstratedAmongAssessedPercentage"] is None

    # 2. One single correct answer does NOT establish demonstrated mastery
    ev1 = evaluate_mastery_policy(
        None,
        [{"sessionId": "s1", "classification": "demonstrated", "confidenceScore": 0.92, "createdAt": "2026-01-01T00:00:00Z"}],
    )
    assert ev1.state == "emerging"
    assert ev1.attempt_count == 1

    # 3. Single minor partial slip does NOT wipe out already demonstrated mastery
    ev_preserved = evaluate_mastery_policy(
        "demonstrated",
        [
            {"sessionId": "s1", "classification": "demonstrated", "confidenceScore": 0.9, "createdAt": "2026-01-01T00:00:00Z"},
            {"sessionId": "s2", "classification": "demonstrated", "confidenceScore": 0.91, "createdAt": "2026-01-02T00:00:00Z"},
            {"sessionId": "s3", "classification": "incomplete_reasoning", "confidenceScore": 0.55, "createdAt": "2026-01-03T00:00:00Z"},
        ],
    )
    assert ev_preserved.state == "demonstrated"
    assert ev_preserved.reassessment_count == 2

    # 4. Contradictory misconception preserves conflict explicitly rather than silently overwriting
    ev_conflict = evaluate_mastery_policy(
        "demonstrated",
        [
            {"sessionId": "s1", "classification": "demonstrated", "confidenceScore": 0.88, "createdAt": "2026-01-01T00:00:00Z"},
            {"sessionId": "s1", "classification": "demonstrated", "confidenceScore": 0.89, "createdAt": "2026-01-01T00:02:00Z"},
            {"sessionId": "s2", "classification": "possible_misconception", "confidenceScore": 0.78, "createdAt": "2026-01-05T00:00:00Z"},
        ],
    )
    assert ev_conflict.has_conflicting_evidence is True
    assert ev_conflict.conflicting_signal is True
    assert ev_conflict.state == "emerging"


def test_end_to_end_learner_intelligence_clustering_privacy_and_isolation(tmp_path: Path) -> None:
    app, _settings = _make_app_and_settings(tmp_path, analytics_min_cohort_size=5)

    with TestClient(app) as client:
        ctx = _seed_multi_student_course(client)
        course_id = ctx["course_a"]["id"]
        rec_topic = next(t for t in ctx["topics"] if "Recursive" in t["title"])
        lo_rec = next(o for o in ctx["objectives"] if o["code"] == "LO-REC-1")
        lo_unassessed = next(o for o in ctx["objectives"] if o["code"] == "LO-REC-2")

        # Enrol Student 1 only first -> cohort size = 1 (< min_cohort_size 5) => privacy suppressed!
        assert client.post(
            "/api/v1/student/enrollments/redeem",
            headers=ctx["stu_headers"][0],
            json={"code": ctx["enroll_code"]},
        ).status_code == 200

        suppressed_res = client.get(
            f"/api/v1/analytics/courses/{course_id}", headers=ctx["fac_a_hdr"]
        )
        assert suppressed_res.status_code == 200
        sup_data = suppressed_res.json()["data"]
        assert sup_data["privacy"]["privacySuppressed"] is True
        assert sup_data["privacy"]["minCohortSize"] == 5
        assert sup_data["privacy"]["enrolledStudentCount"] == 1
        assert sup_data["objectiveBreakdowns"][0]["privacySuppressed"] is True

        # Enrol Students 2..5 -> cohort reaches 5 (>= min_cohort_size 5)
        for sh in ctx["stu_headers"][1:]:
            assert client.post(
                "/api/v1/student/enrollments/redeem",
                headers=sh,
                json={"code": ctx["enroll_code"]},
            ).status_code == 200

        # Student 1 runs TWO diagnostic sessions showing initial difficulty, reassessment, and state transitions
        s1_a = client.post(
            "/api/v1/voice/sessions",
            headers=ctx["stu_headers"][0],
            json={
                "courseId": course_id,
                "topicId": rec_topic["id"],
                "languageMode": "en",
                "learningMode": "diagnostic",
                "modality": "text_fallback",
                "selectedObjectiveIds": [lo_rec["id"]],
            },
        ).json()["data"]["session"]

        secret_phrase = "CONFIDENTIAL_STUDENT_TRANSCRIPT_MARKER_XYZ"
        assert client.post(
            "/api/v1/voice/turns",
            headers=ctx["stu_headers"][0],
            json={
                "sessionId": s1_a["id"],
                "modality": "text",
                "transcriptText": f"{secret_phrase} Maybe recursion stops automatically without a base case?",
                "generateSpeech": False,
            },
        ).status_code == 200

        assert client.post(
            f"/api/v1/voice/sessions/{s1_a['id']}/complete",
            headers=ctx["stu_headers"][0],
            json={"reason": "student_completed"},
        ).status_code == 200

        # Reassessment session 2 for Student 1 demonstrating stronger mastery
        s1_b = client.post(
            "/api/v1/voice/sessions",
            headers=ctx["stu_headers"][0],
            json={
                "courseId": course_id,
                "topicId": rec_topic["id"],
                "languageMode": "en",
                "learningMode": "diagnostic",
                "modality": "text_fallback",
                "selectedObjectiveIds": [lo_rec["id"]],
            },
        ).json()["data"]["session"]
        assert client.post(
            "/api/v1/voice/turns",
            headers=ctx["stu_headers"][0],
            json={
                "sessionId": s1_b["id"],
                "modality": "text",
                "transcriptText": "A clear base case handles termination, while nested calls push frames onto the call stack before return unwinds.",
                "generateSpeech": False,
            },
        ).status_code == 200

        # Check Student 1 longitudinal intelligence progress + objective insight + prerequisite rec
        prog_res = client.get("/api/v1/student/progress", headers=ctx["stu_headers"][0])
        assert prog_res.status_code == 200
        prog = prog_res.json()["data"]
        assert prog["honestMetrics"]["totalPublishedObjectives"] == 3
        assert prog["honestMetrics"]["assessedObjectives"] == 1
        assert prog["honestMetrics"]["unassessedObjectives"] == 2
        assert len(prog["hierarchy"]) == 1
        assert len(prog["stateHistory"]) >= 2
        assert any(r["recommendationType"] == "prerequisite_review" for r in prog["recommendations"])

        insight_res = client.get(
            f"/api/v1/student/objectives/{lo_rec['id']}/history",
            headers=ctx["stu_headers"][0],
        )
        assert insight_res.status_code == 200
        ins = insight_res.json()["data"]
        assert len(ins["stateHistory"]) >= 2
        assert len(ins["evidence"]) >= 2
        assert len(ins["prerequisites"]) == 1
        assert ins["prerequisites"][0]["topicTitle"] == "Function Call Stack & Frames"

        unassessed_ins = client.get(
            f"/api/v1/student/objectives/{lo_unassessed['id']}/history",
            headers=ctx["stu_headers"][0],
        ).json()["data"]
        assert unassessed_ins["effectiveState"] == "not_yet_assessed"

        # Students 2..5 struggle with TWO distinct patterns (termination vs nested stack trace)
        for sh, answer in [
            (ctx["stu_headers"][1], "Maybe recursion stops automatically without a base case or stopping condition?"),
            (ctx["stu_headers"][2], "I think nested calls share stack variables and call stack frames overwrite each other."),
            (ctx["stu_headers"][2], "Nested calls overwrite earlier parameters on the call stack frames."),
            (ctx["stu_headers"][3], "A clear base case terminates recursion cleanly and frames unwind in order."),
            (ctx["stu_headers"][4], "Recursion runs forever without a base case termination check."),
        ]:
            sess = client.post(
                "/api/v1/voice/sessions",
                headers=sh,
                json={
                    "courseId": course_id,
                    "topicId": rec_topic["id"],
                    "languageMode": "en",
                    "learningMode": "diagnostic",
                    "modality": "text_fallback",
                    "selectedObjectiveIds": [lo_rec["id"]],
                },
            ).json()["data"]["session"]
            assert client.post(
                "/api/v1/voice/turns",
                headers=sh,
                json={"sessionId": sess["id"], "modality": "text", "transcriptText": answer, "generateSpeech": False},
            ).status_code == 200

        # Recompute clusters & interventions as authorized Faculty A
        rec_res = client.post(
            f"/api/v1/analytics/courses/{course_id}/recompute", headers=ctx["fac_a_hdr"]
        )
        assert rec_res.status_code == 200
        assert rec_res.json()["data"]["clustersCount"] >= 2

        dash_res = client.get(
            f"/api/v1/analytics/courses/{course_id}?period=30d", headers=ctx["fac_a_hdr"]
        )
        assert dash_res.status_code == 200
        dash = dash_res.json()["data"]
        assert dash["privacy"]["privacySuppressed"] is False
        assert dash["privacy"]["enrolledStudentCount"] == 5
        assert dash["summary"]["cohortDistribution"]["assessedStudents"] == 5
        assert dash["summary"]["totalReassessments"] >= 1
        assert len(dash["periodSeries"]) >= 1

        # Narrow topic filter where < 5 students assessed must stay suppressed!
        stack_topic = next(t for t in ctx["topics"] if "Stack" in t["title"])
        narrow_sess = client.post(
            "/api/v1/voice/sessions",
            headers=ctx["stu_headers"][0],
            json={
                "courseId": course_id,
                "topicId": stack_topic["id"],
                "languageMode": "en",
                "learningMode": "diagnostic",
                "modality": "text_fallback",
            },
        ).json()["data"]["session"]
        client.post(
            "/api/v1/voice/turns",
            headers=ctx["stu_headers"][0],
            json={"sessionId": narrow_sess["id"], "modality": "text", "transcriptText": "Stack pushes frames.", "generateSpeech": False},
        )
        filtered_sup = client.get(
            f"/api/v1/analytics/courses/{course_id}?topic_id={stack_topic['id']}",
            headers=ctx["fac_a_hdr"],
        )
        assert filtered_sup.status_code == 200
        assert filtered_sup.json()["data"]["privacy"]["privacySuppressed"] is True

        # Lowering below floor (<5) or calling as ordinary faculty is rejected server-side
        assert client.patch(
            f"/api/v1/analytics/institutions/{ctx['inst_a']['id']}/settings",
            headers=ctx["fac_a_hdr"],
            json={"analyticsMinCohortSize": 3},
        ).status_code == 422

        # Add an ordinary faculty member (not institution_admin) and ensure they cannot mutate privacy settings
        ord_hdr = _hdr("ord-fac-1", "ord.fac@arete.edu")
        with app.state.repo._lock:
            app.state.repo._conn.execute(
                "INSERT INTO profiles (id, email, created_at) VALUES (?, ?, '2026-01-01T00:00:00Z')",
                ("ord-fac-1", "ord.fac@arete.edu"),
            )
            app.state.repo._conn.execute(
                "INSERT INTO institution_memberships (id, institution_id, user_id, role, status, created_at) VALUES (?, ?, ?, 'faculty', 'active', '2026-01-01T00:00:00Z')",
                ("mem-ord-fac", ctx["inst_a"]["id"], "ord-fac-1"),
            )
            app.state.repo._conn.commit()
        assert client.patch(
            f"/api/v1/analytics/institutions/{ctx['inst_a']['id']}/settings",
            headers=ord_hdr,
            json={"analyticsMinCohortSize": 8},
        ).status_code == 403
        # Granular misconception separation: termination/base-case AND nested call stack kept distinct
        clusters = dash["misconceptionClusters"]
        assert len(clusters) >= 2
        assert all(cl["observationCount"] >= 2 for cl in clusters)

        # Interventions reference real objectives & support status workflow
        interventions = dash["interventions"]
        assert len(interventions) >= 1
        assert interventions[0]["objectiveId"] == lo_rec["id"]
        iv_upd = client.patch(
            f"/api/v1/analytics/interventions/{interventions[0]['id']}",
            headers=ctx["fac_a_hdr"],
            json={"status": "acknowledged"},
        )
        assert iv_upd.status_code == 200
        assert iv_upd.json()["data"]["status"] == "acknowledged"

        # Institution analytics overview works for Faculty A
        ov = client.get("/api/v1/analytics/overview", headers=ctx["fac_a_hdr"])
        assert ov.status_code == 200
        assert len(ov.json()["data"]["courses"]) == 1

        # Strict privacy: raw student transcript marker and student emails never leak into faculty analytics
        serialized_dash = json.dumps(dash)
        assert secret_phrase not in serialized_dash
        assert "s1@arete.edu" not in serialized_dash
        assert "s2@arete.edu" not in serialized_dash

        # Permissions & cross-tenant / cross-student isolation
        # Student cannot view Faculty analytics or another student's objective history
        assert client.get(f"/api/v1/analytics/courses/{course_id}", headers=ctx["stu_headers"][0]).status_code == 403
        assert client.get("/api/v1/analytics/overview", headers=ctx["stu_headers"][0]).status_code == 403
        assert client.get(
            f"/api/v1/student/objectives/{lo_rec['id']}/history",
            headers=ctx["outsider_stu_hdr"],
        ).status_code == 403

        # Faculty B (Institution B) cannot view, recompute, or mutate Institution A analytics/interventions
        assert client.get(f"/api/v1/analytics/courses/{course_id}", headers=ctx["fac_b_hdr"]).status_code == 403
        assert client.post(f"/api/v1/analytics/courses/{course_id}/recompute", headers=ctx["fac_b_hdr"]).status_code == 403
        assert client.patch(
            f"/api/v1/analytics/interventions/{interventions[0]['id']}",
            headers=ctx["fac_b_hdr"],
            json={"status": "dismissed"},
        ).status_code == 403
        assert client.patch(
            f"/api/v1/analytics/institutions/{ctx['inst_a']['id']}/settings",
            headers=ctx["fac_b_hdr"],
            json={"analyticsMinCohortSize": 6},
        ).status_code == 403
