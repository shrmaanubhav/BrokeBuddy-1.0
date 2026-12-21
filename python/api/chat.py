import logging

import groq
import pandas as pd
from fastapi import APIRouter, Header
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from assistant.plain_text import plain_text
from services.chatbot_service import chatbot

logger = logging.getLogger("brokebuddy.chat")

router = APIRouter()

EXPENSE_COLUMNS = [
    "Status",
    "Id",
    "UPI_id",
    "Name",
    "Balance",
    "Transaction_Amount",
    "Date",
    "Category",
]

# LLM provider problems that are worth retrying later.
LLM_UNAVAILABLE_ERRORS = (
    groq.RateLimitError,
    groq.APIConnectionError,  # includes APITimeoutError
    groq.InternalServerError,
)


# A second line of defence behind Express (which caps queries at 1000).
MAX_QUERY_LENGTH = 2000
MAX_HISTORY_ITEMS = 20
MAX_RESPONSE_LENGTH = 10000


class HistoryTurn(BaseModel):
    query: str = Field(max_length=MAX_QUERY_LENGTH)
    response: str = Field(max_length=MAX_RESPONSE_LENGTH)
    action: str | None = Field(default=None, max_length=50)


class QueryReq(BaseModel):
    query: str = Field(min_length=1, max_length=MAX_QUERY_LENGTH)
    transactions: list = []
    budgets: list = []
    context: dict | None = None
    # Previous turns of this user's conversation, oldest first.
    # Supplied by the caller; the assistant keeps no memory between requests.
    history: list[HistoryTurn] = Field(default_factory=list, max_length=MAX_HISTORY_ITEMS)


def _payee_names(df: pd.DataFrame) -> pd.Series:
    """
    Express sends `displayName` (nickname -> merchant -> UPI ID). Fall back to
    `merchant` for payloads without it.
    """
    names = (
        df["merchant"]
        if "merchant" in df.columns
        else pd.Series(None, index=df.index, dtype="object")
    )

    if "displayName" in df.columns:
        names = df["displayName"].fillna(names)

    return names.fillna("")


def build_expense_df(transactions: list) -> pd.DataFrame:
    df = pd.DataFrame(transactions)

    if df.empty:
        # Keep the columns so the agents work for users with no transactions.
        return pd.DataFrame(columns=EXPENSE_COLUMNS)

    return pd.DataFrame(
        {
            "Status": df["debited"].map(
                lambda x: "DEBITED" if x else "CREDITED"
            ),
            "Id": df["id"],
            "UPI_id": df["upiId"].fillna(""),
            "Name": _payee_names(df),
            "Balance": 0,  # Prisma doesn't store balance
            "Transaction_Amount": df["amount"],
            "Date": (
                pd.to_datetime(df["transactionDate"], utc=True)
                .dt.tz_localize(None)
                .dt.strftime("%d-%b-%Y")
            ),
            "Category": (
                df["category"]
                .fillna("OTHER")
                .str.title()
                .replace(
                    {
                        "Dining": "Food",
                        "Other": "Uncategorized",
                    }
                )
            ),
        }
    )


# A plain `def` (not `async def`): FastAPI runs it in a worker thread, so a slow
# LLM call no longer blocks other requests or the /health check.
@router.post("/chat")
def bot(
    req: QueryReq,
    x_request_id: str | None = Header(default=None),
):
    request_id = x_request_id or "-"

    try:
        df = build_expense_df(req.transactions)
        budgets_df = pd.DataFrame(req.budgets)

        resp = chatbot.respond_using_graph(
            df,
            req.query,
            budgets_df,
            context=req.context,
            history=[turn.model_dump() for turn in req.history],
        )

    except LLM_UNAVAILABLE_ERRORS as exc:
        logger.warning(
            "chat LLM unavailable request_id=%s error=%s",
            request_id,
            type(exc).__name__,
        )
        return JSONResponse(
            status_code=503,
            content={"error": "LLM_UNAVAILABLE"},
        )

    except Exception:
        logger.exception("chat failed request_id=%s", request_id)
        return JSONResponse(
            status_code=500,
            content={"error": "ASSISTANT_ERROR"},
        )

    return {"response": plain_text(resp) if isinstance(resp, str) else resp}
