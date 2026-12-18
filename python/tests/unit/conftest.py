"""Shared fixtures for the Python unit tests.

The environment below is set before any application module is imported, so tests
never depend on a developer's .env, and the dummy keys mean an un-stubbed LLM call
fails instead of reaching Groq.
"""
import os
import threading
import time

TEST_INTERNAL_TOKEN = "t" * 48

os.environ["INTERNAL_API_TOKEN"] = TEST_INTERNAL_TOKEN
os.environ["GROQ_API_KEY"] = "test-dummy-key"
os.environ["API_KEY"] = "test-dummy-key"
os.environ["DATABASE_URL"] = "postgresql://test:test@127.0.0.1:1/test"
os.environ["TOKEN_ENCRYPTION_KEY"] = "00" * 32

import pandas as pd  # noqa: E402
import pytest  # noqa: E402

from assistant import nodes  # noqa: E402
from services.chatbot_service import chatbot  # noqa: E402


class FakeChain:
    """Stands in for a response chain: records the prompt and answers predictably."""

    def __init__(self, name, stub):
        self.name = name
        self.stub = stub

    def invoke(self, payload):
        if self.stub.delay:
            time.sleep(self.stub.delay)

        if self.stub.error is not None:
            raise self.stub.error

        with self.stub.lock:
            self.stub.prompts.append({"chain": self.name, **payload})

        return f"[{self.name}] answer to: {payload['query']}"


class LLMStub:
    """
    Replaces every LLM call in the chat graph.

    Intent is decided from the query's first word: "budget…" -> budget,
    "hi…"/"and…" -> general, anything else -> expenses.
    """

    def __init__(self):
        self.prompts = []
        self.lock = threading.Lock()
        self.delay = 0.0
        self.error = None

    @staticmethod
    def classify(query):
        q = query.lower()

        if q.startswith("budget"):
            return "budget"

        if q.startswith("hi") or q.startswith("and"):
            return "general"

        return "expenses"

    @property
    def last_prompt(self):
        return self.prompts[-1]


@pytest.fixture(autouse=True)
def llm_stub(monkeypatch):
    stub = LLMStub()

    monkeypatch.setattr(nodes, "extract_action", stub.classify)
    monkeypatch.setattr(nodes, "extract_merchant_date", lambda query: (None, None, None))
    monkeypatch.setattr(nodes, "handle_add_expense", lambda query: False)
    monkeypatch.setattr(
        chatbot,
        "response_chains",
        {
            "expenses": FakeChain("expenses", stub),
            "budget": FakeChain("budget", stub),
        },
    )

    return stub


@pytest.fixture
def auth_headers():
    return {"X-Internal-Token": TEST_INTERNAL_TOKEN}


@pytest.fixture
def client():
    from fastapi.testclient import TestClient

    from app import app

    return TestClient(app)


@pytest.fixture
def transactions():
    """Transactions as Express sends them (Prisma rows serialised to JSON)."""
    return [
        {
            "id": "t1",
            "debited": True,
            "upiId": "shop@upi",
            "merchant": "Shop",
            "amount": 120,
            "transactionDate": "2026-12-10T00:00:00.000Z",
            "category": "DINING",
        }
    ]


@pytest.fixture
def expense_df():
    """The pandas table the chat graph works on, as built by api/chat.py."""
    return pd.DataFrame(
        {
            "Status": ["DEBITED", "CREDITED"],
            "Id": ["t1", "t2"],
            "UPI_id": ["a@upi", "b@upi"],
            "Name": ["Shop", "Friend"],
            "Balance": [0, 0],
            "Transaction_Amount": [120.0, 50.0],
            "Date": [pd.Timestamp.today().strftime("%d-%b-%Y")] * 2,
            "Category": ["Food", "Uncategorized"],
        }
    )
