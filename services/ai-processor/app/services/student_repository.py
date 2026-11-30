import secrets
from datetime import UTC, datetime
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

ALLOWED_LANGUAGES = {"en", "hi", "hi-en"}


def _generate_enrollment_code(course_code: str) -> str:
    prefix = "".join(c for c in course_code.upper() if c.isalnum())[:4] or "ARET"
    suffix = secrets.token_hex(3).upper()
    return f"{prefix}-{suffix}"


def _parse_iso_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    normalized = value.replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(normalized)
        return dt if dt.tzinfo else dt.replace(tzinfo=UTC)
    except ValueError:
        return None


def _compute_mastery_counts(
    mastery_rows: list[dict[str, Any]],
    total_published_objectives: int,
) -> dict[str, int]:
    counts = {
        "demonstrated": 0,
        "emerging": 0,
        "uncertain": 0,
        "notYetAssessed": 0,
    }
    tracked_explicit_not_yet = 0
    for row in mastery_rows:
        state = row.get("state")
        if state == "demonstrated":
            counts["demonstrated"] += 1
        elif state == "emerging":
            counts["emerging"] += 1
        elif state == "uncertain":
            counts["uncertain"] += 1
        else:
            tracked_explicit_not_yet += 1

    assessed_known = counts["demonstrated"] + counts["emerging"] + counts["uncertain"]
    counts["notYetAssessed"] = max(tracked_explicit_not_yet, max(0, total_published_objectives - assessed_known))
    return counts


