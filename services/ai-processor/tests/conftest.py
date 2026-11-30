from collections.abc import Iterator

import pytest

from app.core.config import Settings


@pytest.fixture(autouse=True, scope="session")
def _isolate_test_settings_from_dotenv() -> Iterator[None]:
    """Prevent developer `.env` API keys from leaking into mocked unit tests."""
    original_env_file = Settings.model_config.get("env_file")
    Settings.model_config["env_file"] = None
    try:
        yield
    finally:
        Settings.model_config["env_file"] = original_env_file
