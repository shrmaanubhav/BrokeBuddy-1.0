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


def _model_config_in_child(**env_overrides):
    """Import assistant.llm in a fresh process with the given env; return its model settings."""
    child_env = {**os.environ, "GROQ_API_KEY": "test-dummy-key", **env_overrides}
    code = (
        "import json; from assistant import llm; "
        "print(json.dumps([llm.llm.model_name, llm.llm2.model_name, llm.llm.reasoning_effort, llm.llm2.reasoning_effort]))"
    )
    result = subprocess.run(
        [sys.executable, "-c", code], cwd=PYTHON_ROOT, env=child_env, capture_output=True, text=True, timeout=60
    )
    assert result.returncode == 0, result.stderr
    import json

    return json.loads(result.stdout.strip().splitlines()[-1])


def test_default_models_are_ones_groq_still_serves():
    # Blank values (as in an unfilled .env line) mean "use the default".
    config = _model_config_in_child(GROQ_MODEL="", GROQ_FAST_MODEL="", GROQ_REASONING_EFFORT="")

    assert config == ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "low", "low"]
    assert "llama-3.3-70b-versatile" not in config


def test_models_can_be_changed_without_a_code_change():
    config = _model_config_in_child(GROQ_MODEL="some/new-model", GROQ_FAST_MODEL="some/fast-model", GROQ_REASONING_EFFORT="medium")

    assert config == ["some/new-model", "some/fast-model", "medium", "medium"]
