from pathlib import Path

import jwt
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app

TEST_JWT_SECRET = "test-super-secret-jwt-key-with-sufficient-length"


def _make_client(tmp_path: Path) -> TestClient:
    test_settings = Settings(
        supabase_jwt_secret=TEST_JWT_SECRET,
        supabase_url="https://example.supabase.co",
        supabase_anon_key="test-anon",
        supabase_service_role_key="test-service",
        dev_local_data_dir=str(tmp_path),
    )
    app = create_app(test_settings)
    return TestClient(app)


def _sign_token(sub: str, role: str, institution_id: str = "inst-1") -> str:
    return jwt.encode(
        {
            "sub": sub,
            "email": f"{role}@arete.edu",
            "app_metadata": {"role": role, "institution_id": institution_id},
        },
        TEST_JWT_SECRET,
        algorithm="HS256",
    )


def test_health_endpoint_returns_capabilities_without_secrets(tmp_path: Path) -> None:
    client = _make_client(tmp_path)
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["data"]["service"] == "arete-ai-processor"
    assert body["data"]["phase"] == "phase-6"
    assert body["data"]["capabilities"]["pymupdfAvailable"] is True
    assert body["data"]["capabilities"]["docxAvailable"] is True
    assert body["data"]["capabilities"]["pptxAvailable"] is True
    assert "sarvamApiKey" not in body["data"]["capabilities"]


def test_auth_me_requires_bearer_token(tmp_path: Path) -> None:
    client = _make_client(tmp_path)
    res = client.get("/api/v1/auth/me")
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "UNAUTHORIZED"


def test_auth_me_decodes_valid_supabase_jwt(tmp_path: Path) -> None:
    client = _make_client(tmp_path)
    token = _sign_token("user-123", "faculty", "inst-99")
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["userId"] == "user-123"
    assert data["role"] == "faculty"
    assert data["institutionId"] == "inst-99"


def test_voice_session_enforces_student_role(tmp_path: Path) -> None:
    test_settings = Settings(
        supabase_jwt_secret=TEST_JWT_SECRET,
        supabase_url="",
        supabase_anon_key="",
        supabase_service_role_key="",
        dev_local_fallback=True,
        dev_local_data_dir=str(tmp_path),
    )
    client = TestClient(create_app(test_settings))
    faculty_token = _sign_token("fac-1", "faculty")
    student_token = _sign_token("stu-1", "student")

    payload = {
        "courseId": "course-1",
        "topicId": "topic-1",
        "languageMode": "hi-en",
        "modality": "voice",
    }

    res_faculty = client.post(
        "/api/v1/voice/sessions",
        json=payload,
        headers={"Authorization": f"Bearer {faculty_token}"},
    )
    assert res_faculty.status_code == 403

    res_student = client.post(
        "/api/v1/voice/sessions",
        json=payload,
        headers={"Authorization": f"Bearer {student_token}"},
    )
    # Unenrolled student must be denied with 403 rather than returning 501 stub
    assert res_student.status_code == 403


def test_cors_allows_local_web_and_mobile_origins(tmp_path: Path) -> None:
    client = _make_client(tmp_path)
    for origin in ("http://127.0.0.1:3000", "http://localhost:8081", "http://127.0.0.1:8081"):
        res = client.options(
            "/api/v1/health",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "GET",
            },
        )
        assert res.status_code == 200
        assert res.headers.get("access-control-allow-origin") == origin
