"""Size limits on /chat, behind the ones Express enforces."""
import pytest

from api.chat import MAX_HISTORY_ITEMS, MAX_QUERY_LENGTH


def _post(client, auth_headers, **body):
    return client.post("/chat", json={"query": "hi", "transactions": [], **body}, headers=auth_headers)


def test_query_at_the_limit_is_accepted(client, auth_headers):
    assert _post(client, auth_headers, query="a" * MAX_QUERY_LENGTH).status_code == 200


@pytest.mark.parametrize("query", ["", "a" * (MAX_QUERY_LENGTH + 1)])
def test_empty_or_oversized_query_is_rejected(client, auth_headers, llm_stub, query):
    response = _post(client, auth_headers, query=query)

    assert response.status_code == 422
    assert llm_stub.prompts == [], "rejected before any LLM call"


def test_history_at_the_limit_is_accepted(client, auth_headers):
    history = [{"query": "q", "response": "r"}] * MAX_HISTORY_ITEMS

    assert _post(client, auth_headers, history=history).status_code == 200


def test_too_much_history_is_rejected(client, auth_headers):
    history = [{"query": "q", "response": "r"}] * (MAX_HISTORY_ITEMS + 1)

    assert _post(client, auth_headers, history=history).status_code == 422


def test_oversized_history_turn_is_rejected(client, auth_headers):
    history = [{"query": "a" * (MAX_QUERY_LENGTH + 1), "response": "r"}]

    assert _post(client, auth_headers, history=history).status_code == 422


def test_express_maximum_fits_comfortably():
    # Express refuses queries over 1000 characters; Python must never be the
    # one to reject a query Express accepted.
    assert MAX_QUERY_LENGTH >= 1000
