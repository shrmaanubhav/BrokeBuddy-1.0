"""The pandas table built from Express's payload, and payee names in particular."""
from api.chat import EXPENSE_COLUMNS, build_expense_df
from assistant import nodes


def _tx(**overrides):
    tx = {
        "id": "t1",
        "debited": True,
        "upiId": "rahul.k@okaxis",
        "merchant": None,
        "amount": 500,
        "transactionDate": "2026-12-10T00:00:00.000Z",
        "category": "OTHER",
    }
    tx.update(overrides)
    return tx


def test_display_name_from_express_becomes_the_payee_name():
    df = build_expense_df([_tx(displayName="Rahul", merchant="RAHUL KUMAR")])

    assert df["Name"].tolist() == ["Rahul"]


def test_payload_without_display_name_falls_back_to_merchant():
    df = build_expense_df([_tx(merchant="Dominos")])

    assert df["Name"].tolist() == ["Dominos"]


def test_missing_display_name_value_falls_back_to_merchant():
    df = build_expense_df(
        [_tx(id="t1", displayName="Rahul"), _tx(id="t2", displayName=None, merchant="Dominos")]
    )

    assert df["Name"].tolist() == ["Rahul", "Dominos"]


def test_no_name_at_all_is_an_empty_string():
    df = build_expense_df([_tx(merchant=None)])

    assert df["Name"].tolist() == [""]


def test_table_has_the_expected_columns():
    df = build_expense_df([_tx(displayName="Rahul")])

    assert list(df.columns) == EXPENSE_COLUMNS


def test_merchant_question_counts_a_gmail_transaction_known_only_by_nickname(
    client, auth_headers, llm_stub, monkeypatch
):
    # Merchant extraction is stubbed to "Rahul"; the transaction has no merchant,
    # only the nickname resolved by Express.
    monkeypatch.setattr(nodes, "extract_merchant_date", lambda query: ("Rahul", None, None))
    today = "2026-12-10T00:00:00.000Z"

    response = client.post(
        "/chat",
        json={
            "query": "how much did I pay Rahul",
            "transactions": [
                _tx(id="t1", amount=500, displayName="Rahul", transactionDate=today),
                _tx(id="t2", amount=80, upiId="shop@ybl", displayName="shop@ybl", transactionDate=today),
            ],
        },
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert llm_stub.last_prompt["merchant"] == "Rahul"
    assert llm_stub.last_prompt["merchant_expense"] == 500
