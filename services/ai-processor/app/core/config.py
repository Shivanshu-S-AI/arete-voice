from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Server-side configuration for the Arete AI & Document Processor."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    service_name: str = "arete-ai-processor"
    version: str = "0.2.0"
    ai_processor_host: str = "0.0.0.0"
    ai_processor_port: int = 8000
    ai_processor_env: str = "development"
    ai_processor_allowed_origins: str = (
        "http://localhost:3000,http://127.0.0.1:3000,http://localhost:8081,http://127.0.0.1:8081,http://10.0.2.2:8081"
    )
    ai_processor_cors_allow_any_origin: bool = True

    # Supabase server-side configuration
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    supabase_jwt_secret: str = ""
    database_url: str = ""

    # Sarvam speech APIs
    sarvam_api_key: str = ""
    sarvam_base_url: str = "https://api.sarvam.ai"
    sarvam_stt_model: str = "saaras:v4"
    sarvam_tts_model: str = "bulbul:v4-flash"
    sarvam_tts_speaker: str = "kavya_hi_conversational"
    sarvam_timeout_seconds: float = Field(default=25.0, ge=2.0, le=120.0)
    voice_sync_stt_max_seconds: int = Field(default=30, ge=5, le=60)
    voice_default_max_turns: int = Field(default=10, ge=2, le=30)

    # LLM & Embedding providers
    llm_provider: str = "dev_fallback"
    llm_api_key: str = ""
    llm_model: str = "gpt-4o-mini"
    llm_base_url: str = ""
    llm_timeout_seconds: float = Field(default=30.0, ge=1.0, le=180.0)

    embedding_provider: str = "dev_fallback"
    embedding_api_key: str = ""
    embedding_model: str = "text-embedding-3-small"
    embedding_dimensions: int = Field(default=1536, ge=128, le=4096)

    # OCR / Upload limits
    ocr_engine: str = "tesseract"
    max_upload_mb: int = Field(default=50, ge=1, le=200)

    # Privacy & analytics controls
    analytics_min_cohort_size: int = Field(default=5, ge=5, le=50)

    # Local dev persistence fallback when Supabase is not yet configured in development
    dev_auth_fallback: bool = False
    dev_local_fallback: bool = True
    dev_local_data_dir: str = ".dev-data"
    dev_jwt_secret: str = "arete-local-dev-jwt-secret-only-for-development"

    @property
    def allowed_origins_list(self) -> list[str]:
        return [o.strip() for o in self.ai_processor_allowed_origins.split(",") if o.strip()]

    @property
    def supabase_configured(self) -> bool:
        return bool(
            self.supabase_url
            and "your-project-ref.supabase.co" not in self.supabase_url
            and self.supabase_anon_key
            and "your-supabase-anon-key" not in self.supabase_anon_key
            and self.supabase_service_role_key
            and "your-supabase-service-role-key" not in self.supabase_service_role_key
        )

    @property
    def local_dev_fallback_active(self) -> bool:
        return (
            self.ai_processor_env == "development"
            and not self.supabase_configured
            and self.dev_local_fallback
        )

    @property
    def sarvam_configured(self) -> bool:
        return bool(self.sarvam_api_key)

    @property
    def llm_configured(self) -> bool:
        return self.llm_provider != "dev_fallback" and bool(self.llm_api_key)

    @property
    def embedding_configured(self) -> bool:
        return self.embedding_provider != "dev_fallback" and bool(self.embedding_api_key)


@lru_cache
def get_settings() -> Settings:
    return Settings()
