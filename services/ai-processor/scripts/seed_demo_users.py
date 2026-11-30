"""Idempotent local development demo data seeder for live local Supabase.

Creates or reuses local Supabase Auth users:
  - faculty@arete.local  / AreteDemo123!  (faculty on Arete Demo Institute + DEMO101)
  - admin@arete.local    / AreteDemo123!  (institution_admin on Arete Demo Institute)
  - student@arete.local  / AreteDemo123!  (student enrolled in DEMO101 via code DEMO-2026)
  - student2@arete.local / AreteDemo123!  (un-enrolled student for testing code redemption)
"""

import httpx

from app.core.config import get_settings

DEMO_PASSWORD = "AreteDemo123!"
DEMO_USERS = [
    ("faculty@arete.local", "Dr. Asha Verma"),
    ("admin@arete.local", "Dean Meera Iyer"),
    ("student@arete.local", "Aarav Sharma"),
    ("student2@arete.local", "Maya Patel"),
]


def _ensure_auth_user(
    client: httpx.Client,
    base_url: str,
    anon_key: str,
    service_key: str,
    email: str,
    full_name: str,
) -> str:
    admin_hdr = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    resp = client.post(
        f"{base_url}/auth/v1/admin/users",
        headers=admin_hdr,
        json={
            "email": email,
            "password": DEMO_PASSWORD,
            "email_confirm": True,
            "user_metadata": {"full_name": full_name},
        },
    )
    if resp.status_code in (200, 201):
        return resp.json()["id"]

    # Already exists: look up via admin list or sign in
    login = client.post(
        f"{base_url}/auth/v1/token?grant_type=password",
        headers={"apikey": anon_key, "Content-Type": "application/json"},
        json={"email": email, "password": DEMO_PASSWORD},
    )
    if login.status_code == 200:
        return login.json()["user"]["id"]

    users = client.get(f"{base_url}/auth/v1/admin/users", headers=admin_hdr).json().get("users", [])
    for user in users:
        if (user.get("email") or "").lower() == email.lower():
            return user["id"]
    raise RuntimeError(f"Failed creating or fetching auth user {email}: {resp.text}")


