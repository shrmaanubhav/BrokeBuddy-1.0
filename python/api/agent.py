"""
POST /agent/chat: BUD's tool-calling agent (BUD_ENGINE=agent in Express).

Unlike /chat, Express sends no transactions: only the question and a tool
context, a short-lived token naming the logged-in user. The agent reads data
by passing that token back to Express's internal tool API.
"""
import logging

from fastapi import APIRouter, Header
from fastapi.responses import JSONResponse
from typing import Literal

from pydantic import BaseModel, Field

from api.chat import LLM_UNAVAILABLE_ERRORS, MAX_HISTORY_ITEMS, MAX_QUERY_LENGTH, MAX_RESPONSE_LENGTH

MAX_HISTORY_CONTENT = MAX_RESPONSE_LENGTH
from assistant.agent.loop import run_agent
from assistant.agent.tool_client import ToolApiUnavailable, ToolClient
from assistant.llm import llm

logger = logging.getLogger("brokebuddy.agent")

router = APIRouter()


class AgentContext(BaseModel):
    page: str | None = Field(default=None, max_length=50)


class HistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=MAX_HISTORY_CONTENT)
    toolCalls: list[dict] | None = Field(default=None, max_length=10)
    # Written by the app (e.g. "Added ₹250.00 …" after the user confirmed), not the model.
    fromApp: bool = False


class AgentReq(BaseModel):
    query: str = Field(min_length=1, max_length=MAX_QUERY_LENGTH)
    toolContext: str = Field(min_length=1, max_length=2000)
    context: AgentContext | None = None
    # Earlier messages of this conversation, oldest first (stored by Express).
    history: list[HistoryMessage] = Field(default_factory=list, max_length=MAX_HISTORY_ITEMS)


# Replaced in tests.
def get_model():
    return llm


def make_tool_client(tool_context: str, request_id: str) -> ToolClient:
    return ToolClient(tool_context, request_id=request_id)


# Plain `def`: runs in a worker thread, like /chat.
@router.post("/agent/chat")
def agent_chat(req: AgentReq, x_request_id: str | None = Header(default=None)):
    request_id = x_request_id or "-"

    try:
        result = run_agent(
            req.query,
            make_tool_client(req.toolContext, request_id),
            get_model(),
            page=req.context.page if req.context else None,
            history=[turn.model_dump() for turn in req.history],
        )
    except ToolApiUnavailable as exc:
        logger.error("agent tool API unavailable request_id=%s error=%s", request_id, exc)
        return JSONResponse(status_code=503, content={"error": "TOOLS_UNAVAILABLE"})
    except LLM_UNAVAILABLE_ERRORS as exc:
        logger.warning("agent LLM unavailable request_id=%s error=%s", request_id, type(exc).__name__)
        return JSONResponse(status_code=503, content={"error": "LLM_UNAVAILABLE"})
    except Exception:
        logger.exception("agent failed request_id=%s", request_id)
        return JSONResponse(status_code=500, content={"error": "ASSISTANT_ERROR"})

    return {"response": result.response, "toolCalls": result.tool_calls}
