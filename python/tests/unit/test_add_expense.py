"""BUD must never claim to have saved an expense: nothing is saved from chat yet."""
import pytest

from assistant import expense, nodes
from assistant.expense import AddExpense, add_expense_reply


class FakeChain:
    def __init__(self, result):
        self.result = result

    def invoke(self, payload):
        return self.result


@pytest.mark.parametrize(
    "details, understood",
    [
        (AddExpense(amount=250, merchant="Dominos", date="18-Dec-2026"), "₹250.00 to Dominos on 18-Dec-2026"),
        (AddExpense(amount=1250.5, merchant=None, date=None), "₹1,250.50"),
        (AddExpense(amount=None, merchant="Uber", date=None), "to Uber"),
    ],
)
def test_reply_says_nothing_was_saved_and_repeats_the_details(details, understood):
    reply = add_expense_reply(details)

    assert "nothing has been saved" in reply
    assert "Expenses page" in reply
    assert f"I understood: {understood}." in reply


def test_reply_with_no_details_still_explains():
    reply = add_expense_reply(AddExpense(amount=None, merchant=None, date=None))

    assert "nothing has been saved" in reply
    assert "I understood" not in reply


@pytest.mark.parametrize("details", [
    AddExpense(amount=250, merchant="Dominos", date="18-Dec-2026"),
    AddExpense(amount=None, merchant=None, date=None),
])
def test_reply_never_claims_success(details):
    reply = add_expense_reply(details).lower()

    for claim in ("noted", "added", "recorded", "logged", "saved your", "i've saved", "done"):
        assert claim not in reply.replace("can't add", "").replace("nothing has been saved", "")


def test_not_an_add_request_gives_none(monkeypatch):
    monkeypatch.setattr(expense, "add_expense_check_chain", FakeChain(expense.Check(decision="no")))

    assert expense.handle_add_expense("how much did I spend") is None


def test_incomplete_add_request_is_still_recognised(monkeypatch):
    # Before: a request missing the date was treated as a spending question.
    monkeypatch.setattr(expense, "add_expense_check_chain", FakeChain(expense.Check(decision="yes")))
    monkeypatch.setattr(expense, "add_expense_chain", FakeChain(AddExpense(amount=200, merchant="lunch", date=None)))

    details = expense.handle_add_expense("add 200 for lunch")

    assert details is not None
    assert details.amount == 200
    assert details.date is None


def test_chat_reply_for_an_add_request(client, auth_headers, llm_stub, monkeypatch):
    monkeypatch.setattr(
        nodes, "handle_add_expense", lambda query: AddExpense(amount=250, merchant="Dominos", date="18-Dec-2026")
    )

    response = client.post(
        "/chat", json={"query": "add 250 at dominos today", "transactions": []}, headers=auth_headers
    )

    assert response.status_code == 200
    body = response.json()["response"]
    assert body.startswith("I can't add expenses from chat yet")
    assert "Noted" not in body
    assert llm_stub.prompts == [], "no spending answer is generated for an add request"


def test_spending_question_is_unaffected(client, auth_headers, llm_stub):
    response = client.post("/chat", json={"query": "how much did I spend", "transactions": []}, headers=auth_headers)

    assert response.status_code == 200
    assert response.json()["response"].startswith("[expenses] answer to:")