def main() -> None:
    settings = get_settings()
    if not settings.supabase_configured:
        raise RuntimeError("Supabase env is not configured in services/ai-processor/.env")

    base = settings.supabase_url.rstrip("/")
    rest_hdr = {
        "apikey": settings.supabase_service_role_key,
        "Authorization": f"Bearer {settings.supabase_service_role_key}",
        "Content-Type": "application/json",
    }

    with httpx.Client(timeout=20.0) as client:
        uids: dict[str, str] = {}
        for email, name in DEMO_USERS:
            uids[email] = _ensure_auth_user(
                client,
                base,
                settings.supabase_anon_key,
                settings.supabase_service_role_key,
                email,
                name,
            )

        # Fetch or ensure Arete Demo Institute
        inst_rows = client.get(
            f"{base}/rest/v1/institutions",
            headers=rest_hdr,
            params={"slug": "eq.arete-demo-institute"},
        ).json()
        if not inst_rows:
            inst_rows = client.post(
                f"{base}/rest/v1/institutions",
                headers={**rest_hdr, "Prefer": "return=representation"},
                json={
                    "name": "Arete Demo Institute",
                    "slug": "arete-demo-institute",
                    "code": "ARETE-DEMO",
                    "domain": "demo.arete.edu",
                    "analytics_min_cohort_size": 5,
                },
            ).json()
        else:
            client.patch(
                f"{base}/rest/v1/institutions",
                headers=rest_hdr,
                params={"id": f"eq.{inst_rows[0]['id']}"},
                json={"analytics_min_cohort_size": 5},
            )
        inst_id = inst_rows[0]["id"]

        # Memberships
        for email, role in [
            ("faculty@arete.local", "faculty"),
            ("admin@arete.local", "institution_admin"),
            ("student@arete.local", "student"),
        ]:
            client.post(
                f"{base}/rest/v1/institution_memberships",
                headers={**rest_hdr, "Prefer": "resolution=ignore-duplicates"},
                json={
                    "institution_id": inst_id,
                    "user_id": uids[email],
                    "role": role,
                    "status": "active",
                },
            )

        # Ensure published demo course PHYS101 (Grade 9 Physics: Force & Motion)
        # Also remove any old seeded DEMO101 so demo student lands straight into Grade 9 Physics
        client.delete(
            f"{base}/rest/v1/courses",
            headers=rest_hdr,
            params={"institution_id": f"eq.{inst_id}", "code": "eq.DEMO101"},
        )
        course_rows = client.get(
            f"{base}/rest/v1/courses",
            headers=rest_hdr,
            params={"institution_id": f"eq.{inst_id}", "code": "eq.PHYS101"},
        ).json()
        if not course_rows:
            course_rows = client.post(
                f"{base}/rest/v1/courses",
                headers={**rest_hdr, "Prefer": "return=representation"},
                json={
                    "institution_id": inst_id,
                    "code": "PHYS101",
                    "title": "Grade 9 Physics: Force & Motion",
                    "description": "Newton's Laws of Motion, inertia, force, acceleration, and action-reaction pairs.",
                    "academic_term": "Fall 2026",
                    "status": "published",
                    "created_by": uids["faculty@arete.local"],
                },
            ).json()
        course_id = course_rows[0]["id"]

        client.post(
            f"{base}/rest/v1/course_instructors",
            headers={**rest_hdr, "Prefer": "resolution=ignore-duplicates"},
            json={
                "course_id": course_id,
                "user_id": uids["faculty@arete.local"],
                "is_primary": True,
            },
        )

        # Seed sample published Subject -> Chapter -> Topic -> Objectives if course has none yet
        subjs = client.get(
            f"{base}/rest/v1/subjects",
            headers=rest_hdr,
            params={"course_id": f"eq.{course_id}"},
        ).json()
        if not subjs:
            s_id = client.post(
                f"{base}/rest/v1/subjects",
                headers={**rest_hdr, "Prefer": "return=representation"},
                json={
                    "course_id": course_id,
                    "title": "Mechanics & Motion",
                    "description": "Forces, inertia, acceleration, and balanced vs unbalanced motion.",
                    "sort_order": 0,
                    "review_status": "published",
                },
            ).json()[0]["id"]
            c_id = client.post(
                f"{base}/rest/v1/chapters",
                headers={**rest_hdr, "Prefer": "return=representation"},
                json={
                    "subject_id": s_id,
                    "course_id": course_id,
                    "title": "Chapter 1: Force and Laws of Motion",
                    "sort_order": 0,
                    "review_status": "published",
                },
            ).json()[0]["id"]
            t1_id = client.post(
                f"{base}/rest/v1/topics",
                headers={**rest_hdr, "Prefer": "return=representation"},
                json={
                    "subject_id": s_id,
                    "chapter_id": c_id,
                    "course_id": course_id,
                    "title": "Newton's Laws of Motion & Inertia",
                    "summary": "Why objects keep moving or stay at rest, F = m * a, and action-reaction pairs.",
                    "sort_order": 0,
                    "estimated_minutes": 15,
                    "review_status": "published",
                },
            ).json()[0]["id"]
            for idx, obj in enumerate(
                [
                    {
                        "code": "LO-1",
                        "statement": "Explain inertia and why passengers lean forward when a moving bus stops suddenly.",
                        "bloom_level": "Understand",
                        "key_concepts": ["Inertia", "Mass", "First Law of Motion", "Rest and motion"],
                        "common_misconceptions": [
                            "Thinking an object needs a constant push to keep moving at steady speed"
                        ],
                    },
                    {
                        "code": "LO-2",
                        "statement": "Compare how mass changes acceleration when the same force pushes light vs heavy objects.",
                        "bloom_level": "Apply",
                        "key_concepts": ["Second Law", "Force = mass * acceleration", "Net force"],
                        "common_misconceptions": [
                            "Confusing mass and weight or assuming heavier objects always accelerate faster"
                        ],
                    },
                    {
                        "code": "LO-3",
                        "statement": "Identify equal and opposite action-reaction force pairs acting on two different bodies.",
                        "bloom_level": "Analyze",
                        "key_concepts": ["Third Law", "Action-reaction pair", "Two different bodies"],
                        "common_misconceptions": [
                            "Thinking action and reaction forces cancel out on the same object"
                        ],
                    },
                ]
            ):
                client.post(
                    f"{base}/rest/v1/learning_objectives",
                    headers=rest_hdr,
                    json={
                        "topic_id": t1_id,
                        "course_id": course_id,
                        "code": obj["code"],
                        "statement": obj["statement"],
                        "bloom_level": obj["bloom_level"],
                        "key_concepts": obj["key_concepts"],
                        "common_misconceptions": obj["common_misconceptions"],
                        "sort_order": idx,
                        "review_status": "published",
                    },
                )

        # Ensure DEMO-2026 enrolment code exists and demo student is enrolled
        client.post(
            f"{base}/rest/v1/course_enrollment_codes",
            headers={**rest_hdr, "Prefer": "resolution=ignore-duplicates"},
            json={
                "institution_id": inst_id,
                "course_id": course_id,
                "code": "DEMO-2026",
                "created_by": uids["faculty@arete.local"],
                "is_active": True,
            },
        )
        client.post(
            f"{base}/rest/v1/course_enrollments",
            headers={**rest_hdr, "Prefer": "resolution=ignore-duplicates"},
            json={
                "course_id": course_id,
                "student_id": uids["student@arete.local"],
                "status": "active",
            },
        )
        client.patch(
            f"{base}/rest/v1/profiles",
            headers=rest_hdr,
            params={"id": f"eq.{uids['student@arete.local']}"},
            json={"onboarding_completed": True},
        )

    print("DEMO_USERS_SEEDED:", list(uids.keys()), "ENROLMENT_CODE: DEMO-2026")


if __name__ == "__main__":
    main()
