from typing import Any, Dict, List, TypedDict

# How many previous turns of the conversation are given to the LLM.
MAX_HISTORY = 3


class HistoryTurn(TypedDict):
    query: str
    response: str
    action: str | None


class ChatState(TypedDict):
    query: str
    context: dict | None
    history: List[HistoryTurn]
    action: str | None
    response: str | None
    merchant: str | None
    start_date: str | None
    end_date: str | None
    amount: float | None
    data: Dict[str, Any]
    score: float | None


def default_state() -> ChatState:
    """Return a new, empty state. Every request must get its own."""
    return {
        "query": "",
        "context": None,
        "history": [],
        "action": None,
        "response": None,
        "merchant": None,
        "start_date": None,
        "end_date": None,
        "amount": None,
        "data": {},
        "score": None,
    }


def normalize_history(history) -> List[HistoryTurn]:
    """Keep only the most recent turns, in a fixed shape."""
    if not history:
        return []

    turns = []

    for turn in history[-MAX_HISTORY:]:
        turns.append(
            {
                "query": str(turn.get("query") or ""),
                "response": str(turn.get("response") or ""),
                "action": turn.get("action") or None,
            }
        )

    return turns


def format_history(history: List[HistoryTurn]) -> str:
    return "\n".join(
        f"User: {turn['query']}\nAssistant: {turn['response']}"
        for turn in history
    )
