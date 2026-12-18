"""The service only answers Express: shared-secret auth on every route but /health, no CORS."""
import os
import subprocess
import sys
from pathlib import Path

import pytest

PYTHON_DIR = Path(__file__).resolve().parents[2]
EXPENSE_BODY = {"userId": "u1", "email": "a@b.c", "date": "1-Dec-2026", "bankSenderEmail": "x@y.z"}


@pytest.mark.parametrize("token", ["", "too-short"], ids=["missing", "too-short"])
def test_service_refuses_to_start_without_a_proper_token(token):
    # An explicitly set (even empty) variable is never overridden by python/.env.
    env = {**os.environ, "INTERNAL_API_TOKEN": token}

    result = subprocess.run(
        [sys.executable, "-c", "import api.security"],
        cwd=PYTHON_DIR,
        env=env,
        capture_output=True,
        text=True,
    )

    assert result.returncode != 0
    assert "INTERNAL_API_TOKEN must be set" in result.stderr


def test_health_needs_no_token(client):
    assert client.get("/health").status_code == 200


@pytest.mark.parametrize(
    "headers",
    [{}, {"X-Internal-Token": "w" * 48}],
    ids=["no-token", "wrong-token"],
)
def test_chat_rejects_requests_without_the_right_token(client, headers, transactions):
    response = client.post("/chat", json={"query": "spend", "transactions": transactions}, headers=headers)

    assert response.status_code == 401


def test_chat_accepts_the_right_token(client, auth_headers, transactions):
    response = client.post("/chat", json={"query": "spend", "transactions": transactions}, headers=auth_headers)

    assert response.status_code == 200
    assert "response" in response.json()


def test_expense_rejects_requests_without_a_token(client, monkeypatch):
    import api.expense

    def must_not_run(**kwargs):
        raise AssertionError("Gmail must not be reached without a token")

    monkeypatch.setattr(api.expense, "get_transactions", must_not_run)

    assert client.post("/expense", json=EXPENSE_BODY).status_code == 401


def test_expense_with_token_passes_auth(client, auth_headers):
    # Empty body: auth passes, then request validation rejects it.
    assert client.post("/expense", json={}, headers=auth_headers).status_code == 422


def test_no_cors_approval_for_browsers(client):
    origin = {"Origin": "https://evil.example"}

    preflight = client.options("/chat", headers={**origin, "Access-Control-Request-Method": "POST"})
    normal = client.get("/health", headers=origin)

    assert "access-control-allow-origin" not in preflight.headers
    assert "access-control-allow-origin" not in normal.headers
