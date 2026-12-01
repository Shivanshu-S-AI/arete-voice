from __future__ import annotations

import json
import os
import sqlite3
import threading
from abc import ABC, abstractmethod
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx

from app.core.config import Settings
from app.schemas.contracts import CurriculumDraftPayload
from app.services.chunking import TextChunk
from app.services.extractors import ExtractedPage


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _camel_keys(row: dict[str, Any] | None) -> dict[str, Any] | None:
    if row is None:
        return None
    out: dict[str, Any] = {}
    for k, v in row.items():
        parts = k.split("_")
        camel = parts[0] + "".join(p.capitalize() for p in parts[1:])
        out[camel] = v
    return out


class RepositoryError(Exception):
    def __init__(self, message: str, status_code: int = 400, code: str = "REPOSITORY_ERROR") -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code


class AreteRepository(ABC):
    """Unified persistence and private storage interface (Supabase primary + LocalDev fallback)."""

    @abstractmethod
    async def ensure_profile(self, user_id: str, email: str, full_name: str | None = None) -> None: ...

    async def seed_local_demo_curriculum_if_empty(self) -> None:
        """Optional local SQLite seed hook for zero-config Docker/dev runs."""
        return

    @abstractmethod
    async def list_user_institutions(self, user_id: str) -> list[dict[str, Any]]: ...

    @abstractmethod
    async def create_institution(
        self,
        user_id: str,
        email: str,
        full_name: str | None,
        name: str,
        slug: str,
        code: str,
        domain: str | None,
        role: str = "institution_admin",
    ) -> dict[str, Any]: ...

    @abstractmethod
    async def is_institution_member(
        self, user_id: str, institution_id: str, roles: set[str] | None = None
    ) -> bool: ...

    @abstractmethod
    async def can_manage_course(self, user_id: str, course_id: str) -> bool: ...

    @abstractmethod
    async def can_access_course(self, user_id: str, course_id: str) -> bool: ...

    @abstractmethod
    async def list_programmes(self, institution_id: str) -> list[dict[str, Any]]: ...

    @abstractmethod
    async def create_programme(self, data: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    async def list_courses(self, institution_ids: list[str]) -> list[dict[str, Any]]: ...

    @abstractmethod
    async def get_course(self, course_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    async def create_course(self, data: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    async def create_subject(self, data: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    async def create_chapter(self, data: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    async def create_topic(self, data: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    async def get_course_curriculum_snapshot(self, course_id: str) -> dict[str, Any]: ...

    @abstractmethod
    async def find_duplicate_document(
        self, course_id: str, sha256_hash: str, scope: str, uploaded_by: str | None = None
    ) -> dict[str, Any] | None: ...

    @abstractmethod
    async def create_document_and_job(
        self, doc_data: dict[str, Any], raw_bytes: bytes
    ) -> tuple[dict[str, Any], dict[str, Any]]: ...

    @abstractmethod
    async def get_document_detail(self, document_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    async def download_document_bytes(self, bucket: str, storage_path: str) -> bytes: ...

    @abstractmethod
    async def delete_document(self, document_id: str) -> None: ...

    @abstractmethod
    async def create_signed_storage_url(
        self, bucket: str, storage_path: str, expires_in: int = 120
    ) -> str | None: ...

    @abstractmethod
    async def enqueue_existing_document(
        self, document_id: str, force_ocr: bool = False
    ) -> dict[str, Any]: ...

    @abstractmethod
    async def requeue_interrupted_jobs(self) -> int: ...

    @abstractmethod
    async def claim_next_queued_job(self, worker_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    async def update_document_and_job_status(
        self,
        document_id: str,
        job_id: str,
        status: str,
        *,
        error_message: str | None = None,
        page_count: int | None = None,
        ocr_used: bool | None = None,
        extraction_metadata: dict[str, Any] | None = None,
        finished: bool = False,
    ) -> None: ...

    @abstractmethod
    async def replace_document_pages(
        self, document_id: str, pages: list[ExtractedPage]
    ) -> None: ...

    @abstractmethod
    async def replace_document_chunks(
        self,
        document: dict[str, Any],
        chunks: list[TextChunk],
        embeddings: list[list[float] | None],
    ) -> None: ...

    @abstractmethod
    async def upsert_curriculum_draft(
        self,
        document: dict[str, Any],
        job_id: str,
        ai_provider: str,
        ai_model: str,
        is_fallback: bool,
        payload: CurriculumDraftPayload,
        actor_id: str,
    ) -> dict[str, Any]: ...

    @abstractmethod
    async def get_draft(self, draft_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    async def update_draft_edits(
        self,
        draft_id: str,
        edited_payload: CurriculumDraftPayload,
        review_notes: str | None,
        actor_id: str,
    ) -> dict[str, Any]: ...

    @abstractmethod
    async def set_draft_review_decision(
        self,
        draft_id: str,
        status: str,
        action: str,
        notes: str | None,
        actor_id: str,
    ) -> dict[str, Any]: ...

    @abstractmethod
    async def publish_draft(
        self, draft_id: str, actor_id: str, notes: str | None
    ) -> dict[str, Any]: ...


# ============================================================================
# Local Development Repository (SQLite + Local Private Storage)
# Used ONLY when SUPABASE_URL is unconfigured and DEV_LOCAL_FALLBACK=true
# ============================================================================
class LocalDevRepository(AreteRepository):
    def __init__(self, data_dir: str) -> None:
        self.base_dir = Path(data_dir)
        self.storage_dir = self.base_dir / "storage"
        self.base_dir.mkdir(parents=True, exist_ok=True)
        self.storage_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = self.base_dir / "arete_dev.db"
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(self.db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            cur = self._conn.cursor()
            cur.executescript(
                """
                PRAGMA foreign_keys = ON;
                CREATE TABLE IF NOT EXISTS profiles (
                  id TEXT PRIMARY KEY,
                  full_name TEXT,
                  email TEXT NOT NULL,
                  preferred_language TEXT NOT NULL DEFAULT 'en',
                  onboarding_completed INTEGER NOT NULL DEFAULT 0,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL DEFAULT ''
                );
                CREATE TABLE IF NOT EXISTS institutions (
                  id TEXT PRIMARY KEY,
                  name TEXT NOT NULL,
                  slug TEXT NOT NULL UNIQUE,
                  code TEXT NOT NULL UNIQUE,
                  domain TEXT,
                  settings TEXT NOT NULL DEFAULT '{}',
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS institution_memberships (
                  id TEXT PRIMARY KEY,
                  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
                  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
                  role TEXT NOT NULL,
                  status TEXT NOT NULL DEFAULT 'active',
                  created_at TEXT NOT NULL,
                  UNIQUE(institution_id, user_id)
                );
                CREATE TABLE IF NOT EXISTS programmes (
                  id TEXT PRIMARY KEY,
                  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
                  code TEXT NOT NULL,
                  title TEXT NOT NULL,
                  description TEXT,
                  degree_level TEXT,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL,
                  UNIQUE(institution_id, code)
                );
                CREATE TABLE IF NOT EXISTS courses (
                  id TEXT PRIMARY KEY,
                  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
                  programme_id TEXT REFERENCES programmes(id) ON DELETE SET NULL,
                  code TEXT NOT NULL,
                  title TEXT NOT NULL,
                  description TEXT,
                  academic_term TEXT,
                  status TEXT NOT NULL DEFAULT 'draft',
                  created_by TEXT NOT NULL,
                  published_at TEXT,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS course_instructors (
                  id TEXT PRIMARY KEY,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  user_id TEXT NOT NULL,
                  is_primary INTEGER NOT NULL DEFAULT 1,
                  UNIQUE(course_id, user_id)
                );
                CREATE TABLE IF NOT EXISTS subjects (
                  id TEXT PRIMARY KEY,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  title TEXT NOT NULL,
                  description TEXT,
                  sort_order INTEGER NOT NULL DEFAULT 0,
                  review_status TEXT NOT NULL DEFAULT 'draft',
                  source_document_id TEXT,
                  source_pages TEXT NOT NULL DEFAULT '[]',
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS chapters (
                  id TEXT PRIMARY KEY,
                  subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  title TEXT NOT NULL,
                  description TEXT,
                  sort_order INTEGER NOT NULL DEFAULT 0,
                  review_status TEXT NOT NULL DEFAULT 'draft',
                  source_document_id TEXT,
                  source_pages TEXT NOT NULL DEFAULT '[]',
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS topics (
                  id TEXT PRIMARY KEY,
                  subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
                  chapter_id TEXT REFERENCES chapters(id) ON DELETE SET NULL,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  title TEXT NOT NULL,
                  summary TEXT,
                  sort_order INTEGER NOT NULL DEFAULT 0,
                  estimated_minutes INTEGER,
                  review_status TEXT NOT NULL DEFAULT 'draft',
                  source_document_id TEXT,
                  source_pages TEXT NOT NULL DEFAULT '[]',
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS topic_prerequisites (
                  id TEXT PRIMARY KEY,
                  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
                  prerequisite_topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
                  rationale TEXT,
                  created_at TEXT NOT NULL,
                  UNIQUE(topic_id, prerequisite_topic_id)
                );
                CREATE TABLE IF NOT EXISTS learning_objectives (
                  id TEXT PRIMARY KEY,
                  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  code TEXT,
                  statement TEXT NOT NULL,
                  bloom_level TEXT,
                  key_concepts TEXT NOT NULL DEFAULT '[]',
                  common_misconceptions TEXT NOT NULL DEFAULT '[]',
                  assessment_criteria TEXT NOT NULL DEFAULT '{}',
                  sort_order INTEGER NOT NULL DEFAULT 0,
                  review_status TEXT NOT NULL DEFAULT 'draft',
                  source_document_id TEXT,
                  source_pages TEXT NOT NULL DEFAULT '[]',
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS documents (
                  id TEXT PRIMARY KEY,
                  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  subject_id TEXT,
                  topic_id TEXT,
                  uploaded_by TEXT NOT NULL,
                  scope TEXT NOT NULL DEFAULT 'institutional',
                  title TEXT NOT NULL,
                  original_filename TEXT NOT NULL,
                  mime_type TEXT NOT NULL,
                  file_size_bytes INTEGER NOT NULL,
                  sha256_hash TEXT,
                  storage_bucket TEXT NOT NULL,
                  storage_path TEXT NOT NULL,
                  page_count INTEGER,
                  status TEXT NOT NULL DEFAULT 'uploaded',
                  ocr_used INTEGER NOT NULL DEFAULT 0,
                  extraction_metadata TEXT NOT NULL DEFAULT '{}',
                  error_message TEXT,
                  processed_at TEXT,
                  published_at TEXT,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS document_pages (
                  id TEXT PRIMARY KEY,
                  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                  page_number INTEGER NOT NULL,
                  unit_label TEXT NOT NULL DEFAULT 'Page',
                  heading TEXT,
                  extracted_text TEXT NOT NULL,
                  extraction_method TEXT NOT NULL,
                  ocr_confidence REAL,
                  created_at TEXT NOT NULL,
                  UNIQUE(document_id, page_number)
                );
                CREATE TABLE IF NOT EXISTS document_chunks (
                  id TEXT PRIMARY KEY,
                  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                  institution_id TEXT NOT NULL,
                  course_id TEXT NOT NULL,
                  topic_id TEXT,
                  scope TEXT NOT NULL,
                  owner_user_id TEXT,
                  page_number INTEGER,
                  unit_label TEXT NOT NULL DEFAULT 'Page',
                  chunk_index INTEGER NOT NULL,
                  content TEXT NOT NULL,
                  token_count INTEGER,
                  embedding TEXT,
                  metadata TEXT NOT NULL DEFAULT '{}',
                  created_at TEXT NOT NULL,
                  UNIQUE(document_id, chunk_index)
                );
                CREATE TABLE IF NOT EXISTS ingestion_jobs (
                  id TEXT PRIMARY KEY,
                  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                  batch_id TEXT,
                  status TEXT NOT NULL DEFAULT 'queued',
                  attempt_count INTEGER NOT NULL DEFAULT 0,
                  started_at TEXT,
                  finished_at TEXT,
                  error_detail TEXT,
                  worker_id TEXT,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS curriculum_drafts (
                  id TEXT PRIMARY KEY,
                  institution_id TEXT NOT NULL,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  document_id TEXT NOT NULL UNIQUE REFERENCES documents(id) ON DELETE CASCADE,
                  job_id TEXT REFERENCES ingestion_jobs(id) ON DELETE SET NULL,
                  status TEXT NOT NULL DEFAULT 'needs_review',
                  ai_provider TEXT NOT NULL,
                  ai_model TEXT NOT NULL,
                  is_fallback INTEGER NOT NULL DEFAULT 0,
                  structured_payload TEXT NOT NULL,
                  edited_payload TEXT,
                  review_notes TEXT,
                  reviewed_by TEXT,
                  reviewed_at TEXT,
                  published_at TEXT,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS curriculum_review_events (
                  id TEXT PRIMARY KEY,
                  draft_id TEXT NOT NULL REFERENCES curriculum_drafts(id) ON DELETE CASCADE,
                  course_id TEXT NOT NULL,
                  actor_id TEXT NOT NULL,
                  action TEXT NOT NULL,
                  notes TEXT,
                  snapshot TEXT,
                  created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS course_enrollments (
                  id TEXT PRIMARY KEY,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  student_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
                  status TEXT NOT NULL DEFAULT 'active',
                  enrolled_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL,
                  UNIQUE(course_id, student_id)
                );
                CREATE TABLE IF NOT EXISTS course_enrollment_codes (
                  id TEXT PRIMARY KEY,
                  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  code TEXT NOT NULL UNIQUE,
                  created_by TEXT NOT NULL,
                  max_uses INTEGER,
                  use_count INTEGER NOT NULL DEFAULT 0,
                  expires_at TEXT,
                  is_active INTEGER NOT NULL DEFAULT 1,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS student_topic_activity (
                  id TEXT PRIMARY KEY,
                  student_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
                  last_document_id TEXT,
                  open_count INTEGER NOT NULL DEFAULT 1,
                  last_opened_at TEXT NOT NULL,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL,
                  UNIQUE(student_id, topic_id)
                );
                CREATE TABLE IF NOT EXISTS voice_sessions (
                  id TEXT PRIMARY KEY,
                  student_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
                  institution_id TEXT NOT NULL,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
                  status TEXT NOT NULL DEFAULT 'active',
                  modality TEXT NOT NULL DEFAULT 'voice',
                  language_mode TEXT NOT NULL DEFAULT 'en',
                  learning_mode TEXT NOT NULL DEFAULT 'diagnostic',
                  selected_objective_ids TEXT NOT NULL DEFAULT '[]',
                  max_turns INTEGER NOT NULL DEFAULT 10,
                  stop_reason TEXT,
                  started_at TEXT NOT NULL,
                  ended_at TEXT,
                  last_active_at TEXT NOT NULL,
                  turn_count INTEGER NOT NULL DEFAULT 0,
                  fallback_reason TEXT,
                  context_summary TEXT,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS session_turns (
                  id TEXT PRIMARY KEY,
                  session_id TEXT NOT NULL REFERENCES voice_sessions(id) ON DELETE CASCADE,
                  turn_index INTEGER NOT NULL,
                  speaker TEXT NOT NULL,
                  modality TEXT NOT NULL DEFAULT 'voice',
                  audio_storage_path TEXT,
                  raw_transcript TEXT,
                  edited_transcript TEXT,
                  transcript_confidence REAL,
                  detected_language TEXT,
                  assistant_response_text TEXT,
                  tts_audio_path TEXT,
                  cited_chunk_ids TEXT NOT NULL DEFAULT '[]',
                  cited_pages TEXT NOT NULL DEFAULT '[]',
                  target_objective_id TEXT REFERENCES learning_objectives(id) ON DELETE SET NULL,
                  diagnostic_signal TEXT NOT NULL DEFAULT '{}',
                  latency_ms INTEGER,
                  client_turn_id TEXT,
                  duration_ms INTEGER,
                  learning_mode TEXT,
                  processing_status TEXT NOT NULL DEFAULT 'completed',
                  error_detail TEXT,
                  audio_deleted_at TEXT,
                  created_at TEXT NOT NULL,
                  UNIQUE(session_id, turn_index)
                );
                CREATE UNIQUE INDEX IF NOT EXISTS idx_session_turns_client_idempotent
                  ON session_turns(session_id, client_turn_id)
                  WHERE client_turn_id IS NOT NULL;
                CREATE TABLE IF NOT EXISTS diagnostic_reports (
                  id TEXT PRIMARY KEY,
                  session_id TEXT NOT NULL UNIQUE,
                  student_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
                  course_id TEXT NOT NULL,
                  topic_id TEXT NOT NULL,
                  overall_summary TEXT NOT NULL,
                  strengths TEXT NOT NULL DEFAULT '[]',
                  gaps TEXT NOT NULL DEFAULT '[]',
                  suspected_misconceptions TEXT NOT NULL DEFAULT '[]',
                  recommended_next_steps TEXT NOT NULL DEFAULT '[]',
                  confidence_level REAL NOT NULL DEFAULT 0.0,
                  insufficient_evidence_flag INTEGER NOT NULL DEFAULT 0,
                  model_metadata TEXT NOT NULL DEFAULT '{}',
                  created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS assessment_evidence (
                  id TEXT PRIMARY KEY,
                  report_id TEXT REFERENCES diagnostic_reports(id) ON DELETE CASCADE,
                  session_id TEXT NOT NULL REFERENCES voice_sessions(id) ON DELETE CASCADE,
                  turn_id TEXT REFERENCES session_turns(id) ON DELETE SET NULL,
                  student_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
                  objective_id TEXT NOT NULL REFERENCES learning_objectives(id) ON DELETE CASCADE,
                  classification TEXT NOT NULL,
                  confidence_score REAL NOT NULL DEFAULT 0.0,
                  reasoning_summary TEXT NOT NULL,
                  quote_excerpt TEXT,
                  misconception_label TEXT,
                  assessment_version TEXT NOT NULL DEFAULT 'phase4-v1',
                  created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS objective_mastery_states (
                  id TEXT PRIMARY KEY,
                  student_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
                  objective_id TEXT NOT NULL REFERENCES learning_objectives(id) ON DELETE CASCADE,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
                  state TEXT NOT NULL DEFAULT 'not_yet_assessed',
                  confidence REAL NOT NULL DEFAULT 0.0,
                  evidence_count INTEGER NOT NULL DEFAULT 0,
                  attempt_count INTEGER NOT NULL DEFAULT 0,
                  reassessment_count INTEGER NOT NULL DEFAULT 0,
                  has_conflicting_evidence INTEGER NOT NULL DEFAULT 0,
                  last_state_change_reason TEXT,
                  last_updated_session_id TEXT,
                  last_state_changed_at TEXT,
                  last_assessed_at TEXT,
                  updated_at TEXT NOT NULL,
                  UNIQUE(student_id, objective_id)
                );
                CREATE TABLE IF NOT EXISTS learning_objective_state_history (
                  id TEXT PRIMARY KEY,
                  student_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
                  objective_id TEXT NOT NULL REFERENCES learning_objectives(id) ON DELETE CASCADE,
                  session_id TEXT,
                  turn_id TEXT,
                  evidence_id TEXT,
                  previous_state TEXT NOT NULL DEFAULT 'not_yet_assessed',
                  new_state TEXT NOT NULL,
                  trigger_classification TEXT NOT NULL,
                  confidence_score REAL NOT NULL DEFAULT 0.0,
                  reason TEXT NOT NULL,
                  policy_version TEXT NOT NULL DEFAULT 'phase5-v1',
                  conflicting_signal INTEGER NOT NULL DEFAULT 0,
                  is_reassessment INTEGER NOT NULL DEFAULT 0,
                  created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS learner_recommendations (
                  id TEXT PRIMARY KEY,
                  student_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
                  objective_id TEXT,
                  prerequisite_topic_id TEXT,
                  recommendation_type TEXT NOT NULL,
                  priority TEXT NOT NULL DEFAULT 'medium',
                  title TEXT NOT NULL,
                  rationale TEXT NOT NULL,
                  source_document_id TEXT,
                  source_pages TEXT NOT NULL DEFAULT '[]',
                  status TEXT NOT NULL DEFAULT 'active',
                  evidence_snapshot TEXT NOT NULL DEFAULT '{}',
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS misconception_clusters (
                  id TEXT PRIMARY KEY,
                  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
                  objective_id TEXT NOT NULL REFERENCES learning_objectives(id) ON DELETE CASCADE,
                  cluster_key TEXT NOT NULL,
                  canonical_label TEXT NOT NULL,
                  category TEXT NOT NULL DEFAULT 'conceptual_gap',
                  evidence_summary TEXT NOT NULL,
                  observation_count INTEGER NOT NULL DEFAULT 0,
                  affected_student_count INTEGER NOT NULL DEFAULT 0,
                  sample_quotes TEXT NOT NULL DEFAULT '[]',
                  latest_observed_at TEXT,
                  ai_assisted INTEGER NOT NULL DEFAULT 0,
                  model_metadata TEXT NOT NULL DEFAULT '{}',
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL,
                  UNIQUE(course_id, objective_id, cluster_key)
                );
                CREATE TABLE IF NOT EXISTS faculty_intervention_recommendations (
                  id TEXT PRIMARY KEY,
                  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
                  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
                  objective_id TEXT,
                  cluster_id TEXT,
                  intervention_type TEXT NOT NULL,
                  title TEXT NOT NULL,
                  rationale TEXT NOT NULL,
                  supporting_metrics TEXT NOT NULL DEFAULT '{}',
                  ai_assisted INTEGER NOT NULL DEFAULT 0,
                  status TEXT NOT NULL DEFAULT 'suggested',
                  updated_by TEXT,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );
                """
            )
            for col_sql in (
                "ALTER TABLE profiles ADD COLUMN preferred_language TEXT NOT NULL DEFAULT 'en'",
                "ALTER TABLE profiles ADD COLUMN onboarding_completed INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE profiles ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''",
                "ALTER TABLE voice_sessions ADD COLUMN learning_mode TEXT NOT NULL DEFAULT 'diagnostic'",
                "ALTER TABLE voice_sessions ADD COLUMN selected_objective_ids TEXT NOT NULL DEFAULT '[]'",
                "ALTER TABLE voice_sessions ADD COLUMN max_turns INTEGER NOT NULL DEFAULT 10",
                "ALTER TABLE voice_sessions ADD COLUMN stop_reason TEXT",
                "ALTER TABLE institutions ADD COLUMN analytics_min_cohort_size INTEGER NOT NULL DEFAULT 5",
                "ALTER TABLE objective_mastery_states ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE objective_mastery_states ADD COLUMN reassessment_count INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE objective_mastery_states ADD COLUMN has_conflicting_evidence INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE objective_mastery_states ADD COLUMN last_state_change_reason TEXT",
                "ALTER TABLE objective_mastery_states ADD COLUMN last_updated_session_id TEXT",
                "ALTER TABLE objective_mastery_states ADD COLUMN last_state_changed_at TEXT",
            ):
                try:
                    cur.execute(col_sql)
                except sqlite3.OperationalError:
                    pass
            self._conn.commit()

    def _row_to_dict(self, row: sqlite3.Row | None, json_fields: set[str] | None = None, bool_fields: set[str] | None = None) -> dict[str, Any] | None:
        if row is None:
            return None
        raw = dict(row)
        for jf in json_fields or set():
            if jf in raw and isinstance(raw[jf], str):
                raw[jf] = json.loads(raw[jf]) if raw[jf] else None
        for bf in bool_fields or set():
            if bf in raw:
                raw[bf] = bool(raw[bf])
        return _camel_keys(raw)

    async def ensure_profile(self, user_id: str, email: str, full_name: str | None = None) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT OR IGNORE INTO profiles (id, full_name, email, created_at) VALUES (?, ?, ?, ?)",
                (user_id, full_name, email, _now_iso()),
            )
            self._conn.commit()

    async def seed_local_demo_curriculum_if_empty(self) -> None:
        """Seed Grade 9 Physics (PHYS101) demo data into empty LocalDev SQLite DB."""
        now = _now_iso()
        with self._lock:
            existing = self._conn.execute("SELECT COUNT(*) AS cnt FROM institutions").fetchone()
            if existing and int(existing["cnt"]) > 0:
                return

            demo_profiles = [
                ("11111111-1111-4111-8111-111111111111", "Dr. Asha Verma", "faculty.alpha@arete.local", 0),
                ("33333333-3333-4333-8333-333333333333", "Dean Meera Iyer", "admin.alpha@arete.local", 0),
                ("44444444-4444-4444-8444-444444444444", "Aarav Sharma", "student@arete.local", 1),
            ]
            for uid, fname, uemail, onboarded in demo_profiles:
                self._conn.execute(
                    """
                    INSERT OR IGNORE INTO profiles
                      (id, full_name, email, preferred_language, onboarding_completed, created_at, updated_at)
                    VALUES (?, ?, ?, 'en', ?, ?, ?)
                    """,
                    (uid, fname, uemail, onboarded, now, now),
                )

            inst_id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
            course_id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
            subj_id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
            chap_id = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
            topic_id = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"

            self._conn.execute(
                """
                INSERT INTO institutions (id, name, slug, code, domain, settings, created_at, updated_at)
                VALUES (?, 'Arete Demo Institute', 'arete-demo-institute', 'ARETE-DEMO', 'arete.local', '{}', ?, ?)
                """,
                (inst_id, now, now),
            )
            for mem_id, uid, role in [
                ("11111111-aaaa-4111-8111-111111111111", "11111111-1111-4111-8111-111111111111", "faculty"),
                ("33333333-aaaa-4333-8333-333333333333", "33333333-3333-4333-8333-333333333333", "institution_admin"),
                ("44444444-aaaa-4444-8444-444444444444", "44444444-4444-4444-8444-444444444444", "student"),
            ]:
                self._conn.execute(
                    """
                    INSERT INTO institution_memberships (id, institution_id, user_id, role, status, created_at)
                    VALUES (?, ?, ?, ?, 'active', ?)
                    """,
                    (mem_id, inst_id, uid, role, now),
                )

            self._conn.execute(
                """
                INSERT INTO courses
                  (id, institution_id, code, title, description, academic_term, status, created_by, published_at, created_at, updated_at)
                VALUES (?, ?, 'PHYS101', 'Grade 9 Physics: Force & Motion',
                        'Newton''s Laws of Motion, inertia, force, acceleration, and action-reaction pairs.',
                        'Fall 2026', 'published', '11111111-1111-4111-8111-111111111111', ?, ?, ?)
                """,
                (course_id, inst_id, now, now, now),
            )
            self._conn.execute(
                "INSERT INTO course_instructors (id, course_id, user_id, is_primary) VALUES (?, ?, ?, 1)",
                ("bbbbbbbb-1111-4bbb-8bbb-bbbbbbbbbbbb", course_id, "11111111-1111-4111-8111-111111111111"),
            )
            self._conn.execute(
                """
                INSERT INTO subjects (id, course_id, title, description, sort_order, review_status, source_pages, created_at, updated_at)
                VALUES (?, ?, 'Physics — Grade 9', 'Foundational mechanics: force, inertia, mass, and motion.', 0, 'published', '[]', ?, ?)
                """,
                (subj_id, course_id, now, now),
            )
            self._conn.execute(
                """
                INSERT INTO chapters (id, subject_id, course_id, title, description, sort_order, review_status, source_pages, created_at, updated_at)
                VALUES (?, ?, ?, 'Chapter 1: Force and Laws of Motion', 'Core Grade 9 physics laws of motion.', 0, 'published', '[]', ?, ?)
                """,
                (chap_id, subj_id, course_id, now, now),
            )
            self._conn.execute(
                """
                INSERT INTO topics (id, subject_id, chapter_id, course_id, title, summary, sort_order, estimated_minutes, review_status, source_pages, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'Newton''s Laws of Motion & Inertia',
                        'Why objects keep moving or stay at rest, F = m * a, and action-reaction pairs.',
                        0, 15, 'published', '[]', ?, ?)
                """,
                (topic_id, subj_id, chap_id, course_id, now, now),
            )

            objectives = [
                (
                    "f1111111-1111-4111-8111-111111111111",
                    "LO-1",
                    "Explain inertia and why passengers lean forward when a moving bus stops suddenly.",
                    "Understand",
                    ["Inertia", "Mass", "First Law of Motion", "Rest and motion"],
                    ["Thinking an object needs a constant push to keep moving at steady speed"],
                    0,
                ),
                (
                    "f2222222-2222-4222-8222-222222222222",
                    "LO-2",
                    "Compare how mass changes acceleration when the same force pushes light vs heavy objects.",
                    "Apply",
                    ["Second Law", "Force = mass * acceleration", "Net force"],
                    ["Confusing mass and weight or assuming heavier objects always accelerate faster"],
                    1,
                ),
                (
                    "f3333333-3333-4333-8333-333333333333",
                    "LO-3",
                    "Identify equal and opposite action-reaction force pairs acting on two different bodies.",
                    "Analyze",
                    ["Third Law", "Action-reaction pair", "Two different bodies"],
                    ["Thinking action and reaction forces cancel out on the same object"],
                    2,
                ),
            ]
            for oid, code, stmt, bloom, kcs, mis, idx in objectives:
                self._conn.execute(
                    """
                    INSERT INTO learning_objectives
                      (id, topic_id, course_id, code, statement, bloom_level, key_concepts, common_misconceptions, assessment_criteria, sort_order, review_status, source_pages, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, 'published', '[]', ?, ?)
                    """,
                    (oid, topic_id, course_id, code, stmt, bloom, json.dumps(kcs), json.dumps(mis), idx, now, now),
                )

            self._conn.execute(
                """
                INSERT INTO course_enrollment_codes (id, institution_id, course_id, code, created_by, is_active, created_at, updated_at)
                VALUES (?, ?, ?, 'DEMO-2026', '11111111-1111-4111-8111-111111111111', 1, ?, ?)
                """,
                ("c0de2026-0000-4000-8000-000000000001", inst_id, course_id, now, now),
            )
            self._conn.execute(
                """
                INSERT INTO course_enrollments (id, course_id, student_id, status, enrolled_at, updated_at)
                VALUES (?, ?, '44444444-4444-4444-8444-444444444444', 'active', ?, ?)
                """,
                ("e1111111-1111-4111-8111-111111111111", course_id, now, now),
            )
            self._conn.commit()

    async def list_user_institutions(self, user_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT i.* FROM institutions i
                JOIN institution_memberships m ON m.institution_id = i.id
                WHERE m.user_id = ? AND m.status = 'active'
                ORDER BY i.created_at DESC
                """,
                (user_id,),
            ).fetchall()
        return [self._row_to_dict(r, {"settings"}) or {} for r in rows]

    async def create_institution(
        self,
        user_id: str,
        email: str,
        full_name: str | None,
        name: str,
        slug: str,
        code: str,
        domain: str | None,
        role: str = "institution_admin",
    ) -> dict[str, Any]:
        await self.ensure_profile(user_id, email, full_name)
        now = _now_iso()
        inst_id = str(uuid4())
        mem_id = str(uuid4())
        with self._lock:
            try:
                self._conn.execute(
                    """
                    INSERT INTO institutions (id, name, slug, code, domain, settings, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, '{}', ?, ?)
                    """,
                    (inst_id, name.strip(), slug.strip().lower(), code.strip().upper(), domain, now, now),
                )
                self._conn.execute(
                    """
                    INSERT INTO institution_memberships (id, institution_id, user_id, role, status, created_at)
                    VALUES (?, ?, ?, ?, 'active', ?)
                    """,
                    (mem_id, inst_id, user_id, role, now),
                )
                self._conn.commit()
            except sqlite3.IntegrityError as exc:
                raise RepositoryError(f"Institution slug or code already exists: {exc}", 409, "CONFLICT") from exc
            row = self._conn.execute("SELECT * FROM institutions WHERE id = ?", (inst_id,)).fetchone()
        return self._row_to_dict(row, {"settings"}) or {}

    async def get_institution_role(self, user_id: str, institution_id: str) -> str | None:
        with self._lock:
            row = self._conn.execute(
                """
                SELECT role FROM institution_memberships
                WHERE institution_id = ? AND user_id = ? AND status = 'active'
                """,
                (institution_id, user_id),
            ).fetchone()
        return str(row["role"]) if row else None

    async def is_institution_member(
        self, user_id: str, institution_id: str, roles: set[str] | None = None
    ) -> bool:
        role = await self.get_institution_role(user_id, institution_id)
        if not role:
            return False
        return roles is None or role in roles

    async def can_manage_course(self, user_id: str, course_id: str) -> bool:
        with self._lock:
            row = self._conn.execute(
                """
                SELECT c.created_by, m.role,
                  EXISTS(SELECT 1 FROM course_instructors ci WHERE ci.course_id = c.id AND ci.user_id = ?) AS is_instr
                FROM courses c
                JOIN institution_memberships m
                  ON m.institution_id = c.institution_id
                 AND m.user_id = ?
                 AND m.status = 'active'
                WHERE c.id = ?
                """,
                (user_id, user_id, course_id),
            ).fetchone()
        if not row:
            return False
        if row["role"] == "institution_admin":
            return True
        return bool(row["role"] == "faculty" and (row["created_by"] == user_id or bool(row["is_instr"])))

    async def can_access_course(self, user_id: str, course_id: str) -> bool:
        if await self.can_manage_course(user_id, course_id):
            return True
        with self._lock:
            row = self._conn.execute(
                """
                SELECT e.id FROM course_enrollments e
                JOIN courses c ON c.id = e.course_id
                WHERE e.course_id = ? AND e.student_id = ? AND e.status = 'active' AND c.status = 'published'
                LIMIT 1
                """,
                (course_id, user_id),
            ).fetchone()
        return row is not None

    async def list_programmes(self, institution_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM programmes WHERE institution_id = ? ORDER BY created_at DESC",
                (institution_id,),
            ).fetchall()
        return [self._row_to_dict(r) or {} for r in rows]

    async def create_programme(self, data: dict[str, Any]) -> dict[str, Any]:
        now = _now_iso()
        pid = str(uuid4())
        with self._lock:
            try:
                self._conn.execute(
                    """
                    INSERT INTO programmes (id, institution_id, code, title, description, degree_level, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        pid,
                        data["institution_id"],
                        data["code"].strip().upper(),
                        data["title"].strip(),
                        data.get("description"),
                        data.get("degree_level"),
                        now,
                        now,
                    ),
                )
                self._conn.commit()
            except sqlite3.IntegrityError as exc:
                raise RepositoryError(f"Programme code already exists: {exc}", 409, "CONFLICT") from exc
            row = self._conn.execute("SELECT * FROM programmes WHERE id = ?", (pid,)).fetchone()
        return self._row_to_dict(row) or {}

    async def list_courses(self, institution_ids: list[str]) -> list[dict[str, Any]]:
        if not institution_ids:
            return []
        placeholders = ",".join("?" for _ in institution_ids)
        with self._lock:
            rows = self._conn.execute(
                f"SELECT * FROM courses WHERE institution_id IN ({placeholders}) ORDER BY created_at DESC",
                tuple(institution_ids),
            ).fetchall()
        return [self._row_to_dict(r) or {} for r in rows]

    async def get_course(self, course_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM courses WHERE id = ?", (course_id,)).fetchone()
        return self._row_to_dict(row)

    async def create_course(self, data: dict[str, Any]) -> dict[str, Any]:
        now = _now_iso()
        cid = str(uuid4())
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO courses (id, institution_id, programme_id, code, title, description, academic_term, status, created_by, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)
                """,
                (
                    cid,
                    data["institution_id"],
                    data.get("programme_id"),
                    data["code"].strip().upper(),
                    data["title"].strip(),
                    data.get("description"),
                    data.get("academic_term"),
                    data["created_by"],
                    now,
                    now,
                ),
            )
            self._conn.execute(
                "INSERT OR IGNORE INTO course_instructors (id, course_id, user_id, is_primary) VALUES (?, ?, ?, 1)",
                (str(uuid4()), cid, data["created_by"]),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM courses WHERE id = ?", (cid,)).fetchone()
        return self._row_to_dict(row) or {}

    async def create_subject(self, data: dict[str, Any]) -> dict[str, Any]:
        now = _now_iso()
        sid = str(uuid4())
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO subjects (id, course_id, title, description, sort_order, review_status, source_pages, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 'draft', '[]', ?, ?)
                """,
                (sid, data["course_id"], data["title"].strip(), data.get("description"), data.get("sort_order", 0), now, now),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM subjects WHERE id = ?", (sid,)).fetchone()
        return self._row_to_dict(row, {"source_pages"}) or {}

    async def create_chapter(self, data: dict[str, Any]) -> dict[str, Any]:
        now = _now_iso()
        chid = str(uuid4())
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO chapters (id, subject_id, course_id, title, description, sort_order, review_status, source_pages, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, 'draft', '[]', ?, ?)
                """,
                (
                    chid,
                    data["subject_id"],
                    data["course_id"],
                    data["title"].strip(),
                    data.get("description"),
                    data.get("sort_order", 0),
                    now,
                    now,
                ),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM chapters WHERE id = ?", (chid,)).fetchone()
        return self._row_to_dict(row, {"source_pages"}) or {}

    async def create_topic(self, data: dict[str, Any]) -> dict[str, Any]:
        now = _now_iso()
        tid = str(uuid4())
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO topics (id, subject_id, chapter_id, course_id, title, summary, sort_order, estimated_minutes, review_status, source_pages, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', '[]', ?, ?)
                """,
                (
                    tid,
                    data["subject_id"],
                    data.get("chapter_id"),
                    data["course_id"],
                    data["title"].strip(),
                    data.get("summary"),
                    data.get("sort_order", 0),
                    data.get("estimated_minutes"),
                    now,
                    now,
                ),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM topics WHERE id = ?", (tid,)).fetchone()
        return self._row_to_dict(row, {"source_pages"}) or {}

    async def get_course_curriculum_snapshot(self, course_id: str) -> dict[str, Any]:
        course = await self.get_course(course_id)
        if not course:
            raise RepositoryError("Course not found", 404, "NOT_FOUND")
        with self._lock:
            progs = self._conn.execute(
                "SELECT * FROM programmes WHERE institution_id = ?", (course["institutionId"],)
            ).fetchall()
            subjs = self._conn.execute(
                "SELECT * FROM subjects WHERE course_id = ? ORDER BY sort_order ASC, created_at ASC",
                (course_id,),
            ).fetchall()
            chaps = self._conn.execute(
                "SELECT * FROM chapters WHERE course_id = ? ORDER BY sort_order ASC, created_at ASC",
                (course_id,),
            ).fetchall()
            tops = self._conn.execute(
                "SELECT * FROM topics WHERE course_id = ? ORDER BY sort_order ASC, created_at ASC",
                (course_id,),
            ).fetchall()
            objs = self._conn.execute(
                "SELECT * FROM learning_objectives WHERE course_id = ? ORDER BY sort_order ASC, created_at ASC",
                (course_id,),
            ).fetchall()
            prereqs = self._conn.execute(
                """
                SELECT tp.* FROM topic_prerequisites tp
                JOIN topics t ON t.id = tp.topic_id
                WHERE t.course_id = ?
                """,
                (course_id,),
            ).fetchall()
            docs = self._conn.execute(
                "SELECT * FROM documents WHERE course_id = ? AND scope = 'institutional' ORDER BY created_at DESC",
                (course_id,),
            ).fetchall()
            drafts = self._conn.execute(
                "SELECT * FROM curriculum_drafts WHERE course_id = ? ORDER BY updated_at DESC",
                (course_id,),
            ).fetchall()

        return {
            "course": course,
            "programmes": [self._row_to_dict(r) for r in progs],
            "subjects": [self._row_to_dict(r, {"source_pages"}) for r in subjs],
            "chapters": [self._row_to_dict(r, {"source_pages"}) for r in chaps],
            "topics": [self._row_to_dict(r, {"source_pages"}) for r in tops],
            "learningObjectives": [
                self._row_to_dict(r, {"key_concepts", "common_misconceptions", "assessment_criteria", "source_pages"})
                for r in objs
            ],
            "prerequisites": [self._row_to_dict(r) for r in prereqs],
            "documents": [self._row_to_dict(r, {"extraction_metadata"}, {"ocr_used"}) for r in docs],
            "drafts": [
                self._row_to_dict(r, {"structured_payload", "edited_payload"}, {"is_fallback"})
                for r in drafts
            ],
        }

    async def find_duplicate_document(
        self, course_id: str, sha256_hash: str, scope: str, uploaded_by: str | None = None
    ) -> dict[str, Any] | None:
        with self._lock:
            if scope == "student_supplementary" and uploaded_by:
                row = self._conn.execute(
                    """
                    SELECT * FROM documents
                    WHERE course_id = ? AND sha256_hash = ? AND scope = ? AND uploaded_by = ? AND status <> 'failed'
                    LIMIT 1
                    """,
                    (course_id, sha256_hash, scope, uploaded_by),
                ).fetchone()
            else:
                row = self._conn.execute(
                    """
                    SELECT * FROM documents
                    WHERE course_id = ? AND sha256_hash = ? AND scope = ? AND status <> 'failed'
                    LIMIT 1
                    """,
                    (course_id, sha256_hash, scope),
                ).fetchone()
        return self._row_to_dict(row, {"extraction_metadata"}, {"ocr_used"})

    async def create_document_and_job(
        self, doc_data: dict[str, Any], raw_bytes: bytes
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        now = _now_iso()
        doc_id = doc_data["id"]
        job_id = str(uuid4())
        target_path = self.storage_dir / doc_data["storage_bucket"] / doc_data["storage_path"]
        target_path.parent.mkdir(parents=True, exist_ok=True)
        target_path.write_bytes(raw_bytes)

        with self._lock:
            self._conn.execute(
                """
                INSERT INTO documents (
                  id, institution_id, course_id, subject_id, topic_id, uploaded_by, scope,
                  title, original_filename, mime_type, file_size_bytes, sha256_hash,
                  storage_bucket, storage_path, status, ocr_used, extraction_metadata, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0, '{}', ?, ?)
                """,
                (
                    doc_id,
                    doc_data["institution_id"],
                    doc_data["course_id"],
                    doc_data.get("subject_id"),
                    doc_data.get("topic_id"),
                    doc_data["uploaded_by"],
                    doc_data["scope"],
                    doc_data["title"],
                    doc_data["original_filename"],
                    doc_data["mime_type"],
                    doc_data["file_size_bytes"],
                    doc_data["sha256_hash"],
                    doc_data["storage_bucket"],
                    doc_data["storage_path"],
                    now,
                    now,
                ),
            )
            self._conn.execute(
                """
                INSERT INTO ingestion_jobs (id, document_id, batch_id, status, attempt_count, created_at, updated_at)
                VALUES (?, ?, ?, 'queued', 0, ?, ?)
                """,
                (job_id, doc_id, doc_data.get("batch_id"), now, now),
            )
            self._conn.commit()
            doc_row = self._conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
            job_row = self._conn.execute("SELECT * FROM ingestion_jobs WHERE id = ?", (job_id,)).fetchone()

        return (
            self._row_to_dict(doc_row, {"extraction_metadata"}, {"ocr_used"}) or {},
            self._row_to_dict(job_row) or {},
        )

    async def get_document_detail(self, document_id: str) -> dict[str, Any] | None:
        with self._lock:
            doc_row = self._conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
            if not doc_row:
                return None
            job_row = self._conn.execute(
                "SELECT * FROM ingestion_jobs WHERE document_id = ? ORDER BY created_at DESC LIMIT 1",
                (document_id,),
            ).fetchone()
            page_rows = self._conn.execute(
                "SELECT * FROM document_pages WHERE document_id = ? ORDER BY page_number ASC",
                (document_id,),
            ).fetchall()
            draft_row = self._conn.execute(
                "SELECT * FROM curriculum_drafts WHERE document_id = ?",
                (document_id,),
            ).fetchone()
            events: list[sqlite3.Row] = []
            if draft_row:
                events = self._conn.execute(
                    "SELECT * FROM curriculum_review_events WHERE draft_id = ? ORDER BY created_at DESC",
                    (draft_row["id"],),
                ).fetchall()

        return {
            "document": self._row_to_dict(doc_row, {"extraction_metadata"}, {"ocr_used"}),
            "latestJob": self._row_to_dict(job_row),
            "pages": [self._row_to_dict(p) for p in page_rows],
            "draft": self._row_to_dict(draft_row, {"structured_payload", "edited_payload"}, {"is_fallback"}),
            "reviewEvents": [self._row_to_dict(e) for e in events],
        }

    async def download_document_bytes(self, bucket: str, storage_path: str) -> bytes:
        file_path = self.storage_dir / bucket / storage_path
        if not file_path.exists():
            raise RepositoryError("Stored document file missing from storage.", 404, "FILE_NOT_FOUND")
        return file_path.read_bytes()

    async def delete_document(self, document_id: str) -> None:
        with self._lock:
            row = self._conn.execute(
                "SELECT storage_bucket, storage_path FROM documents WHERE id = ?",
                (document_id,),
            ).fetchone()
            if not row:
                raise RepositoryError("Document not found", 404, "NOT_FOUND")
            self._conn.execute("DELETE FROM documents WHERE id = ?", (document_id,))
            self._conn.commit()
        file_path = self.storage_dir / row["storage_bucket"] / row["storage_path"]
        if file_path.exists():
            file_path.unlink(missing_ok=True)

    async def create_signed_storage_url(
        self, bucket: str, storage_path: str, expires_in: int = 120
    ) -> str | None:
        return None

    async def enqueue_existing_document(
        self, document_id: str, force_ocr: bool = False
    ) -> dict[str, Any]:
        now = _now_iso()
        job_id = str(uuid4())
        with self._lock:
            doc = self._conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
            if not doc:
                raise RepositoryError("Document not found", 404, "NOT_FOUND")
            meta = json.loads(doc["extraction_metadata"] or "{}")
            meta["forceOcr"] = force_ocr
            self._conn.execute(
                "UPDATE documents SET status = 'queued', error_message = NULL, extraction_metadata = ?, updated_at = ? WHERE id = ?",
                (json.dumps(meta), now, document_id),
            )
            self._conn.execute(
                "INSERT INTO ingestion_jobs (id, document_id, status, attempt_count, created_at, updated_at) VALUES (?, ?, 'queued', 0, ?, ?)",
                (job_id, document_id, now, now),
            )
            self._conn.commit()
            job_row = self._conn.execute("SELECT * FROM ingestion_jobs WHERE id = ?", (job_id,)).fetchone()
        return self._row_to_dict(job_row) or {}

    async def requeue_interrupted_jobs(self) -> int:
        now = _now_iso()
        with self._lock:
            cur = self._conn.execute(
                """
                UPDATE ingestion_jobs
                SET status = 'queued', updated_at = ?
                WHERE status IN ('extracting', 'ocr_processing', 'structuring')
                """,
                (now,),
            )
            self._conn.execute(
                """
                UPDATE documents
                SET status = 'queued', updated_at = ?
                WHERE status IN ('extracting', 'ocr_processing', 'structuring')
                """,
                (now,),
            )
            self._conn.commit()
            return cur.rowcount

    async def claim_next_queued_job(self, worker_id: str) -> dict[str, Any] | None:
        now = _now_iso()
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM ingestion_jobs WHERE status = 'queued' ORDER BY created_at ASC LIMIT 1"
            ).fetchone()
            if not row:
                return None
            self._conn.execute(
                """
                UPDATE ingestion_jobs
                SET status = 'extracting', attempt_count = attempt_count + 1, started_at = ?, worker_id = ?, error_detail = NULL, updated_at = ?
                WHERE id = ?
                """,
                (now, worker_id, now, row["id"]),
            )
            self._conn.execute(
                "UPDATE documents SET status = 'extracting', error_message = NULL, updated_at = ? WHERE id = ?",
                (now, row["document_id"]),
            )
            self._conn.commit()
            claimed = self._conn.execute("SELECT * FROM ingestion_jobs WHERE id = ?", (row["id"],)).fetchone()
        return self._row_to_dict(claimed)

    async def update_document_and_job_status(
        self,
        document_id: str,
        job_id: str,
        status: str,
        *,
        error_message: str | None = None,
        page_count: int | None = None,
        ocr_used: bool | None = None,
        extraction_metadata: dict[str, Any] | None = None,
        finished: bool = False,
    ) -> None:
        now = _now_iso()
        with self._lock:
            doc = self._conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
            if doc:
                meta = json.loads(doc["extraction_metadata"] or "{}")
                if extraction_metadata:
                    meta.update(extraction_metadata)
                self._conn.execute(
                    """
                    UPDATE documents
                    SET status = ?,
                        error_message = ?,
                        page_count = COALESCE(?, page_count),
                        ocr_used = COALESCE(?, ocr_used),
                        extraction_metadata = ?,
                        processed_at = CASE WHEN ? THEN ? ELSE processed_at END,
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        status,
                        error_message,
                        page_count,
                        int(ocr_used) if ocr_used is not None else None,
                        json.dumps(meta),
                        1 if finished and status != "failed" else 0,
                        now,
                        now,
                        document_id,
                    ),
                )
            self._conn.execute(
                """
                UPDATE ingestion_jobs
                SET status = ?,
                    error_detail = ?,
                    finished_at = CASE WHEN ? THEN ? ELSE finished_at END,
                    updated_at = ?
                WHERE id = ?
                """,
                (status, error_message, 1 if finished else 0, now, now, job_id),
            )
            self._conn.commit()

    async def replace_document_pages(
        self, document_id: str, pages: list[ExtractedPage]
    ) -> None:
        now = _now_iso()
        with self._lock:
            self._conn.execute("DELETE FROM document_pages WHERE document_id = ?", (document_id,))
            for page in pages:
                self._conn.execute(
                    """
                    INSERT INTO document_pages (id, document_id, page_number, unit_label, heading, extracted_text, extraction_method, ocr_confidence, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        str(uuid4()),
                        document_id,
                        page.page_number,
                        page.unit_label,
                        page.heading,
                        page.extracted_text,
                        page.extraction_method,
                        page.ocr_confidence,
                        now,
                    ),
                )
            self._conn.commit()

    async def replace_document_chunks(
        self,
        document: dict[str, Any],
        chunks: list[TextChunk],
        embeddings: list[list[float] | None],
    ) -> None:
        now = _now_iso()
        with self._lock:
            self._conn.execute("DELETE FROM document_chunks WHERE document_id = ?", (document["id"],))
            for chunk, vector in zip(chunks, embeddings, strict=False):
                self._conn.execute(
                    """
                    INSERT INTO document_chunks (
                      id, document_id, institution_id, course_id, topic_id, scope, owner_user_id,
                      page_number, unit_label, chunk_index, content, token_count, embedding, metadata, created_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        str(uuid4()),
                        document["id"],
                        document["institutionId"],
                        document["courseId"],
                        document.get("topicId"),
                        document["scope"],
                        document["uploadedBy"] if document["scope"] == "student_supplementary" else None,
                        chunk.page_number,
                        chunk.unit_label,
                        chunk.chunk_index,
                        chunk.content,
                        chunk.token_count,
                        json.dumps(vector) if vector is not None else None,
                        json.dumps({"heading": chunk.heading, "unitLabel": chunk.unit_label}),
                        now,
                    ),
                )
            self._conn.commit()

    async def upsert_curriculum_draft(
        self,
        document: dict[str, Any],
        job_id: str,
        ai_provider: str,
        ai_model: str,
        is_fallback: bool,
        payload: CurriculumDraftPayload,
        actor_id: str,
    ) -> dict[str, Any]:
        now = _now_iso()
        payload_json = payload.model_dump_json(by_alias=True)
        with self._lock:
            existing = self._conn.execute(
                "SELECT * FROM curriculum_drafts WHERE document_id = ?", (document["id"],)
            ).fetchone()
            if existing:
                draft_id = existing["id"]
                self._conn.execute(
                    """
                    UPDATE curriculum_drafts
                    SET job_id = ?, status = 'needs_review', ai_provider = ?, ai_model = ?, is_fallback = ?,
                        structured_payload = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (job_id, ai_provider, ai_model, int(is_fallback), payload_json, now, draft_id),
                )
            else:
                draft_id = str(uuid4())
                self._conn.execute(
                    """
                    INSERT INTO curriculum_drafts (
                      id, institution_id, course_id, document_id, job_id, status,
                      ai_provider, ai_model, is_fallback, structured_payload, created_at, updated_at
                    )
                    VALUES (?, ?, ?, ?, ?, 'needs_review', ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        draft_id,
                        document["institutionId"],
                        document["courseId"],
                        document["id"],
                        job_id,
                        ai_provider,
                        ai_model,
                        int(is_fallback),
                        payload_json,
                        now,
                        now,
                    ),
                )
            self._conn.execute(
                """
                INSERT INTO curriculum_review_events (id, draft_id, course_id, actor_id, action, notes, created_at)
                VALUES (?, ?, ?, ?, 'generated', ?, ?)
                """,
                (str(uuid4()), draft_id, document["courseId"], actor_id, f"Generated by {ai_provider}/{ai_model}", now),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM curriculum_drafts WHERE id = ?", (draft_id,)).fetchone()
        return self._row_to_dict(row, {"structured_payload", "edited_payload"}, {"is_fallback"}) or {}

    async def get_draft(self, draft_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM curriculum_drafts WHERE id = ?", (draft_id,)).fetchone()
        return self._row_to_dict(row, {"structured_payload", "edited_payload"}, {"is_fallback"})

    async def update_draft_edits(
        self,
        draft_id: str,
        edited_payload: CurriculumDraftPayload,
        review_notes: str | None,
        actor_id: str,
    ) -> dict[str, Any]:
        now = _now_iso()
        edited_json = edited_payload.model_dump_json(by_alias=True)
        with self._lock:
            draft = self._conn.execute("SELECT * FROM curriculum_drafts WHERE id = ?", (draft_id,)).fetchone()
            if not draft:
                raise RepositoryError("Curriculum draft not found", 404, "NOT_FOUND")
            self._conn.execute(
                """
                UPDATE curriculum_drafts
                SET edited_payload = ?, review_notes = COALESCE(?, review_notes), reviewed_by = ?, reviewed_at = ?, updated_at = ?
                WHERE id = ?
                """,
                (edited_json, review_notes, actor_id, now, now, draft_id),
            )
            self._conn.execute(
                """
                INSERT INTO curriculum_review_events (id, draft_id, course_id, actor_id, action, notes, snapshot, created_at)
                VALUES (?, ?, ?, ?, 'edited', ?, ?, ?)
                """,
                (str(uuid4()), draft_id, draft["course_id"], actor_id, review_notes, edited_json, now),
            )
            self._conn.commit()
            updated = self._conn.execute("SELECT * FROM curriculum_drafts WHERE id = ?", (draft_id,)).fetchone()
        return self._row_to_dict(updated, {"structured_payload", "edited_payload"}, {"is_fallback"}) or {}

    async def set_draft_review_decision(
        self,
        draft_id: str,
        status: str,
        action: str,
        notes: str | None,
        actor_id: str,
    ) -> dict[str, Any]:
        now = _now_iso()
        with self._lock:
            draft = self._conn.execute("SELECT * FROM curriculum_drafts WHERE id = ?", (draft_id,)).fetchone()
            if not draft:
                raise RepositoryError("Curriculum draft not found", 404, "NOT_FOUND")
            self._conn.execute(
                """
                UPDATE curriculum_drafts
                SET status = ?, review_notes = COALESCE(?, review_notes), reviewed_by = ?, reviewed_at = ?, updated_at = ?
                WHERE id = ?
                """,
                (status, notes, actor_id, now, now, draft_id),
            )
            self._conn.execute(
                """
                INSERT INTO curriculum_review_events (id, draft_id, course_id, actor_id, action, notes, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (str(uuid4()), draft_id, draft["course_id"], actor_id, action, notes, now),
            )
            self._conn.commit()
            updated = self._conn.execute("SELECT * FROM curriculum_drafts WHERE id = ?", (draft_id,)).fetchone()
        return self._row_to_dict(updated, {"structured_payload", "edited_payload"}, {"is_fallback"}) or {}

    async def publish_draft(
        self, draft_id: str, actor_id: str, notes: str | None
    ) -> dict[str, Any]:
        now = _now_iso()
        with self._lock:
            draft_row = self._conn.execute("SELECT * FROM curriculum_drafts WHERE id = ?", (draft_id,)).fetchone()
            if not draft_row:
                raise RepositoryError("Curriculum draft not found", 404, "NOT_FOUND")
            raw_payload = draft_row["edited_payload"] or draft_row["structured_payload"]
            payload = CurriculumDraftPayload.model_validate(json.loads(raw_payload))

            course_id = draft_row["course_id"]
            doc_id = draft_row["document_id"]

            # Idempotent publish: clear prior curriculum entities originating from this source document
            self._conn.execute("DELETE FROM learning_objectives WHERE source_document_id = ?", (doc_id,))
            self._conn.execute("DELETE FROM topics WHERE source_document_id = ?", (doc_id,))
            self._conn.execute("DELETE FROM chapters WHERE source_document_id = ?", (doc_id,))
            self._conn.execute("DELETE FROM subjects WHERE source_document_id = ?", (doc_id,))

            topic_title_to_id: dict[str, str] = {}

            for s_idx, subj in enumerate(payload.subjects):
                subj_id = str(uuid4())
                self._conn.execute(
                    """
                    INSERT INTO subjects (id, course_id, title, description, sort_order, review_status, source_document_id, source_pages, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, 'published', ?, ?, ?, ?)
                    """,
                    (
                        subj_id,
                        course_id,
                        subj.title,
                        subj.description,
                        s_idx,
                        doc_id,
                        json.dumps(subj.source_pages),
                        now,
                        now,
                    ),
                )
                for c_idx, ch in enumerate(subj.chapters):
                    ch_id = str(uuid4())
                    self._conn.execute(
                        """
                        INSERT INTO chapters (id, subject_id, course_id, title, description, sort_order, review_status, source_document_id, source_pages, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, 'published', ?, ?, ?, ?)
                        """,
                        (
                            ch_id,
                            subj_id,
                            course_id,
                            ch.title,
                            ch.description,
                            c_idx,
                            doc_id,
                            json.dumps(ch.source_pages),
                            now,
                            now,
                        ),
                    )
                    for t_idx, topic in enumerate(ch.topics):
                        t_id = str(uuid4())
                        topic_title_to_id[topic.title.strip().lower()] = t_id
                        self._conn.execute(
                            """
                            INSERT INTO topics (id, subject_id, chapter_id, course_id, title, summary, sort_order, estimated_minutes, review_status, source_document_id, source_pages, created_at, updated_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?, ?, ?)
                            """,
                            (
                                t_id,
                                subj_id,
                                ch_id,
                                course_id,
                                topic.title,
                                topic.summary,
                                t_idx,
                                topic.estimated_minutes,
                                doc_id,
                                json.dumps(topic.source_pages),
                                now,
                                now,
                            ),
                        )
                        for o_idx, obj in enumerate(topic.learning_objectives):
                            self._conn.execute(
                                """
                                INSERT INTO learning_objectives (
                                  id, topic_id, course_id, code, statement, bloom_level, key_concepts,
                                  common_misconceptions, assessment_criteria, sort_order, review_status,
                                  source_document_id, source_pages, created_at, updated_at
                                )
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, 'published', ?, ?, ?, ?)
                                """,
                                (
                                    str(uuid4()),
                                    t_id,
                                    course_id,
                                    obj.code,
                                    obj.statement,
                                    obj.bloom_level,
                                    json.dumps(obj.key_concepts),
                                    json.dumps(obj.common_misconceptions),
                                    o_idx,
                                    doc_id,
                                    json.dumps(obj.source_pages),
                                    now,
                                    now,
                                ),
                            )

            for prereq in payload.prerequisites:
                t_id = topic_title_to_id.get(prereq.topic_title.strip().lower())
                p_id = topic_title_to_id.get(prereq.prerequisite_topic_title.strip().lower())
                if t_id and p_id and t_id != p_id:
                    self._conn.execute(
                        """
                        INSERT OR IGNORE INTO topic_prerequisites (id, topic_id, prerequisite_topic_id, rationale, created_at)
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        (str(uuid4()), t_id, p_id, prereq.rationale, now),
                    )

            # Publish course & document so students in Phase 3 can access published curriculum
            self._conn.execute(
                "UPDATE courses SET status = 'published', published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?",
                (now, now, course_id),
            )
            self._conn.execute(
                "UPDATE documents SET status = 'published', published_at = ?, updated_at = ? WHERE id = ?",
                (now, now, doc_id),
            )
            self._conn.execute(
                """
                UPDATE curriculum_drafts
                SET status = 'published', reviewed_by = ?, reviewed_at = COALESCE(reviewed_at, ?), published_at = ?, updated_at = ?
                WHERE id = ?
                """,
                (actor_id, now, now, now, draft_id),
            )
            self._conn.execute(
                """
                INSERT INTO curriculum_review_events (id, draft_id, course_id, actor_id, action, notes, created_at)
                VALUES (?, ?, ?, ?, 'published', ?, ?)
                """,
                (str(uuid4()), draft_id, course_id, actor_id, notes, now),
            )
            self._conn.commit()
            published_row = self._conn.execute("SELECT * FROM curriculum_drafts WHERE id = ?", (draft_id,)).fetchone()
        return self._row_to_dict(published_row, {"structured_payload", "edited_payload"}, {"is_fallback"}) or {}


# ============================================================================
# Supabase PostgREST + Storage Repository (Production / Connected Supabase)
# ============================================================================
class SupabaseRepository(AreteRepository):
    def __init__(self, settings: Settings) -> None:
        self.base_url = settings.supabase_url.rstrip("/")
        self.service_key = settings.supabase_service_role_key

    def _headers(self, prefer: str | None = None) -> dict[str, str]:
        headers = {
            "apikey": self.service_key,
            "Authorization": f"Bearer {self.service_key}",
            "Content-Type": "application/json",
        }
        if prefer:
            headers["Prefer"] = prefer
        return headers

    async def _rest(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, str] | None = None,
        json_body: Any = None,
        prefer: str | None = None,
    ) -> Any:
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.request(
                    method,
                    f"{self.base_url}/rest/v1/{path.lstrip('/')}",
                    params=params,
                    json=json_body,
                    headers=self._headers(prefer),
                )
        except httpx.TimeoutException as exc:
            raise RepositoryError(
                "Database service timed out. Please retry shortly.",
                status_code=503,
                code="SERVICE_UNAVAILABLE",
            ) from exc
        except httpx.HTTPError as exc:
            raise RepositoryError(
                "Database service is temporarily unreachable.",
                status_code=503,
                code="SERVICE_UNAVAILABLE",
            ) from exc
        if resp.status_code >= 400:
            raise RepositoryError(
                f"Supabase REST error ({resp.status_code}): {resp.text[:240]}",
                status_code=502 if resp.status_code >= 500 else resp.status_code,
                code="SUPABASE_ERROR",
            )
        return resp.json() if resp.text else None

    async def ensure_profile(self, user_id: str, email: str, full_name: str | None = None) -> None:
        await self._rest(
            "POST",
            "profiles",
            json_body={"id": user_id, "email": email, "full_name": full_name},
            prefer="resolution=ignore-duplicates",
        )

    async def list_user_institutions(self, user_id: str) -> list[dict[str, Any]]:
        memberships = await self._rest(
            "GET",
            "institution_memberships",
            params={"user_id": f"eq.{user_id}", "status": "eq.active", "select": "institution_id"},
        )
        ids = [m["institution_id"] for m in (memberships or [])]
        if not ids:
            return []
        rows = await self._rest(
            "GET",
            "institutions",
            params={"id": f"in.({','.join(ids)})", "order": "created_at.desc"},
        )
        return [_camel_keys(r) or {} for r in (rows or [])]

    async def create_institution(
        self,
        user_id: str,
        email: str,
        full_name: str | None,
        name: str,
        slug: str,
        code: str,
        domain: str | None,
        role: str = "institution_admin",
    ) -> dict[str, Any]:
        await self.ensure_profile(user_id, email, full_name)
        created = await self._rest(
            "POST",
            "institutions",
            json_body={
                "name": name.strip(),
                "slug": slug.strip().lower(),
                "code": code.strip().upper(),
                "domain": domain,
            },
            prefer="return=representation",
        )
        inst = created[0]
        await self._rest(
            "POST",
            "institution_memberships",
            json_body={
                "institution_id": inst["id"],
                "user_id": user_id,
                "role": role,
                "status": "active",
            },
        )
        return _camel_keys(inst) or {}

    async def get_institution_role(self, user_id: str, institution_id: str) -> str | None:
        rows = await self._rest(
            "GET",
            "institution_memberships",
            params={
                "institution_id": f"eq.{institution_id}",
                "user_id": f"eq.{user_id}",
                "status": "eq.active",
                "select": "role",
            },
        )
        return str(rows[0]["role"]) if rows else None

    async def is_institution_member(
        self, user_id: str, institution_id: str, roles: set[str] | None = None
    ) -> bool:
        role = await self.get_institution_role(user_id, institution_id)
        if not role:
            return False
        return roles is None or role in roles

    async def can_manage_course(self, user_id: str, course_id: str) -> bool:
        course_rows = await self._rest(
            "GET",
            "courses",
            params={"id": f"eq.{course_id}", "select": "id,institution_id,created_by"},
        )
        if not course_rows:
            return False
        course = course_rows[0]
        if await self.is_institution_member(user_id, course["institution_id"], {"institution_admin"}):
            return True
        if await self.is_institution_member(user_id, course["institution_id"], {"faculty"}):
            if course["created_by"] == user_id:
                return True
            instr = await self._rest(
                "GET",
                "course_instructors",
                params={"course_id": f"eq.{course_id}", "user_id": f"eq.{user_id}", "select": "id"},
            )
            return bool(instr)
        return False

    async def can_access_course(self, user_id: str, course_id: str) -> bool:
        if await self.can_manage_course(user_id, course_id):
            return True
        courses = await self._rest(
            "GET",
            "courses",
            params={"id": f"eq.{course_id}", "status": "eq.published", "select": "id"},
        )
        if not courses:
            return False
        enrollments = await self._rest(
            "GET",
            "course_enrollments",
            params={
                "course_id": f"eq.{course_id}",
                "student_id": f"eq.{user_id}",
                "status": "eq.active",
                "select": "id",
            },
        )
        return bool(enrollments)

    async def list_programmes(self, institution_id: str) -> list[dict[str, Any]]:
        rows = await self._rest(
            "GET",
            "programmes",
            params={"institution_id": f"eq.{institution_id}", "order": "created_at.desc"},
        )
        return [_camel_keys(r) or {} for r in (rows or [])]

    async def create_programme(self, data: dict[str, Any]) -> dict[str, Any]:
        rows = await self._rest(
            "POST",
            "programmes",
            json_body={
                "institution_id": data["institution_id"],
                "code": data["code"].strip().upper(),
                "title": data["title"].strip(),
                "description": data.get("description"),
                "degree_level": data.get("degree_level"),
            },
            prefer="return=representation",
        )
        return _camel_keys(rows[0]) or {}

    async def list_courses(self, institution_ids: list[str]) -> list[dict[str, Any]]:
        if not institution_ids:
            return []
        rows = await self._rest(
            "GET",
            "courses",
            params={"institution_id": f"in.({','.join(institution_ids)})", "order": "created_at.desc"},
        )
        return [_camel_keys(r) or {} for r in (rows or [])]

    async def get_course(self, course_id: str) -> dict[str, Any] | None:
        rows = await self._rest("GET", "courses", params={"id": f"eq.{course_id}"})
        return _camel_keys(rows[0]) if rows else None

    async def create_course(self, data: dict[str, Any]) -> dict[str, Any]:
        rows = await self._rest(
            "POST",
            "courses",
            json_body={
                "institution_id": data["institution_id"],
                "programme_id": data.get("programme_id"),
                "code": data["code"].strip().upper(),
                "title": data["title"].strip(),
                "description": data.get("description"),
                "academic_term": data.get("academic_term"),
                "status": "draft",
                "created_by": data["created_by"],
            },
            prefer="return=representation",
        )
        course = rows[0]
        await self._rest(
            "POST",
            "course_instructors",
            params={"on_conflict": "course_id,user_id"},
            json_body={"course_id": course["id"], "user_id": data["created_by"], "is_primary": True},
            prefer="resolution=ignore-duplicates",
        )
        return _camel_keys(course) or {}

    async def create_subject(self, data: dict[str, Any]) -> dict[str, Any]:
        rows = await self._rest("POST", "subjects", json_body=data, prefer="return=representation")
        return _camel_keys(rows[0]) or {}

    async def create_chapter(self, data: dict[str, Any]) -> dict[str, Any]:
        rows = await self._rest("POST", "chapters", json_body=data, prefer="return=representation")
        return _camel_keys(rows[0]) or {}

    async def create_topic(self, data: dict[str, Any]) -> dict[str, Any]:
        rows = await self._rest("POST", "topics", json_body=data, prefer="return=representation")
        return _camel_keys(rows[0]) or {}

    async def get_course_curriculum_snapshot(self, course_id: str) -> dict[str, Any]:
        course = await self.get_course(course_id)
        if not course:
            raise RepositoryError("Course not found", 404, "NOT_FOUND")
        progs = await self.list_programmes(course["institutionId"])
        subjs = await self._rest("GET", "subjects", params={"course_id": f"eq.{course_id}", "order": "sort_order.asc"})
        chaps = await self._rest("GET", "chapters", params={"course_id": f"eq.{course_id}", "order": "sort_order.asc"})
        tops = await self._rest("GET", "topics", params={"course_id": f"eq.{course_id}", "order": "sort_order.asc"})
        objs = await self._rest(
            "GET", "learning_objectives", params={"course_id": f"eq.{course_id}", "order": "sort_order.asc"}
        )
        topic_ids = [t["id"] for t in (tops or [])]
        prereqs = (
            await self._rest("GET", "topic_prerequisites", params={"topic_id": f"in.({','.join(topic_ids)})"})
            if topic_ids
            else []
        )
        docs = await self._rest(
            "GET",
            "documents",
            params={"course_id": f"eq.{course_id}", "scope": "eq.institutional", "order": "created_at.desc"},
        )
        drafts = await self._rest(
            "GET", "curriculum_drafts", params={"course_id": f"eq.{course_id}", "order": "updated_at.desc"}
        )
        return {
            "course": course,
            "programmes": progs,
            "subjects": [_camel_keys(r) for r in (subjs or [])],
            "chapters": [_camel_keys(r) for r in (chaps or [])],
            "topics": [_camel_keys(r) for r in (tops or [])],
            "learningObjectives": [_camel_keys(r) for r in (objs or [])],
            "prerequisites": [_camel_keys(r) for r in (prereqs or [])],
            "documents": [_camel_keys(r) for r in (docs or [])],
            "drafts": [_camel_keys(r) for r in (drafts or [])],
        }

    async def find_duplicate_document(
        self, course_id: str, sha256_hash: str, scope: str, uploaded_by: str | None = None
    ) -> dict[str, Any] | None:
        params: dict[str, str] = {
            "course_id": f"eq.{course_id}",
            "sha256_hash": f"eq.{sha256_hash}",
            "scope": f"eq.{scope}",
            "status": "neq.failed",
            "limit": "1",
        }
        if scope == "student_supplementary" and uploaded_by:
            params["uploaded_by"] = f"eq.{uploaded_by}"
        rows = await self._rest("GET", "documents", params=params)
        return _camel_keys(rows[0]) if rows else None

    async def create_document_and_job(
        self, doc_data: dict[str, Any], raw_bytes: bytes
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        bucket = doc_data["storage_bucket"]
        path = doc_data["storage_path"]
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                up_resp = await client.post(
                    f"{self.base_url}/storage/v1/object/{bucket}/{path}",
                    content=raw_bytes,
                    headers={
                        "apikey": self.service_key,
                        "Authorization": f"Bearer {self.service_key}",
                        "Content-Type": doc_data["mime_type"],
                        "x-upsert": "true",
                    },
                )
        except (httpx.TimeoutException, httpx.HTTPError) as exc:
            raise RepositoryError(
                "Document storage service is temporarily unavailable.",
                status_code=503,
                code="SERVICE_UNAVAILABLE",
            ) from exc
        if up_resp.status_code >= 400:
            raise RepositoryError(
                f"Supabase Storage upload failed ({up_resp.status_code}): {up_resp.text[:200]}",
                502,
                "STORAGE_UPLOAD_FAILED",
            )

        doc_payload = {k: v for k, v in doc_data.items() if k != "batch_id"}
        doc_payload["status"] = "queued"
        doc_rows = await self._rest("POST", "documents", json_body=doc_payload, prefer="return=representation")
        job_rows = await self._rest(
            "POST",
            "ingestion_jobs",
            json_body={
                "document_id": doc_data["id"],
                "batch_id": doc_data.get("batch_id"),
                "status": "queued",
                "attempt_count": 0,
            },
            prefer="return=representation",
        )
        return _camel_keys(doc_rows[0]) or {}, _camel_keys(job_rows[0]) or {}

    async def get_document_detail(self, document_id: str) -> dict[str, Any] | None:
        docs = await self._rest("GET", "documents", params={"id": f"eq.{document_id}"})
        if not docs:
            return None
        jobs = await self._rest(
            "GET",
            "ingestion_jobs",
            params={"document_id": f"eq.{document_id}", "order": "created_at.desc", "limit": "1"},
        )
        pages = await self._rest(
            "GET",
            "document_pages",
            params={"document_id": f"eq.{document_id}", "order": "page_number.asc"},
        )
        drafts = await self._rest("GET", "curriculum_drafts", params={"document_id": f"eq.{document_id}"})
        draft = drafts[0] if drafts else None
        events = (
            await self._rest(
                "GET",
                "curriculum_review_events",
                params={"draft_id": f"eq.{draft['id']}", "order": "created_at.desc"},
            )
            if draft
            else []
        )
        return {
            "document": _camel_keys(docs[0]),
            "latestJob": _camel_keys(jobs[0]) if jobs else None,
            "pages": [_camel_keys(p) for p in (pages or [])],
            "draft": _camel_keys(draft),
            "reviewEvents": [_camel_keys(e) for e in (events or [])],
        }

    async def download_document_bytes(self, bucket: str, storage_path: str) -> bytes:
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                resp = await client.get(
                    f"{self.base_url}/storage/v1/object/{bucket}/{storage_path}",
                    headers={"apikey": self.service_key, "Authorization": f"Bearer {self.service_key}"},
                )
        except (httpx.TimeoutException, httpx.HTTPError) as exc:
            raise RepositoryError(
                "Document storage service is temporarily unavailable.",
                status_code=503,
                code="SERVICE_UNAVAILABLE",
            ) from exc
        if resp.status_code >= 400:
            raise RepositoryError("Failed to download document from Supabase Storage", 404, "FILE_NOT_FOUND")
        return resp.content

    async def delete_document(self, document_id: str) -> None:
        docs = await self._rest("GET", "documents", params={"id": f"eq.{document_id}"})
        if not docs:
            raise RepositoryError("Document not found", 404, "NOT_FOUND")
        doc = docs[0]
        await self._rest("DELETE", "documents", params={"id": f"eq.{document_id}"})
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                await client.delete(
                    f"{self.base_url}/storage/v1/object/{doc['storage_bucket']}/{doc['storage_path']}",
                    headers={"apikey": self.service_key, "Authorization": f"Bearer {self.service_key}"},
                )
        except (httpx.TimeoutException, httpx.HTTPError):
            # DB record already deleted; storage cleanup failure must not trigger 500
            pass

    async def create_signed_storage_url(
        self, bucket: str, storage_path: str, expires_in: int = 120
    ) -> str | None:
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    f"{self.base_url}/storage/v1/object/sign/{bucket}/{storage_path}",
                    json={"expiresIn": expires_in},
                    headers={
                        "apikey": self.service_key,
                        "Authorization": f"Bearer {self.service_key}",
                        "Content-Type": "application/json",
                    },
                )
        except (httpx.TimeoutException, httpx.HTTPError):
            return None
        if resp.status_code >= 400:
            return None
        data = resp.json() or {}
        signed_path = data.get("signedURL") or data.get("signedUrl")
        if not signed_path:
            return None
        if signed_path.startswith("http"):
            return signed_path
        prefix = "/storage/v1" if not signed_path.startswith("/storage/v1") else ""
        return f"{self.base_url}{prefix}{signed_path}"

    async def enqueue_existing_document(
        self, document_id: str, force_ocr: bool = False
    ) -> dict[str, Any]:
        docs = await self._rest("GET", "documents", params={"id": f"eq.{document_id}"})
        if not docs:
            raise RepositoryError("Document not found", 404, "NOT_FOUND")
        meta = dict(docs[0].get("extraction_metadata") or {})
        meta["forceOcr"] = force_ocr
        await self._rest(
            "PATCH",
            "documents",
            params={"id": f"eq.{document_id}"},
            json_body={"status": "queued", "error_message": None, "extraction_metadata": meta},
        )
        rows = await self._rest(
            "POST",
            "ingestion_jobs",
            json_body={"document_id": document_id, "status": "queued", "attempt_count": 0},
            prefer="return=representation",
        )
        return _camel_keys(rows[0]) or {}

    async def requeue_interrupted_jobs(self) -> int:
        rows = await self._rest(
            "PATCH",
            "ingestion_jobs",
            params={"status": "in.(extracting,ocr_processing,structuring)"},
            json_body={"status": "queued"},
            prefer="return=representation",
        )
        await self._rest(
            "PATCH",
            "documents",
            params={"status": "in.(extracting,ocr_processing,structuring)"},
            json_body={"status": "queued"},
        )
        return len(rows or [])

    async def claim_next_queued_job(self, worker_id: str) -> dict[str, Any] | None:
        jobs = await self._rest(
            "GET",
            "ingestion_jobs",
            params={"status": "eq.queued", "order": "created_at.asc", "limit": "1"},
        )
        if not jobs:
            return None
        job = jobs[0]
        now = _now_iso()
        claimed = await self._rest(
            "PATCH",
            "ingestion_jobs",
            params={"id": f"eq.{job['id']}", "status": "eq.queued"},
            json_body={
                "status": "extracting",
                "attempt_count": (job.get("attempt_count") or 0) + 1,
                "started_at": now,
                "worker_id": worker_id,
                "error_detail": None,
            },
            prefer="return=representation",
        )
        if not claimed:
            return None
        await self._rest(
            "PATCH",
            "documents",
            params={"id": f"eq.{job['document_id']}"},
            json_body={"status": "extracting", "error_message": None},
        )
        return _camel_keys(claimed[0])

    async def update_document_and_job_status(
        self,
        document_id: str,
        job_id: str,
        status: str,
        *,
        error_message: str | None = None,
        page_count: int | None = None,
        ocr_used: bool | None = None,
        extraction_metadata: dict[str, Any] | None = None,
        finished: bool = False,
    ) -> None:
        now = _now_iso()
        doc_patch: dict[str, Any] = {"status": status, "error_message": error_message}
        if page_count is not None:
            doc_patch["page_count"] = page_count
        if ocr_used is not None:
            doc_patch["ocr_used"] = ocr_used
        if extraction_metadata is not None:
            doc_patch["extraction_metadata"] = extraction_metadata
        if finished and status != "failed":
            doc_patch["processed_at"] = now

        await self._rest("PATCH", "documents", params={"id": f"eq.{document_id}"}, json_body=doc_patch)
        job_patch: dict[str, Any] = {"status": status, "error_detail": error_message}
        if finished:
            job_patch["finished_at"] = now
        await self._rest("PATCH", "ingestion_jobs", params={"id": f"eq.{job_id}"}, json_body=job_patch)

    async def replace_document_pages(
        self, document_id: str, pages: list[ExtractedPage]
    ) -> None:
        await self._rest("DELETE", "document_pages", params={"document_id": f"eq.{document_id}"})
        if pages:
            await self._rest(
                "POST",
                "document_pages",
                json_body=[
                    {
                        "document_id": document_id,
                        "page_number": p.page_number,
                        "unit_label": p.unit_label,
                        "heading": p.heading,
                        "extracted_text": p.extracted_text,
                        "extraction_method": p.extraction_method,
                        "ocr_confidence": p.ocr_confidence,
                    }
                    for p in pages
                ],
            )

    async def replace_document_chunks(
        self,
        document: dict[str, Any],
        chunks: list[TextChunk],
        embeddings: list[list[float] | None],
    ) -> None:
        await self._rest("DELETE", "document_chunks", params={"document_id": f"eq.{document['id']}"})
        if chunks:
            await self._rest(
                "POST",
                "document_chunks",
                json_body=[
                    {
                        "document_id": document["id"],
                        "institution_id": document["institutionId"],
                        "course_id": document["courseId"],
                        "topic_id": document.get("topicId"),
                        "scope": document["scope"],
                        "owner_user_id": document["uploadedBy"]
                        if document["scope"] == "student_supplementary"
                        else None,
                        "page_number": c.page_number,
                        "unit_label": c.unit_label,
                        "chunk_index": c.chunk_index,
                        "content": c.content,
                        "token_count": c.token_count,
                        "embedding": vec,
                        "metadata": {"heading": c.heading, "unitLabel": c.unit_label},
                    }
                    for c, vec in zip(chunks, embeddings, strict=False)
                ],
            )

    async def upsert_curriculum_draft(
        self,
        document: dict[str, Any],
        job_id: str,
        ai_provider: str,
        ai_model: str,
        is_fallback: bool,
        payload: CurriculumDraftPayload,
        actor_id: str,
    ) -> dict[str, Any]:
        rows = await self._rest(
            "POST",
            "curriculum_drafts",
            params={"on_conflict": "document_id"},
            json_body={
                "institution_id": document["institutionId"],
                "course_id": document["courseId"],
                "document_id": document["id"],
                "job_id": job_id,
                "status": "needs_review",
                "ai_provider": ai_provider,
                "ai_model": ai_model,
                "is_fallback": is_fallback,
                "structured_payload": payload.model_dump(by_alias=True),
            },
            prefer="resolution=merge-duplicates,return=representation",
        )
        draft = rows[0]
        await self._rest(
            "POST",
            "curriculum_review_events",
            json_body={
                "draft_id": draft["id"],
                "course_id": document["courseId"],
                "actor_id": actor_id,
                "action": "generated",
                "notes": f"Generated by {ai_provider}/{ai_model}",
            },
        )
        return _camel_keys(draft) or {}

    async def get_draft(self, draft_id: str) -> dict[str, Any] | None:
        rows = await self._rest("GET", "curriculum_drafts", params={"id": f"eq.{draft_id}"})
        return _camel_keys(rows[0]) if rows else None

    async def update_draft_edits(
        self,
        draft_id: str,
        edited_payload: CurriculumDraftPayload,
        review_notes: str | None,
        actor_id: str,
    ) -> dict[str, Any]:
        now = _now_iso()
        edited_dict = edited_payload.model_dump(by_alias=True)
        rows = await self._rest(
            "PATCH",
            "curriculum_drafts",
            params={"id": f"eq.{draft_id}"},
            json_body={
                "edited_payload": edited_dict,
                "review_notes": review_notes,
                "reviewed_by": actor_id,
                "reviewed_at": now,
            },
            prefer="return=representation",
        )
        if not rows:
            raise RepositoryError("Curriculum draft not found", 404, "NOT_FOUND")
        draft = rows[0]
        await self._rest(
            "POST",
            "curriculum_review_events",
            json_body={
                "draft_id": draft_id,
                "course_id": draft["course_id"],
                "actor_id": actor_id,
                "action": "edited",
                "notes": review_notes,
                "snapshot": edited_dict,
            },
        )
        return _camel_keys(draft) or {}

    async def set_draft_review_decision(
        self,
        draft_id: str,
        status: str,
        action: str,
        notes: str | None,
        actor_id: str,
    ) -> dict[str, Any]:
        now = _now_iso()
        rows = await self._rest(
            "PATCH",
            "curriculum_drafts",
            params={"id": f"eq.{draft_id}"},
            json_body={
                "status": status,
                "review_notes": notes,
                "reviewed_by": actor_id,
                "reviewed_at": now,
            },
            prefer="return=representation",
        )
        if not rows:
            raise RepositoryError("Curriculum draft not found", 404, "NOT_FOUND")
        draft = rows[0]
        await self._rest(
            "POST",
            "curriculum_review_events",
            json_body={
                "draft_id": draft_id,
                "course_id": draft["course_id"],
                "actor_id": actor_id,
                "action": action,
                "notes": notes,
            },
        )
        return _camel_keys(draft) or {}

    async def publish_draft(
        self, draft_id: str, actor_id: str, notes: str | None
    ) -> dict[str, Any]:
        now = _now_iso()
        rows = await self._rest("GET", "curriculum_drafts", params={"id": f"eq.{draft_id}"})
        if not rows:
            raise RepositoryError("Curriculum draft not found", 404, "NOT_FOUND")
        draft = rows[0]
        raw_payload = draft.get("edited_payload") or draft["structured_payload"]
        payload = CurriculumDraftPayload.model_validate(raw_payload)
        course_id = draft["course_id"]
        doc_id = draft["document_id"]

        await self._rest("DELETE", "learning_objectives", params={"source_document_id": f"eq.{doc_id}"})
        await self._rest("DELETE", "topics", params={"source_document_id": f"eq.{doc_id}"})
        await self._rest("DELETE", "chapters", params={"source_document_id": f"eq.{doc_id}"})
        await self._rest("DELETE", "subjects", params={"source_document_id": f"eq.{doc_id}"})

        topic_title_to_id: dict[str, str] = {}
        for s_idx, subj in enumerate(payload.subjects):
            s_rows = await self._rest(
                "POST",
                "subjects",
                json_body={
                    "course_id": course_id,
                    "title": subj.title,
                    "description": subj.description,
                    "sort_order": s_idx,
                    "review_status": "published",
                    "source_document_id": doc_id,
                    "source_pages": subj.source_pages,
                },
                prefer="return=representation",
            )
            subj_id = s_rows[0]["id"]
            for c_idx, ch in enumerate(subj.chapters):
                c_rows = await self._rest(
                    "POST",
                    "chapters",
                    json_body={
                        "subject_id": subj_id,
                        "course_id": course_id,
                        "title": ch.title,
                        "description": ch.description,
                        "sort_order": c_idx,
                        "review_status": "published",
                        "source_document_id": doc_id,
                        "source_pages": ch.source_pages,
                    },
                    prefer="return=representation",
                )
                ch_id = c_rows[0]["id"]
                for t_idx, topic in enumerate(ch.topics):
                    t_rows = await self._rest(
                        "POST",
                        "topics",
                        json_body={
                            "subject_id": subj_id,
                            "chapter_id": ch_id,
                            "course_id": course_id,
                            "title": topic.title,
                            "summary": topic.summary,
                            "sort_order": t_idx,
                            "estimated_minutes": topic.estimated_minutes,
                            "review_status": "published",
                            "source_document_id": doc_id,
                            "source_pages": topic.source_pages,
                        },
                        prefer="return=representation",
                    )
                    t_id = t_rows[0]["id"]
                    topic_title_to_id[topic.title.strip().lower()] = t_id
                    if topic.learning_objectives:
                        await self._rest(
                            "POST",
                            "learning_objectives",
                            json_body=[
                                {
                                    "topic_id": t_id,
                                    "course_id": course_id,
                                    "code": obj.code,
                                    "statement": obj.statement,
                                    "bloom_level": obj.bloom_level,
                                    "key_concepts": obj.key_concepts,
                                    "common_misconceptions": obj.common_misconceptions,
                                    "sort_order": o_idx,
                                    "review_status": "published",
                                    "source_document_id": doc_id,
                                    "source_pages": obj.source_pages,
                                }
                                for o_idx, obj in enumerate(topic.learning_objectives)
                            ],
                        )

        for prereq in payload.prerequisites:
            t_id = topic_title_to_id.get(prereq.topic_title.strip().lower())
            p_id = topic_title_to_id.get(prereq.prerequisite_topic_title.strip().lower())
            if t_id and p_id and t_id != p_id:
                await self._rest(
                    "POST",
                    "topic_prerequisites",
                    params={"on_conflict": "topic_id,prerequisite_topic_id"},
                    json_body={"topic_id": t_id, "prerequisite_topic_id": p_id, "rationale": prereq.rationale},
                    prefer="resolution=ignore-duplicates",
                )

        await self._rest(
            "PATCH",
            "courses",
            params={"id": f"eq.{course_id}"},
            json_body={"status": "published", "published_at": now},
        )
        await self._rest(
            "PATCH",
            "documents",
            params={"id": f"eq.{doc_id}"},
            json_body={"status": "published", "published_at": now},
        )
        pub_rows = await self._rest(
            "PATCH",
            "curriculum_drafts",
            params={"id": f"eq.{draft_id}"},
            json_body={"status": "published", "reviewed_by": actor_id, "published_at": now},
            prefer="return=representation",
        )
        await self._rest(
            "POST",
            "curriculum_review_events",
            json_body={
                "draft_id": draft_id,
                "course_id": course_id,
                "actor_id": actor_id,
                "action": "published",
                "notes": notes,
            },
        )
        return _camel_keys(pub_rows[0]) or {}


def create_repository(settings: Settings) -> AreteRepository:
    if settings.supabase_configured:
        return SupabaseRepository(settings)
    if settings.local_dev_fallback_active:
        data_dir = os.path.abspath(settings.dev_local_data_dir)
        return LocalDevRepository(data_dir)
    raise RepositoryError(
        "Database repository unavailable: configure SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY or enable DEV_LOCAL_FALLBACK in development.",
        status_code=503,
        code="DATABASE_UNCONFIGURED",
    )