class StudentDataService:
    """Cohesive data-access service for institution enrolment & Phase 3 student learning workflows."""

    def __init__(self, repo: AreteRepository) -> None:
        self.repo = repo

    @property
    def _is_local(self) -> bool:
        return isinstance(self.repo, LocalDevRepository)

    @property
    def _local(self) -> LocalDevRepository:
        assert isinstance(self.repo, LocalDevRepository)
        return self.repo

    @property
    def _sb(self) -> SupabaseRepository:
        assert isinstance(self.repo, SupabaseRepository)
        return self.repo

    # ------------------------------------------------------------------
    # Faculty Enrollment & Code Management
    # ------------------------------------------------------------------
    async def list_course_roster(self, course_id: str) -> dict[str, Any]:
        if self._is_local:
            with self._local._lock:
                codes = self._local._conn.execute(
                    "SELECT * FROM course_enrollment_codes WHERE course_id = ? ORDER BY created_at DESC",
                    (course_id,),
                ).fetchall()
                enrolls = self._local._conn.execute(
                    """
                    SELECT e.*, p.email AS student_email, p.full_name AS student_full_name
                    FROM course_enrollments e
                    LEFT JOIN profiles p ON p.id = e.student_id
                    WHERE e.course_id = ?
                    ORDER BY e.enrolled_at DESC
                    """,
                    (course_id,),
                ).fetchall()
            roster = []
            for row in enrolls:
                d = self._local._row_to_dict(row) or {}
                student = (
                    {
                        "id": d["studentId"],
                        "email": d.pop("studentEmail", None) or "",
                        "fullName": d.pop("studentFullName", None),
                    }
                    if d.get("studentId")
                    else None
                )
                roster.append({"enrollment": d, "student": student})
            return {
                "codes": [self._local._row_to_dict(c, bool_fields={"is_active"}) for c in codes],
                "enrollments": roster,
            }

        codes = await self._sb._rest(
            "GET",
            "course_enrollment_codes",
            params={"course_id": f"eq.{course_id}", "order": "created_at.desc"},
        )
        enrolls = await self._sb._rest(
            "GET",
            "course_enrollments",
            params={"course_id": f"eq.{course_id}", "order": "enrolled_at.desc"},
        )
        student_ids = [e["student_id"] for e in (enrolls or [])]
        profiles_by_id: dict[str, dict[str, Any]] = {}
        if student_ids:
            prows = await self._sb._rest(
                "GET",
                "profiles",
                params={"id": f"in.({','.join(student_ids)})", "select": "id,email,full_name"},
            )
            for p in prows or []:
                profiles_by_id[p["id"]] = _camel_keys(p) or {}

        roster = [
            {
                "enrollment": _camel_keys(e),
                "student": profiles_by_id.get(e["student_id"]),
            }
            for e in (enrolls or [])
        ]
        return {
            "codes": [_camel_keys(c) for c in (codes or [])],
            "enrollments": roster,
        }

    async def create_course_enrollment_code(
        self,
        course_id: str,
        actor_id: str,
        custom_code: str | None = None,
        max_uses: int | None = None,
        expires_at: str | None = None,
    ) -> dict[str, Any]:
        course = await self.repo.get_course(course_id)
        if not course:
            raise RepositoryError("Course not found", 404, "NOT_FOUND")
        code_value = (
            "".join(c for c in custom_code.strip().upper() if c.isalnum() or c == "-")
            if custom_code
            else _generate_enrollment_code(course["code"])
        )
        if len(code_value) < 4:
            raise RepositoryError("Enrolment code must be at least 4 characters.", 422, "VALIDATION_ERROR")

        now = _now_iso()
        if self._is_local:
            cid = str(uuid4())
            with self._local._lock:
                try:
                    self._local._conn.execute(
                        """
                        INSERT INTO course_enrollment_codes (
                          id, institution_id, course_id, code, created_by, max_uses, use_count, expires_at, is_active, created_at, updated_at
                        )
                        VALUES (?, ?, ?, ?, ?, ?, 0, ?, 1, ?, ?)
                        """,
                        (cid, course["institutionId"], course_id, code_value, actor_id, max_uses, expires_at, now, now),
                    )
                    self._local._conn.commit()
                except Exception as exc:
                    raise RepositoryError(f"Enrolment code already exists: {exc}", 409, "CONFLICT") from exc
                row = self._local._conn.execute(
                    "SELECT * FROM course_enrollment_codes WHERE id = ?", (cid,)
                ).fetchone()
            return self._local._row_to_dict(row, bool_fields={"is_active"}) or {}

        rows = await self._sb._rest(
            "POST",
            "course_enrollment_codes",
            json_body={
                "institution_id": course["institutionId"],
                "course_id": course_id,
                "code": code_value,
                "created_by": actor_id,
                "max_uses": max_uses,
                "expires_at": expires_at,
                "is_active": True,
            },
            prefer="return=representation",
        )
        return _camel_keys(rows[0]) or {}

    async def revoke_course_enrollment_code(self, course_id: str, code_id: str) -> dict[str, Any]:
        if self._is_local:
            now = _now_iso()
            with self._local._lock:
                cur = self._local._conn.execute(
                    "UPDATE course_enrollment_codes SET is_active = 0, updated_at = ? WHERE id = ? AND course_id = ?",
                    (now, code_id, course_id),
                )
                if cur.rowcount == 0:
                    raise RepositoryError("Enrolment code not found", 404, "NOT_FOUND")
                self._local._conn.commit()
                row = self._local._conn.execute(
                    "SELECT * FROM course_enrollment_codes WHERE id = ?", (code_id,)
                ).fetchone()
            return self._local._row_to_dict(row, bool_fields={"is_active"}) or {}

        rows = await self._sb._rest(
            "PATCH",
            "course_enrollment_codes",
            params={"id": f"eq.{code_id}", "course_id": f"eq.{course_id}"},
            json_body={"is_active": False},
            prefer="return=representation",
        )
        if not rows:
            raise RepositoryError("Enrolment code not found", 404, "NOT_FOUND")
        return _camel_keys(rows[0]) or {}

    async def enroll_student_by_email(self, course_id: str, email: str) -> dict[str, Any]:
        course = await self.repo.get_course(course_id)
        if not course:
            raise RepositoryError("Course not found", 404, "NOT_FOUND")
        normalized_email = email.strip().lower()

        if self._is_local:
            now = _now_iso()
            with self._local._lock:
                profile = self._local._conn.execute(
                    "SELECT * FROM profiles WHERE lower(email) = ?", (normalized_email,)
                ).fetchone()
                if not profile:
                    raise RepositoryError(
                        f"No registered user found for '{normalized_email}'. Ask the student to create an account or use an enrolment code.",
                        404,
                        "STUDENT_NOT_FOUND",
                    )
                student_id = profile["id"]
                self._local._conn.execute(
                    """
                    INSERT OR IGNORE INTO institution_memberships (id, institution_id, user_id, role, status, created_at)
                    VALUES (?, ?, ?, 'student', 'active', ?)
                    """,
                    (str(uuid4()), course["institutionId"], student_id, now),
                )
                eid = str(uuid4())
                self._local._conn.execute(
                    """
                    INSERT INTO course_enrollments (id, course_id, student_id, status, enrolled_at, updated_at)
                    VALUES (?, ?, ?, 'active', ?, ?)
                    ON CONFLICT(course_id, student_id) DO UPDATE SET status = 'active', updated_at = excluded.updated_at
                    """,
                    (eid, course_id, student_id, now, now),
                )
                self._local._conn.commit()
                row = self._local._conn.execute(
                    "SELECT * FROM course_enrollments WHERE course_id = ? AND student_id = ?",
                    (course_id, student_id),
                ).fetchone()
            return self._local._row_to_dict(row) or {}

        prows = await self._sb._rest(
            "GET",
            "profiles",
            params={"email": f"ilike.{normalized_email}", "limit": "1"},
        )
        if not prows:
            raise RepositoryError(
                f"No registered user found for '{normalized_email}'. Ask the student to create an account or use an enrolment code.",
                404,
                "STUDENT_NOT_FOUND",
            )
        student_id = prows[0]["id"]
        await self._sb._rest(
            "POST",
            "institution_memberships",
            params={"on_conflict": "institution_id,user_id"},
            json_body={
                "institution_id": course["institutionId"],
                "user_id": student_id,
                "role": "student",
                "status": "active",
            },
            prefer="resolution=ignore-duplicates",
        )
        rows = await self._sb._rest(
            "POST",
            "course_enrollments",
            params={"on_conflict": "course_id,student_id"},
            json_body={
                "course_id": course_id,
                "student_id": student_id,
                "status": "active",
            },
            prefer="resolution=merge-duplicates,return=representation",
        )
        return _camel_keys(rows[0]) or {}

    # ------------------------------------------------------------------
    # Student Institution Join & Verification
    # ------------------------------------------------------------------
    async def join_institution_by_code(
        self, user_id: str, email: str, full_name: str | None, code: str
    ) -> dict[str, Any]:
        normalized_code = code.strip().upper()
        if len(normalized_code) < 2:
            raise RepositoryError(
                "Enter a valid institution code (at least 2 characters).",
                422,
                "INVALID_INSTITUTION_CODE",
            )

        await self.repo.ensure_profile(user_id, email, full_name)
        now = _now_iso()

        if self._is_local:
            with self._local._lock:
                inst = self._local._conn.execute(
                    "SELECT * FROM institutions WHERE upper(code) = ?",
                    (normalized_code,),
                ).fetchone()
                if not inst:
                    raise RepositoryError(
                        f"No institution found for code '{normalized_code}'. Check your institution code.",
                        404,
                        "INSTITUTION_NOT_FOUND",
                    )
                inst_d = self._local._row_to_dict(inst) or {}
                mem = self._local._conn.execute(
                    "SELECT * FROM institution_memberships WHERE institution_id = ? AND user_id = ?",
                    (inst_d["id"], user_id),
                ).fetchone()
                if mem and mem["status"] == "suspended":
                    raise RepositoryError("Institutional membership is suspended.", 403, "MEMBERSHIP_SUSPENDED")
                already = bool(mem)
                role = mem["role"] if mem else "student"
                if not mem:
                    self._local._conn.execute(
                        """
                        INSERT OR IGNORE INTO institution_memberships (id, institution_id, user_id, role, status, created_at)
                        VALUES (?, ?, ?, 'student', 'active', ?)
                        """,
                        (str(uuid4()), inst_d["id"], user_id, now),
                    )
                    self._local._conn.commit()
            return {
                "institutionId": inst_d["id"],
                "institutionCode": inst_d["code"],
                "institutionName": inst_d["name"],
                "role": role,
                "alreadyMember": already,
            }

        inst_rows = await self._sb._rest(
            "GET",
            "institutions",
            params={"code": f"ilike.{normalized_code}", "limit": "1"},
        )
        if not inst_rows:
            raise RepositoryError(
                f"No institution found for code '{normalized_code}'. Check your institution code.",
                404,
                "INSTITUTION_NOT_FOUND",
            )
        inst_row = inst_rows[0]
        mem_rows = await self._sb._rest(
            "GET",
            "institution_memberships",
            params={
                "institution_id": f"eq.{inst_row['id']}",
                "user_id": f"eq.{user_id}",
                "limit": "1",
            },
        )
        existing = mem_rows[0] if mem_rows else None
        if existing and existing.get("status") == "suspended":
            raise RepositoryError("Institutional membership is suspended.", 403, "MEMBERSHIP_SUSPENDED")
        already = bool(existing)
        role = existing["role"] if existing else "student"
        if not existing:
            await self._sb._rest(
                "POST",
                "institution_memberships",
                params={"on_conflict": "institution_id,user_id"},
                json_body={
                    "institution_id": inst_row["id"],
                    "user_id": user_id,
                    "role": "student",
                    "status": "active",
                },
                prefer="resolution=ignore-duplicates",
            )
        return {
            "institutionId": inst_row["id"],
            "institutionCode": inst_row["code"],
            "institutionName": inst_row["name"],
            "role": role,
            "alreadyMember": already,
        }

    # ------------------------------------------------------------------
    # Student Enrolment Code Redemption
    # ------------------------------------------------------------------
    async def redeem_enrollment_code(
        self, user_id: str, email: str, full_name: str | None, code: str
    ) -> dict[str, Any]:
        normalized_code = code.strip().upper()
        if len(normalized_code) < 4:
            raise RepositoryError("Enrolment code must be at least 4 characters.", 422, "INVALID_CODE")

        await self.repo.ensure_profile(user_id, email, full_name)
        now_dt = datetime.now(UTC)

        if self._is_local:
            now = now_dt.isoformat()
            with self._local._lock:
                c_row = self._local._conn.execute(
                    "SELECT * FROM course_enrollment_codes WHERE upper(code) = ?",
                    (normalized_code,),
                ).fetchone()
                if not c_row or not bool(c_row["is_active"]):
                    raise RepositoryError("Enrolment code is invalid or inactive.", 404, "INVALID_CODE")
                exp_dt = _parse_iso_dt(c_row["expires_at"])
                if exp_dt and exp_dt < now_dt:
                    raise RepositoryError("Enrolment code has expired.", 422, "CODE_EXPIRED")

                course = self._local._conn.execute(
                    "SELECT * FROM courses WHERE id = ?", (c_row["course_id"],)
                ).fetchone()
                if not course or course["status"] != "published":
                    raise RepositoryError(
                        "This course is not currently published for student enrolment.",
                        403,
                        "COURSE_NOT_PUBLISHED",
                    )

                mem = self._local._conn.execute(
                    "SELECT * FROM institution_memberships WHERE institution_id = ? AND user_id = ?",
                    (course["institution_id"], user_id),
                ).fetchone()
                if mem and mem["status"] == "suspended":
                    raise RepositoryError("Institutional membership is suspended.", 403, "MEMBERSHIP_SUSPENDED")

                existing = self._local._conn.execute(
                    "SELECT * FROM course_enrollments WHERE course_id = ? AND student_id = ?",
                    (course["id"], user_id),
                ).fetchone()
                if not existing or existing["status"] != "active":
                    if c_row["max_uses"] is not None and c_row["use_count"] >= c_row["max_uses"]:
                        raise RepositoryError(
                            "This enrolment code has reached its maximum usage limit.",
                            422,
                            "CODE_LIMIT_REACHED",
                        )
                    self._local._conn.execute(
                        "UPDATE course_enrollment_codes SET use_count = use_count + 1, updated_at = ? WHERE id = ?",
                        (now, c_row["id"]),
                    )

                self._local._conn.execute(
                    """
                    INSERT OR IGNORE INTO institution_memberships (id, institution_id, user_id, role, status, created_at)
                    VALUES (?, ?, ?, 'student', 'active', ?)
                    """,
                    (str(uuid4()), course["institution_id"], user_id, now),
                )
                eid = str(uuid4())
                self._local._conn.execute(
                    """
                    INSERT INTO course_enrollments (id, course_id, student_id, status, enrolled_at, updated_at)
                    VALUES (?, ?, ?, 'active', ?, ?)
                    ON CONFLICT(course_id, student_id) DO UPDATE SET status = 'active', updated_at = excluded.updated_at
                    """,
                    (eid, course["id"], user_id, now, now),
                )
                self._local._conn.execute(
                    "UPDATE profiles SET onboarding_completed = 1, updated_at = ? WHERE id = ?",
                    (now, user_id),
                )
                self._local._conn.commit()
                final_enr = self._local._conn.execute(
                    "SELECT id FROM course_enrollments WHERE course_id = ? AND student_id = ?",
                    (course["id"], user_id),
                ).fetchone()
            return {
                "enrollmentId": final_enr["id"] if final_enr else eid,
                "institutionId": course["institution_id"],
                "courseId": course["id"],
                "courseCode": course["code"],
                "courseTitle": course["title"],
            }

        code_rows = await self._sb._rest(
            "GET",
            "course_enrollment_codes",
            params={"code": f"eq.{normalized_code}", "limit": "1"},
        )
        if not code_rows or not code_rows[0].get("is_active"):
            raise RepositoryError("Enrolment code is invalid or inactive.", 404, "INVALID_CODE")
        code_row = code_rows[0]
        exp_dt = _parse_iso_dt(code_row.get("expires_at"))
        if exp_dt and exp_dt < now_dt:
            raise RepositoryError("Enrolment code has expired.", 422, "CODE_EXPIRED")

        course_rows = await self._sb._rest(
            "GET",
            "courses",
            params={"id": f"eq.{code_row['course_id']}", "limit": "1"},
        )
        if not course_rows or course_rows[0]["status"] != "published":
            raise RepositoryError(
                "This course is not currently published for student enrolment.",
                403,
                "COURSE_NOT_PUBLISHED",
            )
        course = course_rows[0]

        mem_rows = await self._sb._rest(
            "GET",
            "institution_memberships",
            params={"institution_id": f"eq.{course['institution_id']}", "user_id": f"eq.{user_id}"},
        )
        if mem_rows and mem_rows[0]["status"] == "suspended":
            raise RepositoryError("Institutional membership is suspended.", 403, "MEMBERSHIP_SUSPENDED")

        existing_rows = await self._sb._rest(
            "GET",
            "course_enrollments",
            params={"course_id": f"eq.{course['id']}", "student_id": f"eq.{user_id}"},
        )
        if not existing_rows or existing_rows[0]["status"] != "active":
            max_uses = code_row.get("max_uses")
            use_count = code_row.get("use_count", 0)
            if max_uses is not None and use_count >= max_uses:
                raise RepositoryError(
                    "This enrolment code has reached its maximum usage limit.",
                    422,
                    "CODE_LIMIT_REACHED",
                )
            await self._sb._rest(
                "PATCH",
                "course_enrollment_codes",
                params={"id": f"eq.{code_row['id']}"},
                json_body={"use_count": use_count + 1},
            )

        if not mem_rows:
            await self._sb._rest(
                "POST",
                "institution_memberships",
                params={"on_conflict": "institution_id,user_id"},
                json_body={
                    "institution_id": course["institution_id"],
                    "user_id": user_id,
                    "role": "student",
                    "status": "active",
                },
                prefer="resolution=ignore-duplicates",
            )
        enr_rows = await self._sb._rest(
            "POST",
            "course_enrollments",
            params={"on_conflict": "course_id,student_id"},
            json_body={
                "course_id": course["id"],
                "student_id": user_id,
                "status": "active",
            },
            prefer="resolution=merge-duplicates,return=representation",
        )
        await self._sb._rest(
            "PATCH",
            "profiles",
            params={"id": f"eq.{user_id}"},
            json_body={"onboarding_completed": True},
        )
        return {
            "enrollmentId": enr_rows[0]["id"],
            "institutionId": course["institution_id"],
            "courseId": course["id"],
            "courseCode": course["code"],
            "courseTitle": course["title"],
        }

    # ------------------------------------------------------------------
    # Student Profile
    # ------------------------------------------------------------------
    async def get_student_profile(
        self, user_id: str, email: str, full_name: str | None
    ) -> dict[str, Any]:
        await self.repo.ensure_profile(user_id, email, full_name)
        dash = await self.get_student_dashboard(user_id, email=email, full_name=full_name)
        return {
            "profile": dash["profile"],
            "memberships": dash["memberships"],
            "enrolledCourses": dash["enrolledCourses"],
        }

    async def update_student_profile(
        self,
        user_id: str,
        email: str,
        *,
        full_name: str | None = None,
        preferred_language: str | None = None,
        onboarding_completed: bool | None = None,
    ) -> dict[str, Any]:
        await self.repo.ensure_profile(user_id, email, full_name)
        if preferred_language is not None and preferred_language not in ALLOWED_LANGUAGES:
            raise RepositoryError("Unsupported language preference.", 422, "VALIDATION_ERROR")

        if self._is_local:
            now = _now_iso()
            with self._local._lock:
                existing = self._local._conn.execute(
                    "SELECT * FROM profiles WHERE id = ?", (user_id,)
                ).fetchone()
                next_name = full_name.strip() if full_name is not None else (existing["full_name"] if existing else None)
                next_lang = (
                    preferred_language
                    if preferred_language is not None
                    else (existing["preferred_language"] if existing else "en")
                )
                next_onboard = (
                    int(onboarding_completed)
                    if onboarding_completed is not None
                    else (existing["onboarding_completed"] if existing else 0)
                )
                self._local._conn.execute(
                    """
                    UPDATE profiles
                    SET full_name = ?, preferred_language = ?, onboarding_completed = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (next_name, next_lang, next_onboard, now, user_id),
                )
                self._local._conn.commit()
                row = self._local._conn.execute("SELECT * FROM profiles WHERE id = ?", (user_id,)).fetchone()
            d = self._local._row_to_dict(row, bool_fields={"onboarding_completed"}) or {}
            d.setdefault("avatarUrl", None)
            return d

        patch: dict[str, Any] = {}
        if full_name is not None:
            patch["full_name"] = full_name.strip() or None
        if preferred_language is not None:
            patch["preferred_language"] = preferred_language
        if onboarding_completed is not None:
            patch["onboarding_completed"] = onboarding_completed

        if patch:
            rows = await self._sb._rest(
                "PATCH",
                "profiles",
                params={"id": f"eq.{user_id}"},
                json_body=patch,
                prefer="return=representation",
            )
            return _camel_keys(rows[0]) or {}
        rows = await self._sb._rest("GET", "profiles", params={"id": f"eq.{user_id}"})
        return _camel_keys(rows[0]) or {}

    # ------------------------------------------------------------------
    # Student Dashboard, Course Navigation & Topic Activity
    # ------------------------------------------------------------------
    async def get_student_dashboard(
        self, user_id: str, *, email: str = "", full_name: str | None = None
    ) -> dict[str, Any]:
        if email:
            await self.repo.ensure_profile(user_id, email, full_name)

        if self._is_local:
            raw = self._fetch_dashboard_raw_local(user_id)
        else:
            raw = await self._fetch_dashboard_raw_supabase(user_id)

        return self._build_dashboard_payload(**raw)

    def _fetch_dashboard_raw_local(self, user_id: str) -> dict[str, Any]:
        with self._local._lock:
            p_row = self._local._conn.execute("SELECT * FROM profiles WHERE id = ?", (user_id,)).fetchone()
            profile = self._local._row_to_dict(p_row, bool_fields={"onboarding_completed"})
            if profile:
                profile.setdefault("avatarUrl", None)

            m_rows = self._local._conn.execute(
                "SELECT * FROM institution_memberships WHERE user_id = ? AND status = 'active'",
                (user_id,),
            ).fetchall()
            memberships = [self._local._row_to_dict(r) or {} for r in m_rows]
            inst_ids = [m["institutionId"] for m in memberships]
            institutions: dict[str, dict[str, Any]] = {}
            if inst_ids:
                placeholders = ",".join("?" for _ in inst_ids)
                i_rows = self._local._conn.execute(
                    f"SELECT id, name, code, slug FROM institutions WHERE id IN ({placeholders})",
                    inst_ids,
                ).fetchall()
                for ir in i_rows:
                    d = self._local._row_to_dict(ir) or {}
                    institutions[d["id"]] = d

            e_rows = self._local._conn.execute(
                """
                SELECT * FROM course_enrollments
                WHERE student_id = ? AND status = 'active'
                ORDER BY enrolled_at DESC
                """,
                (user_id,),
            ).fetchall()
            enrollments = [self._local._row_to_dict(r) or {} for r in e_rows]
            course_ids = [e["courseId"] for e in enrollments]

            courses_by_id: dict[str, dict[str, Any]] = {}
            programmes_by_id: dict[str, dict[str, Any]] = {}
            subjects: list[dict[str, Any]] = []
            topics: list[dict[str, Any]] = []
            objectives: list[dict[str, Any]] = []
            inst_docs: list[dict[str, Any]] = []
            supp_docs: list[dict[str, Any]] = []
            activities: list[dict[str, Any]] = []
            mastery: list[dict[str, Any]] = []
            prereqs: list[dict[str, Any]] = []
            sessions_count = 0

            if course_ids:
                ph = ",".join("?" for _ in course_ids)
                for cr in self._local._conn.execute(
                    f"SELECT * FROM courses WHERE id IN ({ph}) AND status = 'published'", course_ids
                ).fetchall():
                    cd = self._local._row_to_dict(cr) or {}
                    courses_by_id[cd["id"]] = cd
                pub_ids = list(courses_by_id.keys())
                if pub_ids:
                    pph = ",".join("?" for _ in pub_ids)
                    for pr in self._local._conn.execute("SELECT id, code, title FROM programmes").fetchall():
                        pd = self._local._row_to_dict(pr) or {}
                        programmes_by_id[pd["id"]] = pd
                    for ir in self._local._conn.execute("SELECT id, name, code, slug FROM institutions").fetchall():
                        idict = self._local._row_to_dict(ir) or {}
                        institutions[idict["id"]] = idict
                    subjects = [
                        self._local._row_to_dict(r, {"source_pages"}) or {}
                        for r in self._local._conn.execute(
                            f"SELECT * FROM subjects WHERE course_id IN ({pph}) AND review_status = 'published' ORDER BY sort_order ASC",
                            pub_ids,
                        ).fetchall()
                    ]
                    topics = [
                        self._local._row_to_dict(r, {"source_pages"}) or {}
                        for r in self._local._conn.execute(
                            f"SELECT * FROM topics WHERE course_id IN ({pph}) AND review_status = 'published' ORDER BY sort_order ASC",
                            pub_ids,
                        ).fetchall()
                    ]
                    objectives = [
                        self._local._row_to_dict(r, {"key_concepts", "common_misconceptions", "assessment_criteria", "source_pages"}) or {}
                        for r in self._local._conn.execute(
                            f"SELECT * FROM learning_objectives WHERE course_id IN ({pph}) AND review_status = 'published' ORDER BY sort_order ASC",
                            pub_ids,
                        ).fetchall()
                    ]
                    inst_docs = [
                        self._local._row_to_dict(r, {"extraction_metadata"}, {"ocr_used"}) or {}
                        for r in self._local._conn.execute(
                            f"SELECT * FROM documents WHERE course_id IN ({pph}) AND scope = 'institutional' AND status = 'published'",
                            pub_ids,
                        ).fetchall()
                    ]
                    supp_docs = [
                        self._local._row_to_dict(r, {"extraction_metadata"}, {"ocr_used"}) or {}
                        for r in self._local._conn.execute(
                            f"SELECT * FROM documents WHERE course_id IN ({pph}) AND scope = 'student_supplementary' AND uploaded_by = ?",
                            [*pub_ids, user_id],
                        ).fetchall()
                    ]
                    activities = [
                        self._local._row_to_dict(r) or {}
                        for r in self._local._conn.execute(
                            "SELECT * FROM student_topic_activity WHERE student_id = ? ORDER BY last_opened_at DESC LIMIT 10",
                            (user_id,),
                        ).fetchall()
                    ]
                    mastery = [
                        self._local._row_to_dict(r) or {}
                        for r in self._local._conn.execute(
                            f"SELECT * FROM objective_mastery_states WHERE student_id = ? AND course_id IN ({pph})",
                            [user_id, *pub_ids],
                        ).fetchall()
                    ]
                    topic_ids = [t["id"] for t in topics]
                    if topic_ids:
                        tph = ",".join("?" for _ in topic_ids)
                        prereqs = [
                            self._local._row_to_dict(r) or {}
                            for r in self._local._conn.execute(
                                f"SELECT * FROM topic_prerequisites WHERE topic_id IN ({tph})",
                                topic_ids,
                            ).fetchall()
                        ]
            sessions_count = self._local._conn.execute(
                "SELECT COUNT(*) FROM voice_sessions WHERE student_id = ?", (user_id,)
            ).fetchone()[0]

        return {
            "profile": profile,
            "memberships": memberships,
            "institutions": institutions,
            "enrollments": enrollments,
            "courses_by_id": courses_by_id,
            "programmes_by_id": programmes_by_id,
            "subjects": subjects,
            "topics": topics,
            "objectives": objectives,
            "inst_docs": inst_docs,
            "supp_docs": supp_docs,
            "activities": activities,
            "mastery": mastery,
            "prereqs": prereqs,
            "sessions_count": sessions_count,
        }

    async def _fetch_dashboard_raw_supabase(self, user_id: str) -> dict[str, Any]:
        prows = await self._sb._rest("GET", "profiles", params={"id": f"eq.{user_id}"})
        profile = _camel_keys(prows[0]) if prows else None

        mrows = await self._sb._rest(
            "GET",
            "institution_memberships",
            params={"user_id": f"eq.{user_id}", "status": "eq.active"},
        )
        memberships = [_camel_keys(m) or {} for m in (mrows or [])]

        erows = await self._sb._rest(
            "GET",
            "course_enrollments",
            params={"student_id": f"eq.{user_id}", "status": "eq.active", "order": "enrolled_at.desc"},
        )
        enrollments = [_camel_keys(e) or {} for e in (erows or [])]
        course_ids = [e["courseId"] for e in enrollments]

        institutions: dict[str, dict[str, Any]] = {}
        courses_by_id: dict[str, dict[str, Any]] = {}
        programmes_by_id: dict[str, dict[str, Any]] = {}
        subjects: list[dict[str, Any]] = []
        topics: list[dict[str, Any]] = []
        objectives: list[dict[str, Any]] = []
        inst_docs: list[dict[str, Any]] = []
        supp_docs: list[dict[str, Any]] = []
        activities: list[dict[str, Any]] = []
        mastery: list[dict[str, Any]] = []
        prereqs: list[dict[str, Any]] = []

        inst_id_set = {m["institutionId"] for m in memberships}
        if course_ids:
            crows = await self._sb._rest(
                "GET",
                "courses",
                params={"id": f"in.({','.join(course_ids)})", "status": "eq.published"},
            )
            for c in crows or []:
                cd = _camel_keys(c) or {}
                courses_by_id[cd["id"]] = cd
                inst_id_set.add(cd["institutionId"])

        if inst_id_set:
            irows = await self._sb._rest(
                "GET",
                "institutions",
                params={"id": f"in.({','.join(inst_id_set)})", "select": "id,name,code,slug"},
            )
            for ir in irows or []:
                idict = _camel_keys(ir) or {}
                institutions[idict["id"]] = idict

        pub_ids = list(courses_by_id.keys())
        if pub_ids:
            prog_ids = [c["programmeId"] for c in courses_by_id.values() if c.get("programmeId")]
            if prog_ids:
                progs = await self._sb._rest(
                    "GET",
                    "programmes",
                    params={"id": f"in.({','.join(set(prog_ids))})", "select": "id,code,title"},
                )
                for pr in progs or []:
                    pd = _camel_keys(pr) or {}
                    programmes_by_id[pd["id"]] = pd

            in_pub = f"in.({','.join(pub_ids)})"
            subjects = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "subjects", params={"course_id": in_pub, "review_status": "eq.published", "order": "sort_order.asc"}) or [])]
            topics = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "topics", params={"course_id": in_pub, "review_status": "eq.published", "order": "sort_order.asc"}) or [])]
            objectives = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "learning_objectives", params={"course_id": in_pub, "review_status": "eq.published", "order": "sort_order.asc"}) or [])]
            inst_docs = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "documents", params={"course_id": in_pub, "scope": "eq.institutional", "status": "eq.published"}) or [])]
            supp_docs = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "documents", params={"course_id": in_pub, "scope": "eq.student_supplementary", "uploaded_by": f"eq.{user_id}"}) or [])]
            activities = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "student_topic_activity", params={"student_id": f"eq.{user_id}", "order": "last_opened_at.desc", "limit": "10"}) or [])]
            mastery = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "objective_mastery_states", params={"student_id": f"eq.{user_id}", "course_id": in_pub}) or [])]
            topic_ids = [t["id"] for t in topics]
            if topic_ids:
                prereqs = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "topic_prerequisites", params={"topic_id": f"in.({','.join(topic_ids)})"}) or [])]

        srows = await self._sb._rest(
            "GET",
            "voice_sessions",
            params={"student_id": f"eq.{user_id}", "select": "id"},
        )

        return {
            "profile": profile,
            "memberships": memberships,
            "institutions": institutions,
            "enrollments": enrollments,
            "courses_by_id": courses_by_id,
            "programmes_by_id": programmes_by_id,
            "subjects": subjects,
            "topics": topics,
            "objectives": objectives,
            "inst_docs": inst_docs,
            "supp_docs": supp_docs,
            "activities": activities,
            "mastery": mastery,
            "prereqs": prereqs,
            "sessions_count": len(srows or []),
        }

    def _build_dashboard_payload(
        self,
        *,
        profile: dict[str, Any] | None,
        memberships: list[dict[str, Any]],
        institutions: dict[str, dict[str, Any]],
        enrollments: list[dict[str, Any]],
        courses_by_id: dict[str, dict[str, Any]],
        programmes_by_id: dict[str, dict[str, Any]],
        subjects: list[dict[str, Any]],
        topics: list[dict[str, Any]],
        objectives: list[dict[str, Any]],
        inst_docs: list[dict[str, Any]],
        supp_docs: list[dict[str, Any]],
        activities: list[dict[str, Any]],
        mastery: list[dict[str, Any]],
        prereqs: list[dict[str, Any]],
        sessions_count: int,
    ) -> dict[str, Any]:
        subjects_by_id = {s["id"]: s for s in subjects}
        topics_by_id = {t["id"]: t for t in topics}
        docs_by_id = {d["id"]: d for d in [*inst_docs, *supp_docs]}

        enrolled_courses: list[dict[str, Any]] = []
        for enr in enrollments:
            cid = enr["courseId"]
            course = courses_by_id.get(cid)
            if not course:
                continue
            enrolled_courses.append(
                {
                    "enrollment": enr,
                    "course": course,
                    "institution": institutions.get(course["institutionId"]),
                    "programme": programmes_by_id.get(course.get("programmeId") or ""),
                    "publishedSubjectCount": sum(1 for s in subjects if s["courseId"] == cid),
                    "publishedTopicCount": sum(1 for t in topics if t["courseId"] == cid),
                    "publishedObjectiveCount": sum(1 for o in objectives if o["courseId"] == cid),
                    "publishedMaterialCount": sum(1 for d in inst_docs if d["courseId"] == cid),
                    "supplementaryDocumentCount": sum(1 for d in supp_docs if d["courseId"] == cid),
                }
            )

        recent_activity: list[dict[str, Any]] = []
        visited_topic_ids: set[str] = set()
        for act in activities:
            topic = topics_by_id.get(act["topicId"])
            course = courses_by_id.get(act["courseId"])
            if not topic or not course:
                continue
            visited_topic_ids.add(topic["id"])
            subj = subjects_by_id.get(topic["subjectId"])
            last_doc = docs_by_id.get(act.get("lastDocumentId") or "")
            recent_activity.append(
                {
                    "activity": act,
                    "topic": {
                        "id": topic["id"],
                        "title": topic["title"],
                        "summary": topic.get("summary"),
                        "courseId": topic["courseId"],
                        "subjectId": topic["subjectId"],
                        "chapterId": topic.get("chapterId"),
                        "estimatedMinutes": topic.get("estimatedMinutes"),
                    },
                    "course": {"id": course["id"], "code": course["code"], "title": course["title"]},
                    "subject": {"id": subj["id"], "title": subj["title"]} if subj else None,
                    "lastDocument": (
                        {
                            "id": last_doc["id"],
                            "title": last_doc["title"],
                            "originalFilename": last_doc["originalFilename"],
                            "scope": last_doc["scope"],
                        }
                        if last_doc
                        else None
                    ),
                }
            )

        prereqs_by_topic: dict[str, list[str]] = {}
        for p in prereqs:
            prereqs_by_topic.setdefault(p["topicId"], []).append(p["prerequisiteTopicId"])

        obj_count_by_topic: dict[str, int] = {}
        for obj in objectives:
            obj_count_by_topic[obj["topicId"]] = obj_count_by_topic.get(obj["topicId"], 0) + 1

        recommendations: list[dict[str, Any]] = []
        seen_rec_topics: set[str] = set()
        for ms in mastery:
            if ms.get("state") in {"uncertain", "emerging"} and ms.get("topicId") in topics_by_id:
                tid = ms["topicId"]
                if tid in seen_rec_topics:
                    continue
                t = topics_by_id[tid]
                c = courses_by_id.get(t["courseId"])
                if not c:
                    continue
                seen_rec_topics.add(tid)
                recommendations.append(
                    {
                        "topic": {"id": t["id"], "title": t["title"], "summary": t.get("summary"), "courseId": t["courseId"]},
                        "course": {"id": c["id"], "code": c["code"], "title": c["title"]},
                        "reason": f"Recommended review ({ms['state']} mastery recorded).",
                        "objectiveCount": obj_count_by_topic.get(tid, 0),
                        "prerequisiteTitle": None,
                    }
                )

        if len(recommendations) < 3:
            for t in topics:
                tid = t["id"]
                if tid in seen_rec_topics:
                    continue
                c = courses_by_id.get(t["courseId"])
                if not c:
                    continue
                prereq_ids = prereqs_by_topic.get(tid, [])
                prereq_title = topics_by_id[prereq_ids[0]]["title"] if prereq_ids and prereq_ids[0] in topics_by_id else None
                reason = (
                    "Next topic not yet opened in course syllabus."
                    if tid not in visited_topic_ids
                    else "Continue exploring published topic."
                )
                seen_rec_topics.add(tid)
                recommendations.append(
                    {
                        "topic": {"id": tid, "title": t["title"], "summary": t.get("summary"), "courseId": t["courseId"]},
                        "course": {"id": c["id"], "code": c["code"], "title": c["title"]},
                        "reason": reason,
                        "objectiveCount": obj_count_by_topic.get(tid, 0),
                        "prerequisiteTitle": prereq_title,
                    }
                )
                if len(recommendations) >= 3:
                    break

        return {
            "profile": profile,
            "memberships": [
                {"membership": m, "institution": institutions.get(m["institutionId"])}
                for m in memberships
            ],
            "enrolledCourses": enrolled_courses,
            "continueLearning": recent_activity[0] if recent_activity else None,
            "recentActivity": recent_activity,
            "recommendations": recommendations,
            "supplementaryDocumentCount": len(supp_docs),
            "sessionCount": sessions_count,
            "masteryCounts": _compute_mastery_counts(mastery, len(objectives)),
        }

    # ------------------------------------------------------------------
    # Student Course, Topic & Progress Detail
    # ------------------------------------------------------------------
    async def get_student_course_detail(self, user_id: str, course_id: str) -> dict[str, Any]:
        if not await self.repo.can_access_course(user_id, course_id):
            raise RepositoryError(
                "You are not enrolled in this course.",
                403,
                "COURSE_ACCESS_DENIED",
            )
        snapshot = await self.repo.get_course_curriculum_snapshot(course_id)
        course = snapshot["course"]
        is_manager = await self.repo.can_manage_course(user_id, course_id)
        if not is_manager and course["status"] != "published":
            raise RepositoryError("Course content is not published yet.", 403, "COURSE_NOT_PUBLISHED")

        subjects = [s for s in snapshot["subjects"] if s["reviewStatus"] == "published"]
        chapters = [c for c in snapshot["chapters"] if c["reviewStatus"] == "published"]
        topics = [t for t in snapshot["topics"] if t["reviewStatus"] == "published"]
        published_topic_ids = {t["id"] for t in topics}
        objectives = [
            o
            for o in snapshot["learningObjectives"]
            if o["reviewStatus"] == "published" and o["topicId"] in published_topic_ids
        ]
        prereqs = [
            p
            for p in snapshot["prerequisites"]
            if p["topicId"] in published_topic_ids and p["prerequisiteTopicId"] in published_topic_ids
        ]
        inst_docs = [
            d
            for d in snapshot["documents"]
            if d["scope"] == "institutional" and d["status"] == "published"
        ]

        supp_docs = await self.list_student_supplementary_documents(user_id, course_id=course_id)

        if self._is_local:
            with self._local._lock:
                irow = self._local._conn.execute(
                    "SELECT id, name, code, slug FROM institutions WHERE id = ?",
                    (course["institutionId"],),
                ).fetchone()
                mrows = self._local._conn.execute(
                    "SELECT * FROM objective_mastery_states WHERE student_id = ? AND course_id = ?",
                    (user_id, course_id),
                ).fetchall()
            institution = self._local._row_to_dict(irow)
            mastery_states = [self._local._row_to_dict(m) or {} for m in mrows]
        else:
            irows = await self._sb._rest(
                "GET",
                "institutions",
                params={"id": f"eq.{course['institutionId']}", "select": "id,name,code,slug"},
            )
            institution = _camel_keys(irows[0]) if irows else None
            mrows = await self._sb._rest(
                "GET",
                "objective_mastery_states",
                params={"student_id": f"eq.{user_id}", "course_id": f"eq.{course_id}"},
            )
            mastery_states = [_camel_keys(m) or {} for m in (mrows or [])]

        programme = next(
            (
                {"id": p["id"], "code": p["code"], "title": p["title"]}
                for p in snapshot["programmes"]
                if p["id"] == course.get("programmeId")
            ),
            None,
        )

        return {
            "course": course,
            "institution": institution,
            "programme": programme,
            "subjects": subjects,
            "chapters": chapters,
            "topics": topics,
            "learningObjectives": objectives,
            "prerequisites": prereqs,
            "institutionalDocuments": inst_docs,
            "supplementaryDocuments": supp_docs,
            "masteryStates": mastery_states,
        }

    async def get_student_topic_detail(self, user_id: str, topic_id: str) -> dict[str, Any]:
        if self._is_local:
            with self._local._lock:
                trow = self._local._conn.execute("SELECT * FROM topics WHERE id = ?", (topic_id,)).fetchone()
            topic = self._local._row_to_dict(trow, {"source_pages"}) if trow else None
        else:
            trows = await self._sb._rest("GET", "topics", params={"id": f"eq.{topic_id}", "limit": "1"})
            topic = _camel_keys(trows[0]) if trows else None

        if not topic:
            raise RepositoryError("Topic not found", 404, "NOT_FOUND")
        if topic["reviewStatus"] != "published":
            raise RepositoryError("Topic is not published yet.", 403, "TOPIC_NOT_PUBLISHED")

        course_detail = await self.get_student_course_detail(user_id, topic["courseId"])
        subject = next((s for s in course_detail["subjects"] if s["id"] == topic["subjectId"]), None)
        chapter = next((c for c in course_detail["chapters"] if c["id"] == topic.get("chapterId")), None)
        topics_by_id = {t["id"]: t for t in course_detail["topics"]}

        topic_prereqs = []
        for p in course_detail["prerequisites"]:
            if p["topicId"] == topic_id:
                pt = topics_by_id.get(p["prerequisiteTopicId"])
                topic_prereqs.append(
                    {
                        "prerequisite": p,
                        "topic": (
                            {"id": pt["id"], "title": pt["title"], "summary": pt.get("summary")}
                            if pt
                            else None
                        ),
                    }
                )

        objectives = [o for o in course_detail["learningObjectives"] if o["topicId"] == topic_id]
        source_doc_id = topic.get("sourceDocumentId")
        source_doc = next(
            (d for d in course_detail["institutionalDocuments"] if d["id"] == source_doc_id),
            None,
        )

        source_pages: list[dict[str, Any]] = []
        if source_doc_id and source_doc:
            detail = await self.repo.get_document_detail(source_doc_id)
            all_pages = (detail or {}).get("pages") or []
            cited = set(topic.get("sourcePages") or [])
            source_pages = [p for p in all_pages if not cited or p["pageNumber"] in cited]

        mastery_states = [m for m in course_detail["masteryStates"] if m["topicId"] == topic_id]

        if self._is_local:
            with self._local._lock:
                srows = self._local._conn.execute(
                    "SELECT * FROM voice_sessions WHERE student_id = ? AND topic_id = ? ORDER BY started_at DESC",
                    (user_id, topic_id),
                ).fetchall()
                rrows = self._local._conn.execute(
                    "SELECT * FROM diagnostic_reports WHERE student_id = ? AND topic_id = ? ORDER BY created_at DESC",
                    (user_id, topic_id),
                ).fetchall()
            recent_sessions = [self._local._row_to_dict(r) or {} for r in srows]
            recent_reports = [
                self._local._row_to_dict(
                    r,
                    {"strengths", "gaps", "suspected_misconceptions", "recommended_next_steps", "model_metadata"},
                    {"insufficient_evidence_flag"},
                )
                or {}
                for r in rrows
            ]
        else:
            srows = await self._sb._rest(
                "GET",
                "voice_sessions",
                params={"student_id": f"eq.{user_id}", "topic_id": f"eq.{topic_id}", "order": "started_at.desc"},
            )
            rrows = await self._sb._rest(
                "GET",
                "diagnostic_reports",
                params={"student_id": f"eq.{user_id}", "topic_id": f"eq.{topic_id}", "order": "created_at.desc"},
            )
            recent_sessions = [_camel_keys(r) or {} for r in (srows or [])]
            recent_reports = [_camel_keys(r) or {} for r in (rrows or [])]

        return {
            "course": course_detail["course"],
            "subject": subject,
            "chapter": chapter,
            "topic": topic,
            "prerequisites": topic_prereqs,
            "learningObjectives": objectives,
            "sourceDocument": source_doc,
            "sourcePages": source_pages,
            "institutionalDocuments": course_detail["institutionalDocuments"],
            "supplementaryDocuments": course_detail["supplementaryDocuments"],
            "masteryStates": mastery_states,
            "recentSessions": recent_sessions,
            "recentReports": recent_reports,
        }

    async def record_student_topic_activity(
        self,
        user_id: str,
        course_id: str,
        topic_id: str,
        document_id: str | None = None,
    ) -> dict[str, Any]:
        if not await self.repo.can_access_course(user_id, course_id):
            raise RepositoryError("Not enrolled in this course.", 403, "FORBIDDEN")

        now = _now_iso()
        if self._is_local:
            with self._local._lock:
                existing = self._local._conn.execute(
                    "SELECT id, open_count FROM student_topic_activity WHERE student_id = ? AND topic_id = ?",
                    (user_id, topic_id),
                ).fetchone()
                if existing:
                    self._local._conn.execute(
                        """
                        UPDATE student_topic_activity
                        SET open_count = ?, last_document_id = COALESCE(?, last_document_id), last_opened_at = ?, updated_at = ?
                        WHERE id = ?
                        """,
                        (existing["open_count"] + 1, document_id, now, now, existing["id"]),
                    )
                    aid = existing["id"]
                else:
                    aid = str(uuid4())
                    self._local._conn.execute(
                        """
                        INSERT INTO student_topic_activity (id, student_id, course_id, topic_id, last_document_id, open_count, last_opened_at, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
                        """,
                        (aid, user_id, course_id, topic_id, document_id, now, now, now),
                    )
                self._local._conn.commit()
                row = self._local._conn.execute(
                    "SELECT * FROM student_topic_activity WHERE id = ?", (aid,)
                ).fetchone()
            return self._local._row_to_dict(row) or {}

        existing = await self._sb._rest(
            "GET",
            "student_topic_activity",
            params={"student_id": f"eq.{user_id}", "topic_id": f"eq.{topic_id}", "limit": "1"},
        )
        if existing:
            cur = existing[0]
            rows = await self._sb._rest(
                "PATCH",
                "student_topic_activity",
                params={"id": f"eq.{cur['id']}"},
                json_body={
                    "open_count": cur["open_count"] + 1,
                    "last_document_id": document_id or cur.get("last_document_id"),
                    "last_opened_at": now,
                },
                prefer="return=representation",
            )
            return _camel_keys(rows[0]) or {}

        rows = await self._sb._rest(
            "POST",
            "student_topic_activity",
            json_body={
                "student_id": user_id,
                "course_id": course_id,
                "topic_id": topic_id,
                "last_document_id": document_id,
                "open_count": 1,
                "last_opened_at": now,
            },
            prefer="return=representation",
        )
        return _camel_keys(rows[0]) or {}

    async def list_student_supplementary_documents(
        self, user_id: str, course_id: str | None = None
    ) -> list[dict[str, Any]]:
        if course_id and not await self.repo.can_access_course(user_id, course_id):
            raise RepositoryError("Caller does not have access to this course.", 403, "FORBIDDEN")

        if self._is_local:
            with self._local._lock:
                if course_id:
                    rows = self._local._conn.execute(
                        """
                        SELECT * FROM documents
                        WHERE uploaded_by = ? AND scope = 'student_supplementary' AND course_id = ?
                        ORDER BY created_at DESC
                        """,
                        (user_id, course_id),
                    ).fetchall()
                else:
                    rows = self._local._conn.execute(
                        """
                        SELECT * FROM documents
                        WHERE uploaded_by = ? AND scope = 'student_supplementary'
                        ORDER BY created_at DESC
                        """,
                        (user_id,),
                    ).fetchall()
            return [self._local._row_to_dict(r, {"extraction_metadata"}, {"ocr_used"}) or {} for r in rows]

        params: dict[str, str] = {
            "uploaded_by": f"eq.{user_id}",
            "scope": "eq.student_supplementary",
            "order": "created_at.desc",
        }
        if course_id:
            params["course_id"] = f"eq.{course_id}"
        rows = await self._sb._rest("GET", "documents", params=params)
        return [_camel_keys(r) or {} for r in (rows or [])]

    async def get_student_progress(self, user_id: str) -> dict[str, Any]:
        dash = await self.get_student_dashboard(user_id)
        enrolled_course_ids = [ec["course"]["id"] for ec in dash["enrolledCourses"]]
        courses_by_id = {ec["course"]["id"]: ec["course"] for ec in dash["enrolledCourses"]}

        if not enrolled_course_ids:
            return {
                "masteryCounts": {"demonstrated": 0, "emerging": 0, "uncertain": 0, "notYetAssessed": 0},
                "honestMetrics": {
                    "totalPublishedObjectives": 0,
                    "assessedObjectives": 0,
                    "unassessedObjectives": 0,
                    "coveragePercentage": 0.0,
                    "demonstratedAmongAssessedPercentage": None,
                    "explanation": "Enrol in a published course to track objective-level progress.",
                },
                "hierarchy": [],
                "stateHistory": [],
                "recommendations": [],
                "objectiveStates": [],
                "sessions": [],
                "reports": [],
                "revisionSuggestions": [],
            }

        institutions_by_id = {
            ec["institution"]["id"]: ec["institution"]
            for ec in dash["enrolledCourses"]
            if ec.get("institution")
        }

        if self._is_local:
            ph = ",".join("?" for _ in enrolled_course_ids)
            with self._local._lock:
                subjects = [
                    self._local._row_to_dict(r) or {}
                    for r in self._local._conn.execute(
                        f"SELECT * FROM subjects WHERE course_id IN ({ph}) AND review_status = 'published'",
                        enrolled_course_ids,
                    ).fetchall()
                ]
                chapters = [
                    self._local._row_to_dict(r) or {}
                    for r in self._local._conn.execute(
                        f"SELECT * FROM chapters WHERE course_id IN ({ph}) AND review_status = 'published'",
                        enrolled_course_ids,
                    ).fetchall()
                ]
                topics = [
                    self._local._row_to_dict(r, {"source_pages"}) or {}
                    for r in self._local._conn.execute(
                        f"SELECT * FROM topics WHERE course_id IN ({ph}) AND review_status = 'published'",
                        enrolled_course_ids,
                    ).fetchall()
                ]
                objs = [
                    self._local._row_to_dict(r, {"key_concepts", "common_misconceptions", "assessment_criteria", "source_pages"}) or {}
                    for r in self._local._conn.execute(
                        f"SELECT * FROM learning_objectives WHERE course_id IN ({ph}) AND review_status = 'published'",
                        enrolled_course_ids,
                    ).fetchall()
                ]
                mstates = [
                    self._local._row_to_dict(r, bool_fields={"has_conflicting_evidence"}) or {}
                    for r in self._local._conn.execute(
                        "SELECT * FROM objective_mastery_states WHERE student_id = ?",
                        (user_id,),
                    ).fetchall()
                ]
                sessions = [
                    self._local._row_to_dict(r) or {}
                    for r in self._local._conn.execute(
                        "SELECT * FROM voice_sessions WHERE student_id = ? ORDER BY started_at DESC",
                        (user_id,),
                    ).fetchall()
                ]
                reports = [
                    self._local._row_to_dict(
                        r,
                        {"strengths", "gaps", "suspected_misconceptions", "recommended_next_steps", "model_metadata"},
                        {"insufficient_evidence_flag"},
                    )
                    or {}
                    for r in self._local._conn.execute(
                        "SELECT * FROM diagnostic_reports WHERE student_id = ? ORDER BY created_at DESC",
                        (user_id,),
                    ).fetchall()
                ]
        else:
            in_courses = f"in.({','.join(enrolled_course_ids)})"
            subjects = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "subjects", params={"course_id": in_courses, "review_status": "eq.published"}) or [])]
            chapters = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "chapters", params={"course_id": in_courses, "review_status": "eq.published"}) or [])]
            topics = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "topics", params={"course_id": in_courses, "review_status": "eq.published"}) or [])]
            objs = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "learning_objectives", params={"course_id": in_courses, "review_status": "eq.published"}) or [])]
            mstates = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "objective_mastery_states", params={"student_id": f"eq.{user_id}"}) or [])]
            sessions = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "voice_sessions", params={"student_id": f"eq.{user_id}", "order": "started_at.desc"}) or [])]
            reports = [_camel_keys(r) or {} for r in (await self._sb._rest("GET", "diagnostic_reports", params={"student_id": f"eq.{user_id}", "order": "created_at.desc"}) or [])]

        topics_by_id = {t["id"]: t for t in topics}
        state_by_obj = {m["objectiveId"]: m for m in mstates}

        objective_states = []
        revision_suggestions = []
        seen_revision_topics: set[str] = set()
        for obj in objs:
            t = topics_by_id.get(obj["topicId"])
            c = courses_by_id.get(obj["courseId"])
            if not t or not c:
                continue
            ms = state_by_obj.get(obj["id"])
            if ms:
                objective_states.append(
                    {
                        "state": ms,
                        "objective": obj,
                        "topic": {"id": t["id"], "title": t["title"], "courseId": t["courseId"]},
                        "course": {"id": c["id"], "code": c["code"], "title": c["title"]},
                    }
                )
                if ms.get("state") in {"uncertain", "emerging"} and t["id"] not in seen_revision_topics:
                    seen_revision_topics.add(t["id"])
                    revision_suggestions.append(
                        {
                            "topic": {"id": t["id"], "title": t["title"], "summary": t.get("summary"), "courseId": t["courseId"]},
                            "course": {"id": c["id"], "code": c["code"], "title": c["title"]},
                            "reason": f"Objective flagged '{ms['state']}' during prior assessment.",
                            "objectiveCount": sum(1 for o in objs if o["topicId"] == t["id"]),
                            "prerequisiteTitle": None,
                        }
                    )

        from app.services.learner_intelligence import LearnerIntelligenceService

        intel_ext = await LearnerIntelligenceService(self.repo).build_student_progress_extensions(
            student_id=user_id,
            courses_by_id=courses_by_id,
            institutions_by_id=institutions_by_id,
            subjects=subjects,
            chapters=chapters,
            topics=topics,
            objectives=objs,
            mastery_rows=mstates,
        )

        return {
            "masteryCounts": _compute_mastery_counts(mstates, len(objs)),
            **intel_ext,
            "objectiveStates": objective_states,
            "sessions": [
                {
                    "session": s,
                    "topic": {"id": topics_by_id[s["topicId"]]["id"], "title": topics_by_id[s["topicId"]]["title"]}
                    if s.get("topicId") in topics_by_id
                    else None,
                    "course": {
                        "id": courses_by_id[s["courseId"]]["id"],
                        "code": courses_by_id[s["courseId"]]["code"],
                        "title": courses_by_id[s["courseId"]]["title"],
                    }
                    if s.get("courseId") in courses_by_id
                    else None,
                }
                for s in sessions
            ],
            "reports": [
                {
                    "report": r,
                    "topic": {"id": topics_by_id[r["topicId"]]["id"], "title": topics_by_id[r["topicId"]]["title"]}
                    if r.get("topicId") in topics_by_id
                    else None,
                    "course": {
                        "id": courses_by_id[r["courseId"]]["id"],
                        "code": courses_by_id[r["courseId"]]["code"],
                        "title": courses_by_id[r["courseId"]]["title"],
                    }
                    if r.get("courseId") in courses_by_id
                    else None,
                }
                for r in reports
            ],
            "revisionSuggestions": revision_suggestions,
        }
