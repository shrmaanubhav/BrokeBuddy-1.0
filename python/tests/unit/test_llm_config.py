"""Which environment variable supplies the Groq key."""
import logging
import os
import subprocess
import sys
from pathlib import Path

import pytest

from assistant import llm

PYTHON_ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def env(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("API_KEY", raising=False)
    return monkeypatch


def test_groq_api_key_is_used(env):
    env.setenv("GROQ_API_KEY", "groq-key")

    assert llm.groq_api_key() == "groq-key"


def test_groq_api_key_wins_over_the_old_name(env):
    env.setenv("GROQ_API_KEY", "groq-key")
    env.setenv("API_KEY", "old-key")

    assert llm.groq_api_key() == "groq-key"


def test_old_name_still_works_with_a_warning(env, caplog):
    env.setenv("API_KEY", "old-key")

    with caplog.at_level(logging.WARNING, logger="brokebuddy.llm"):
        assert llm.groq_api_key() == "old-key"

    assert "rename it to GROQ_API_KEY" in caplog.text
    assert "old-key" not in caplog.text, "the key itself is never logged"


def test_blank_groq_key_falls_back_to_the_old_name(env):
    env.setenv("GROQ_API_KEY", "")
    env.setenv("API_KEY", "old-key")

    assert llm.groq_api_key() == "old-key"


def test_no_key_is_a_clear_error(env):
    with pytest.raises(RuntimeError, match="GROQ_API_KEY must be set"):
        llm.groq_api_key()


def test_both_clients_use_the_configured_key():
    # conftest sets GROQ_API_KEY before import.
    assert llm.llm.groq_api_key.get_secret_value() == os.environ["GROQ_API_KEY"]
    assert llm.llm2.groq_api_key.get_secret_value() == os.environ["GROQ_API_KEY"]


def test_service_refuses_to_start_without_a_key():
    # Set to "" rather than removed, so a developer's .env can't fill them in.
    child_env = {
        **os.environ,
        "GROQ_API_KEY": "",
        "API_KEY": "",
        "INTERNAL_API_TOKEN": "t" * 48,
    }

    result = subprocess.run(
        [sys.executable, "-c", "import app"],
        cwd=PYTHON_ROOT,
        env=child_env,
        capture_output=True,
        text=True,
        timeout=60,
    )

    assert result.returncode != 0
    assert "GROQ_API_KEY must be set" in result.stderr
