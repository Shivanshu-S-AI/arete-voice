import asyncio
import io
import json
import sqlite3
from pathlib import Path

import jwt
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app.core.config import Settings
from app.main import create_app

TEST_JWT_SECRET = "test-super-secret-jwt-key-with-sufficient-length"


def _make_client(tmp_path: Path) -> TestClient:
    settings = Settings(
        supabase_jwt_secret=TEST_JWT_SECRET,
        supabase_url="",
        supabase_anon_key="",
        supabase_service_role_key="",
        dev_local_fallback=True,
        dev_local_data_dir=str(tmp_path),
    )
    return TestClient(create_app(settings))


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


def _sample_png_bytes(label: str) -> bytes:
    img = Image.new("RGB", (600, 160), "white")
    draw = ImageDraw.Draw(img)
    draw.text((24, 56), label, fill="black")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_enrolment_code_student_flow_supplementary_and_isolation(tmp_path: Path) -> None:
    with _make_client(tmp_path) as client:
        fac_hdr = {"Authorization": f"Bearer {_token('fac-1', 'fac@univ.edu', 'faculty', 'Dr. Lin')}"}
        stu_a_hdr = {"Authorization": f"Bearer {_token('stu-a', 'stua@univ.edu', name='Student A')}"}
        stu_b_hdr = {"Authorization": f"Bearer {_token('stu-b', 'stub@univ.edu', name='Student B')}"}

        inst = client.post(
            "/api/v1/institutions",
            headers=fac_hdr,
            json={"name": "Tech Inst", "slug": "tech-inst", "code": "TECH01"},
        ).json()["data"]
        course = client.post(
            "/api/v1/courses",
            headers=fac_hdr,
            json={"institutionId": inst["id"], "code": "PHY201", "title": "Classical Mechanics"},
        ).json()["data"]

        # Issue an enrolment code on draft course -> student cannot redeem before publish
        code_obj = client.post(
            f"/api/v1/courses/{course['id']}/enrollment-codes",
            headers=fac_hdr,
            json={"courseId": course["id"], "code": "MECH2026", "maxUses": 2},
        ).json()["data"]
        assert code_obj["code"] == "MECH2026"

        pre_pub = client.post(
            "/api/v1/student/enrollments/redeem",
            headers=stu_a_hdr,
            json={"code": "MECH2026"},
        )
        assert pre_pub.status_code == 403

        # Upload & publish institutional doc
        up = client.post(
            "/api/v1/documents/upload",
            headers=fac_hdr,
            data={"course_id": course["id"], "scope": "institutional"},
            files={
                "file": (
                    "mechanics.txt",
                    b"# Kinematics\n\nNewton laws govern velocity and acceleration.\n",
                    "text/plain",
                )
            },
        )
        assert up.status_code == 201
        inst_doc_id = up.json()["data"]["document"]["id"]

        draft_id = None
        for _ in range(40):
            detail = client.get(f"/api/v1/documents/{inst_doc_id}", headers=fac_hdr).json()["data"]
            if detail["draft"]:
                draft_id = detail["draft"]["id"]
                break
            asyncio.run(asyncio.sleep(0.05))
        assert draft_id is not None

        pub = client.post(
            f"/api/v1/curriculum/drafts/{draft_id}/publish",
            headers=fac_hdr,
            json={"notes": "Ready for students"},
        )
        assert pub.status_code == 200

        # Student A redeems code after publish
        redeem_ok = client.post(
            "/api/v1/student/enrollments/redeem",
            headers=stu_a_hdr,
            json={"code": "mech2026"},
        )
        assert redeem_ok.status_code == 200
        assert redeem_ok.json()["data"]["courseId"] == course["id"]

        # Dashboard shows enrolled published course and real empty activity initially
        dash_a = client.get("/api/v1/student/dashboard", headers=stu_a_hdr).json()["data"]
        assert len(dash_a["enrolledCourses"]) == 1
        assert dash_a["continueLearning"] is None
        assert dash_a["masteryCounts"]["demonstrated"] == 0
        assert dash_a["masteryCounts"]["notYetAssessed"] >= 1

        # Student B (not enrolled) gets 403 on course & institutional material
        assert client.get(f"/api/v1/student/courses/{course['id']}", headers=stu_b_hdr).status_code == 403
        assert client.get(f"/api/v1/documents/{inst_doc_id}/file", headers=stu_b_hdr).status_code == 403

        # Student A browses published course -> topic -> records activity -> downloads institutional file
        cdetail = client.get(f"/api/v1/student/courses/{course['id']}", headers=stu_a_hdr).json()["data"]
        assert len(cdetail["topics"]) >= 1
        topic_id = cdetail["topics"][0]["id"]

        tdetail = client.get(f"/api/v1/student/topics/{topic_id}", headers=stu_a_hdr).json()["data"]
        assert tdetail["sourceDocument"]["id"] == inst_doc_id
        assert len(tdetail["learningObjectives"]) >= 1

        act = client.post(
            "/api/v1/student/activity",
            headers=stu_a_hdr,
            json={"courseId": course["id"], "topicId": topic_id, "documentId": inst_doc_id},
        )
        assert act.status_code == 200

        dash_a2 = client.get("/api/v1/student/dashboard", headers=stu_a_hdr).json()["data"]
        assert dash_a2["continueLearning"]["topic"]["id"] == topic_id

        doc_file = client.get(f"/api/v1/documents/{inst_doc_id}/file", headers=stu_a_hdr)
        assert doc_file.status_code == 200
        assert b"Newton" in doc_file.content

        # Student A uploads supplementary image note (scoped strictly to student_supplementary)
        supp_up = client.post(
            "/api/v1/documents/upload",
            headers=stu_a_hdr,
            data={"course_id": course["id"], "topic_id": topic_id, "scope": "student_supplementary"},
            files={"file": ("formula-note.png", _sample_png_bytes("F = m a"), "image/png")},
        )
        assert supp_up.status_code == 201
        supp_id = supp_up.json()["data"]["document"]["id"]
        assert supp_up.json()["data"]["document"]["storageBucket"] == "student-documents"

        for _ in range(40):
            sdet = client.get(f"/api/v1/documents/{supp_id}", headers=stu_a_hdr).json()["data"]
            if sdet["document"]["status"] == "ready_for_review":
                break
            asyncio.run(asyncio.sleep(0.05))
        assert sdet["document"]["status"] == "ready_for_review"
        # Supplementary notes must never generate institutional curriculum drafts
        assert sdet["draft"] is None

        # Student B cannot view or delete Student A's supplementary note
        assert client.get(f"/api/v1/documents/{supp_id}", headers=stu_b_hdr).status_code == 403
        assert client.delete(f"/api/v1/documents/{supp_id}", headers=stu_b_hdr).status_code == 403

        # Student profile update & progress with persisted state check
        prof = client.patch(
            "/api/v1/student/profile",
            headers=stu_a_hdr,
            json={"fullName": "Aarav Sharma", "preferredLanguage": "hi-en"},
        )
        assert prof.status_code == 200
        assert prof.json()["data"]["preferredLanguage"] == "hi-en"

        # Verify persisted mastery state renders accurately without fabrication when one exists
        obj_id = tdetail["learningObjectives"][0]["id"]
        with sqlite3.connect(tmp_path / "arete_dev.db") as conn:
            conn.execute(
                """
                INSERT INTO objective_mastery_states (id, student_id, objective_id, course_id, topic_id, state, confidence, evidence_count, updated_at)
                VALUES ('ms-1', 'stu-a', ?, ?, ?, 'emerging', 0.6, 2, '2026-11-30T00:00:00Z')
                """,
                (obj_id, course["id"], topic_id),
            )
            conn.execute(
                """
                INSERT INTO voice_sessions (id, student_id, institution_id, course_id, topic_id, status, modality, language_mode, started_at, last_active_at, turn_count, created_at, updated_at)
                VALUES ('vs-1', 'stu-a', ?, ?, ?, 'completed', 'voice', 'hi-en', '2026-11-30T00:00:00Z', '2026-11-30T00:05:00Z', 4, '2026-11-30T00:00:00Z', '2026-11-30T00:05:00Z')
                """,
                (inst["id"], course["id"], topic_id),
            )
            conn.execute(
                """
                INSERT INTO diagnostic_reports (id, session_id, student_id, course_id, topic_id, overall_summary, strengths, gaps, suspected_misconceptions, recommended_next_steps, confidence_level, insufficient_evidence_flag, model_metadata, created_at)
                VALUES ('dr-1', 'vs-1', 'stu-a', ?, ?, 'Understands F=ma definition but hesitates on inertial frames.', ?, ?, '[]', ?, 0.65, 0, '{}', '2026-11-30T00:05:00Z')
                """,
                (
                    course["id"],
                    topic_id,
                    json.dumps([{"summary": "Recalled Newton second law."}]),
                    json.dumps([{"summary": "Clarify non-inertial frame pseudo-forces."}]),
                    json.dumps(["Revisit Topic 1 derivation notes."]),
                ),
            )
            conn.commit()

        prog = client.get("/api/v1/student/progress", headers=stu_a_hdr).json()["data"]
        assert prog["masteryCounts"]["emerging"] == 1
        assert len(prog["sessions"]) == 1
        assert len(prog["reports"]) == 1
        assert len(prog["revisionSuggestions"]) == 1

        # Faculty can view roster and revoke code
        roster = client.get(f"/api/v1/courses/{course['id']}/enrollments", headers=fac_hdr).json()["data"]
        assert len(roster["enrollments"]) == 1
        assert roster["enrollments"][0]["student"]["email"] == "stua@univ.edu"
        rev = client.delete(
            f"/api/v1/courses/{course['id']}/enrollment-codes/{code_obj['id']}",
            headers=fac_hdr,
        )
        assert rev.status_code == 200
        assert rev.json()["data"]["isActive"] is False

        # Student B cannot use revoked code
        revoked_attempt = client.post(
            "/api/v1/student/enrollments/redeem",
            headers=stu_b_hdr,
            json={"code": "MECH2026"},
        )
        assert revoked_attempt.status_code == 404

        # Student A deletes own supplementary upload cleanly
        del_res = client.delete(f"/api/v1/documents/{supp_id}", headers=stu_a_hdr)
        assert del_res.status_code == 200
