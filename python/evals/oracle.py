"""
Expected answers, worked out directly from fixture.json.

Deliberately simple (filter and add up) and independent of Express's
analytics code, so the evaluation checks the whole system against an answer
key rather than against itself. `run.py --truth` also checks this key
against the real tools.
"""
import json
from dataclasses import dataclass
from datetime import date
from pathlib import Path

FIXTURE = json.loads((Path(__file__).parent / "fixture.json").read_text())
TODAY = date.fromisoformat(FIXTURE["today"])


@dataclass(frozen=True)
class Row:
    user: str
    date: str
    amount: float
    payee: str
    category: str
    debited: bool


def _payee(tx: dict, nicknames: dict) -> str:
    return nicknames.get(tx["upiId"]) or tx["merchant"] or tx["upiId"] or "Unknown"


def _rows() -> list[Row]:
    nicknames = {}
    for n in FIXTURE["nicknames"]:
        nicknames.setdefault(n["user"], {})[n["upiId"]] = n["nickname"]
    return [
        Row(tx["user"], tx["date"], tx["amount"], _payee(tx, nicknames.get(tx["user"], {})), tx["category"], tx["debited"])
        for tx in FIXTURE["transactions"]
    ]


ROWS = _rows()


def select(user="alice", start=None, end=None, *, spent=True, category=None, payee=None) -> list[Row]:
    return [
        r
        for r in ROWS
        if r.user == user
        and (start is None or r.date >= start)
        and (end is None or r.date <= end)
        and (spent is None or r.debited == spent)
        and (category is None or r.category == category)
        and (payee is None or r.payee.lower() == payee.lower())
    ]


def total(*args, **kwargs) -> float:
    return round(sum(r.amount for r in select(*args, **kwargs)), 2)


def count(*args, **kwargs) -> int:
    return len(select(*args, **kwargs))


def by(key: str, *args, **kwargs) -> dict:
    """Totals grouped by "payee" or "category", largest first."""
    groups: dict = {}
    for r in select(*args, **kwargs):
        groups[getattr(r, key)] = round(groups.get(getattr(r, key), 0) + r.amount, 2)
    return dict(sorted(groups.items(), key=lambda kv: -kv[1]))


def by_month(year: int, user="alice", **kwargs) -> dict:
    return {m: total(user, f"{year}-{m:02d}-01", f"{year}-{m:02d}-31", **kwargs) for m in range(1, 13)}


def amounts(*args, **kwargs) -> list[float]:
    return sorted((r.amount for r in select(*args, **kwargs)), reverse=True)


def percent_change(before: float, after: float) -> float:
    return round((after - before) / before * 100, 2)
