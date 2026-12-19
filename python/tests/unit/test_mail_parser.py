"""Karnataka Bank alert parsing. All account numbers, names and IDs are made up."""
import base64

import pytest

from mail.aggregator import TransactionAggregator
from mail.parser import MAX_PAYEE_LENGTH, parse_email, parse_payee_name, parse_upi_token

# Same layout, punctuation and spacing as a real alert; every value is fake.
ALERT = """Dear Sir/Madam,

Your Account x000000x has been {kind} for Rs.{amount} UPI:111122223333:testshop9@ptys({name}-clear Balance is Rs.1000.
If this Transaction is not initiated by you,Kindly contact our Customer Care Centre -18000000000 immediately.

Yours faithfully,
Karnataka Bank,
CCC, Bangalore.
"""


def _encode(text):
    return base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")


def gmail_message(body, mime_type="text/plain", date="Thu, 10 Dec 2026 10:15:00 +0530"):
    """A Gmail API `messages.get(format=full)` response with one body part."""
    return {
        "id": "msg-1",
        "threadId": "thread-1",
        "snippet": "",
        "internalDate": "1797000000000",
        "payload": {
            "mimeType": "multipart/alternative",
            "headers": [
                {"name": "Subject", "value": "Transaction alert"},
                {"name": "From", "value": "alerts@bank.example"},
                {"name": "Date", "value": date},
            ],
            "parts": [{"mimeType": mime_type, "body": {"data": _encode(body)}}],
        },
    }


def alert(kind="DEBITED", amount="125.00", name="ASHA VERMA"):
    return ALERT.format(kind=kind, amount=amount, name=name)


# --- whole emails -----------------------------------------------------------------


def test_debit_alert_gives_the_payee_name_and_existing_fields():
    txn = parse_email(gmail_message(alert()))

    assert txn.merchant == "ASHA VERMA"
    assert txn.debited is True
    assert txn.amount == 125.0
    assert txn.upi_reference == "111122223333"
    assert txn.upi_id == "TESTSHOP9@PTYS"
    assert txn.date == "10-Dec-2026"


def test_credit_alert_gives_the_payer_name():
    txn = parse_email(gmail_message(alert(kind="CREDITED", amount="2,500.50", name="RAVI KUMAR")))

    assert txn.merchant == "RAVI KUMAR"
    assert txn.debited is False
    assert txn.amount == 2500.5


def test_name_cut_off_by_the_bank_is_kept_as_written():
    assert parse_email(gmail_message(alert(name="ASHA VERMAJ"))).merchant == "ASHA VERMAJ"


def test_html_alert_works_the_same():
    html = "<html><body><p>" + alert().replace("\n", "<br>") + "</p></body></html>"

    txn = parse_email(gmail_message(html, mime_type="text/html"))

    assert txn.merchant == "ASHA VERMA"
    assert txn.upi_reference == "111122223333"


def test_alert_without_a_name_still_parses():
    body = "Your Account x000000x has been DEBITED for Rs.40.00 UPI:111122223333:testshop9@ptys-clear Balance is Rs.1000."

    txn = parse_email(gmail_message(body))

    assert txn is not None
    assert txn.merchant is None
    assert txn.upi_id == "TESTSHOP9@PTYS"
    assert txn.amount == 40.0


def test_non_transaction_email_is_ignored():
    assert parse_email(gmail_message("Your statement for November is ready.")) is None


# --- the name itself --------------------------------------------------------------


@pytest.mark.parametrize(
    "line, expected",
    [
        ("UPI:1:a@ybl(ASHA VERMA-clear Balance is Rs.1.", "ASHA VERMA"),
        ("UPI:1:a@ybl(SINGLE)", "SINGLE"),
        ("UPI:1:a@ybl(  MR  A-B  STORES -clear Balance", "MR A-B STORES"),
        ("upi:1:a@ybl(lower case-clear balance", "lower case"),
        ("UPI:1:a@ybl(ZEPTO MARKETPLACE PRIV)", "ZEPTO MARKETPLACE PRIV"),
    ],
)
def test_name_is_read_between_the_bracket_and_the_end_marker(line, expected):
    assert parse_payee_name(line) == expected


@pytest.mark.parametrize(
    "line",
    [
        "UPI:1:a@ybl-clear Balance is Rs.1.",       # no bracket: no name
        "UPI:1:a@ybl(NO END MARKER Balance is Rs.1",  # unknown layout: don't guess
        "UPI:1:a@ybl(12345-clear Balance",          # digits only
        "UPI:1:a@ybl(other@okaxis-clear Balance",   # a UPI ID, not a name
        "UPI:1:a@ybl(   -clear Balance",            # blank
        "DEBITED for Rs.5 (NOT A UPI LINE)",
    ],
)
def test_anything_that_is_not_clearly_a_name_gives_none(line):
    assert parse_payee_name(line) is None


def test_very_long_names_are_capped():
    name = "A" * (MAX_PAYEE_LENGTH + 50)

    assert parse_payee_name(f"UPI:1:a@ybl({name}-clear Balance") == "A" * MAX_PAYEE_LENGTH


# --- what Express receives --------------------------------------------------------


def test_summary_sent_to_express_includes_the_name():
    aggregator = TransactionAggregator()
    aggregator.add(parse_email(gmail_message(alert())))
    aggregator.add(parse_email(gmail_message(
        "Your Account x000000x has been DEBITED for Rs.40.00 UPI:999988887777:testshop9@ptys-clear Balance is Rs.960."
    )))

    rows = aggregator.summary()["Transactions"]

    assert [row["MERCHANT"] for row in rows] == ["ASHA VERMA", None]
    assert set(rows[0]) == {"COST", "UPI_ID", "UPI_REFERENCE", "MERCHANT", "DEBITED", "date"}


# --- UPI IDs ----------------------------------------------------------------------


@pytest.mark.parametrize(
    "token, upi_id",
    [
        ("UPI:111:rahul-k@okaxis(ASHA", "RAHUL-K@OKAXIS"),       # hyphen inside the ID is kept
        ("UPI:111:a.b_c-d@okhdfcbank-clear", "A.B_C-D@OKHDFCBANK"),
        ("UPI:111:shop9@ptys(ASHA", "SHOP9@PTYS"),               # unchanged
        ("UPI:111:shop9@ptys-clear", "SHOP9@PTYS"),              # the "-clear" marker is still dropped
        ("UPI:111:9876543210@ybl(X", "9876543210@YBL"),
    ],
)
def test_upi_id_ends_at_the_bank_handle(token, upi_id):
    assert parse_upi_token(token) == ("111", upi_id)


def test_hyphenated_upi_id_in_a_whole_alert():
    body = ALERT.format(kind="DEBITED", amount="99.00", name="RAHUL K").replace("testshop9@ptys", "rahul-k@okaxis")

    txn = parse_email(gmail_message(body))

    assert txn.upi_id == "RAHUL-K@OKAXIS"
    assert txn.merchant == "RAHUL K"


def test_token_without_a_handle_keeps_the_old_rule():
    assert parse_upi_token("UPI:111:noat-thing") == ("111", "NOAT")
