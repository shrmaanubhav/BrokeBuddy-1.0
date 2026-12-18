"""/chat request handling: payload compatibility, error mapping and request-id logging."""
import logging

import groq
import httpx
import pytest

from assistant.llm import LLM_MAX_RETRIES, LLM_TIMEOUT_SECONDS, llm, llm2

_REQ = httpx.Request("POST", "https://api.groq.com")


def test_current_express_payload_without_history_is_accepted(client, auth_headers, transactions):
    response = client.post(
        "/chat",
        json={"query": "how much did I spend", "transactions": transactions, "budgets": []},
        headers=auth_headers,
    )

    assert response.status_code == 200


def test_history_is_passed_to_the_prompt(client, auth_headers, transactions, llm_stub):
    response = client.post(
        "/chat",
        json={
            "query": "how much",
            "transactions": transactions,
            "history": [{"query": "x", "response": "y", "action": "expenses"}],
        },
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert llm_stub.last_prompt["history"] == "User: x\nAssistant: y"


def test_malformed_history_is_rejected(client, auth_headers):
    response = client.post("/chat", json={"query": "how much", "history": [{"query": "x"}]}, headers=auth_headers)

    assert response.status_code == 422


def test_user_with_no_transactions_can_chat(client, auth_headers):
    response = client.post("/chat", json={"query": "how much did I spend", "transactions": []}, headers=auth_headers)

    assert response.status_code == 200


def test_malformed_transactions_return_assistant_error(client, auth_headers):
    response = client.post(
        "/chat",
        json={"query": "spend", "transactions": [{"unexpected": 1}]},
        headers=auth_headers,
    )

    assert response.status_code == 500
    assert response.json() == {"error": "ASSISTANT_ERROR"}


@pytest.mark.parametrize(
    "error, status, code",
    [
        (groq.RateLimitError("slow down", response=httpx.Response(429, request=_REQ), body=None), 503, "LLM_UNAVAILABLE"),
        (groq.APITimeoutError(request=_REQ), 503, "LLM_UNAVAILABLE"),
        (groq.APIConnectionError(request=_REQ), 503, "LLM_UNAVAILABLE"),
        (groq.InternalServerError("boom", response=httpx.Response(500, request=_REQ), body=None), 503, "LLM_UNAVAILABLE"),
        (ValueError("could not parse model output"), 500, "ASSISTANT_ERROR"),
    ],
    ids=["rate-limit", "timeout", "connection", "provider-500", "other-error"],
)
def test_failures_map_to_status_and_are_logged_with_request_id(
    client, auth_headers, transactions, llm_stub, caplog, error, status, code
):
    llm_stub.error = error

    with caplog.at_level(logging.INFO, logger="brokebuddy.chat"):
        response = client.post(
            "/chat",
            json={"query": "spend", "transactions": transactions},
            headers={**auth_headers, "X-Request-ID": "req-42"},
        )

    assert response.status_code == status
    assert response.json() == {"error": code}
    assert any("request_id=req-42" in record.getMessage() for record in caplog.records)


def test_llm_clients_have_a_timeout_and_one_retry():
    for model in (llm, llm2):
        assert model.request_timeout == LLM_TIMEOUT_SECONDS == 15
        assert model.max_retries == LLM_MAX_RETRIES == 1
