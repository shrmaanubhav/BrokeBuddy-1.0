"""Payee names from a question are matched against the user's own payees only."""
import pandas as pd
import pytest

import utils.merchant
from assistant import nodes
from utils.merchant import match_merchant_name

PAYEES = [
    "Swiggy",
    "Zepto Market",
    "Rahul",
    "rahul.kumar@okhdfc",
    "Dominos",
    "priya.s@ybl",
    "Manoj Canteen BH",
    "Raheel Khan",
]


# --- match_merchant_name ---------------------------------------------------------


@pytest.mark.parametrize("extracted", [None, "", "   "])
def test_no_extracted_name_means_no_merchant(extracted):
    assert match_merchant_name(extracted, PAYEES) is None


def test_same_name_ignoring_case_returns_the_users_spelling():
    assert match_merchant_name("SWIGGY", PAYEES) == "Swiggy"


@pytest.mark.parametrize("extracted", ["zepto", "priya", "manoj canteen"])
def test_part_of_a_known_name_is_kept_as_typed(extracted):
    assert match_merchant_name(extracted, PAYEES) == extracted


@pytest.mark.parametrize("extracted, expected", [("swigy", "Swiggy"), ("dominoes", "Dominos")])
def test_close_typo_maps_to_the_known_name(extracted, expected):
    assert match_merchant_name(extracted, PAYEES) == expected


@pytest.mark.parametrize("extracted", ["amazon", "zomato", "ram", "uber", "netflix"])
def test_unrelated_names_are_never_mapped_to_another_payee(extracted):
    # The old partial-ratio rule mapped "amazon"/"zomato" to "Manoj Canteen BH"
    # and "ram" to "Rahul".
    assert match_merchant_name(extracted, PAYEES) == extracted


def test_ambiguous_typo_is_left_as_typed():
    # "rahel" is between "Rahul" and "Raheel Khan": don't guess.
    assert match_merchant_name("rahel", PAYEES) == "rahel"


def test_no_known_payees_keeps_the_name_as_typed():
    assert match_merchant_name("Swiggy", []) == "Swiggy"


def test_blank_and_missing_candidates_are_ignored():
    assert match_merchant_name("swigy", [None, "", "  ", "Swiggy"]) == "Swiggy"


def test_surrounding_spaces_are_trimmed():
    assert match_merchant_name("  zepto  ", PAYEES) == "zepto"


def test_sample_data_file_is_not_used(monkeypatch):
    def fail(*args, **kwargs):
        raise AssertionError("must not read a data file")

    monkeypatch.setattr(pd, "read_json", fail)

    assert match_merchant_name("swigy", PAYEES) == "Swiggy"
    assert not hasattr(utils.merchant, "make_merchant_list")
    assert not hasattr(utils.merchant, "merchant_list")


# --- through /chat ---------------------------------------------------------------

TODAY = pd.Timestamp.today(tz="UTC").strftime("%Y-%m-%dT00:00:00.000Z")


def _tx(tx_id, name, amount):
    return {
        "id": tx_id,
        "debited": True,
        "upiId": None,
        "merchant": None,
        "displayName": name,
        "amount": amount,
        "transactionDate": TODAY,
        "category": "OTHER",
    }


TRANSACTIONS = [
    _tx("t1", "Swiggy", 300),
    _tx("t2", "Rahul", 500),
    _tx("t3", "rahul.kumar@okhdfc", 200),
    _tx("t4", "Zepto Market", 80),
]


@pytest.fixture
def ask(client, auth_headers, llm_stub, monkeypatch):
    """Ask a merchant question; the LLM's name extraction returns `extracted`."""

    def _ask(extracted):
        monkeypatch.setattr(nodes, "extract_merchant_date", lambda query: (extracted, None, None))
        response = client.post(
            "/chat",
            json={"query": "how much did I pay them", "transactions": TRANSACTIONS},
            headers=auth_headers,
        )
        assert response.status_code == 200, response.text
        return llm_stub.last_prompt

    return _ask


def test_typo_counts_the_users_payee(ask):
    prompt = ask("swigy")

    assert prompt["merchant"] == "Swiggy"
    assert prompt["merchant_expense"] == 300


def test_unknown_payee_is_zero_not_the_overall_total(ask):
    prompt = ask("Amazon")

    assert prompt["merchant"] == "Amazon"
    assert prompt["merchant_expense"] == 0
    assert prompt["total_expenses"] == 1080  # still available, but not as Amazon's


def test_name_contained_in_several_payees_counts_all_of_them(ask):
    # Both "Rahul" and "rahul.kumar@okhdfc" contain "rahul". Asking which one
    # is meant is left to the Phase 2 agent.
    prompt = ask("rahul")

    assert prompt["merchant_expense"] == 700


@pytest.mark.parametrize("extracted", ["C++ Cafe", "Rahul (work)", "a.*", "[x"])
def test_regex_characters_in_a_name_are_literal(ask, extracted):
    prompt = ask(extracted)

    assert prompt["merchant_expense"] == 0


def test_no_payee_in_question_still_means_all_merchants(ask):
    prompt = ask(None)

    assert prompt["merchant"] == "all merchants"
    assert prompt["total_expenses"] == 1080
