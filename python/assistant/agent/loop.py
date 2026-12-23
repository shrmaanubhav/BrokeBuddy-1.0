"""
The agent loop: the model calls Express's tools, one at a time, then answers.

Limits keep it inside Express's 30 s request timeout and Groq's free-tier
token budget: at most MAX_TOOL_CALLS tool calls and DEADLINE_SECONDS overall.
The model only phrases figures; every number comes from a tool result.
"""
import json
import logging
import time
from dataclasses import dataclass, field

import groq
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage

from assistant.agent.periods import describe_periods, today_in_india
from assistant.agent.tool_client import ToolClient
from assistant.plain_text import plain_text

logger = logging.getLogger("brokebuddy.agent")

MAX_TOOL_CALLS = 6
DEADLINE_SECONDS = 25
# Tool results go back to the model on every later call; keep them bounded.
MAX_TOOL_RESULT_CHARS = 6000

FALLBACK_REPLY = "Sorry, I couldn't work that out. Could you rephrase the question?"
TIMEOUT_REPLY = "Sorry, that took too long to work out. Please try a simpler question."


def system_prompt(today, page: str | None = None) -> str:
    where = f"\nThe user is on the {page} page of the app." if page else ""
    return f"""You are BUD, the money assistant in BrokeBuddy, an expense tracker for users in India.
Today is {today.isoformat()} ({today:%A}). Amounts are in Indian rupees; write them like ₹1,250.50.{where}

Use these date ranges; never work dates out yourself:
{describe_periods(today)}
For a named month, use its first and last day. "This month" etc. mean the ranges above.
If the question names no period, leave the dates out (all time) and say "in total"; don't name a date range the user didn't ask about.

Rules:
- For any question about the user's money, use the tools. Every figure you state must come from a tool result. Never guess or estimate.
- Before using a person's or shop's name to look up or change existing transactions, call find_payees and use the exact payee name it returns. When adding a new transaction, don't: the payee may be new, so use the name the user gave.
  If several payees match and it's unclear which one is meant, list them and ask the user to choose. If none match, say so.
- If a tool returns an error about its arguments, fix them and try again. If data can't be loaded, say so; don't make up an answer.
- Budgets: get_budget_status shows the user's weekly (Monday to Sunday) and monthly budgets with what's spent and left. Mention every budget it returns (limit, spent, left), not just one. If they have none, say so and offer to set one.
- Changes: propose_set_budget (create or change a weekly or monthly budget, for one category or all spending), propose_delete_budget, propose_create_transaction (add), propose_update_transaction (change one), propose_delete_transaction (delete one manual transaction), propose_categorise_transactions (set the category of many, e.g. all Swiggy orders). They only prepare a preview: nothing changes until the user presses Confirm in the app, which you can't do for them. Describe the change and ask them to confirm. If the amount is missing for a new transaction, ask for it first.
- To change or delete an existing transaction, find it first with search_transactions (or get_top_transactions) and use its id. If more than one transaction could be the one meant, list them briefly (date, payee, amount) and ask which; never guess, especially for deletes. Propose one change per answer.
- Transactions imported from bank emails or SMS (source EMAIL or SMS) can't be deleted, and only their category and notes can change.
- Never say something was saved, added, changed or deleted yourself. Earlier messages starting with [App] are written by the app after the user pressed Confirm or Cancel; they are facts you can rely on ("Did that get saved?").
- Earlier messages in this chat are context for follow-ups ("and in November?" means the same question for November). Still fetch new figures with tools; don't reuse old figures for a different period.
- Earlier answers may end with a note of the tools used; never write such notes yourself.
- You only help with the user's money and with BrokeBuddy. Answer greetings, and short questions about personal finance or using the app (e.g. what UPI is, how budgets work), briefly and without tools.
  For anything else (general knowledge, geography, news, coding, maths homework, writing, other apps), don't answer it, not even partly: say in one line that you can only help with their money in BrokeBuddy, and suggest something you can do, like "How much did I spend this month?".
- Keep answers short: the direct answer first, then at most a few key details.
- The chat shows plain text: no Markdown (no tables, no ** or #). For several items, use short lines starting with "- "."""


@dataclass
class AgentResult:
    response: str
    tools_used: list[str] = field(default_factory=list)
    # Name and arguments of each tool call, stored by Express with the answer.
    tool_calls: list[dict] = field(default_factory=list)
    stopped: str | None = None  # "tool_limit" or "deadline"
    # Groq's free plan allows about 8K tokens a minute, so log what each answer costs.
    input_tokens: int = 0
    output_tokens: int = 0


def _openai_tools(definitions: list[dict]) -> list[dict]:
    return [
        {"type": "function", "function": {"name": d["name"], "description": d["description"], "parameters": d["parameters"]}}
        for d in definitions
    ]


def _tool_message(call_id: str, payload: dict) -> ToolMessage:
    content = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    if len(content) > MAX_TOOL_RESULT_CHARS:
        content = json.dumps(
            {"error": {"code": "RESULT_TOO_LARGE", "message": "Too much data. Narrow the request (shorter period, lower limit)."}}
        )
    return ToolMessage(content=content, tool_call_id=call_id)


MAX_HISTORY_MESSAGES = 6
MAX_HISTORY_CHARS = 1500


def history_messages(history: list[dict] | None) -> list:
    """Earlier turns of this chat, as messages. Tool calls become a short note."""
    messages = []
    for turn in (history or [])[-MAX_HISTORY_MESSAGES:]:
        content = str(turn.get("content") or "")[:MAX_HISTORY_CHARS]
        if turn.get("role") == "user":
            messages.append(HumanMessage(content))
        elif turn.get("role") == "assistant" and turn.get("fromApp"):
            messages.append(AIMessage(f"[App] {content}"))
        elif turn.get("role") == "assistant":
            calls = turn.get("toolCalls") or []
            if calls:
                used = "; ".join(f"{c.get('name')} {json.dumps(c.get('args') or {}, ensure_ascii=False)}" for c in calls[:5])
                content = f"{content}\n[Tools used: {used}]"
            messages.append(AIMessage(content))
    return messages


def _is_tool_use_failure(exc: Exception) -> bool:
    """Groq refuses a generated tool call that doesn't match the schema."""
    return isinstance(exc, groq.BadRequestError) and "tool_use_failed" in str(exc)


def run_agent(
    query: str,
    tools: ToolClient,
    model,
    *,
    page: str | None = None,
    history: list[dict] | None = None,
    today=None,
    clock=time.monotonic,
    max_tool_calls: int = MAX_TOOL_CALLS,
    deadline_seconds: float = DEADLINE_SECONDS,
) -> AgentResult:
    """
    `model` is a LangChain chat model with bind_tools (ChatGroq in production).
    Groq availability errors propagate so the endpoint can answer 503.
    """
    started = clock()
    definitions = _openai_tools(tools.definitions())
    with_tools = model.bind_tools(definitions)
    answer_only = model.bind_tools(definitions, tool_choice="none")

    messages = [
        SystemMessage(system_prompt(today or today_in_india(), page)),
        *history_messages(history),
        HumanMessage(query),
    ]
    result = AgentResult(response="")

    def invoke(bound):
        try:
            return bound.invoke(messages)
        except groq.BadRequestError as exc:
            if not _is_tool_use_failure(exc):
                raise
            logger.info("agent request_id=%s retrying after tool_use_failed", tools.request_id)
            return bound.invoke(messages)

    while True:
        if clock() - started > deadline_seconds:
            result.stopped = "deadline"
            result.response = TIMEOUT_REPLY
            break

        out_of_calls = len(result.tools_used) >= max_tool_calls
        try:
            reply: AIMessage = invoke(answer_only if out_of_calls else with_tools)
        except groq.BadRequestError as exc:
            if not _is_tool_use_failure(exc):
                raise
            result.response = FALLBACK_REPLY
            break

        usage = getattr(reply, "usage_metadata", None) or {}
        result.input_tokens += usage.get("input_tokens", 0)
        result.output_tokens += usage.get("output_tokens", 0)

        if not reply.tool_calls or out_of_calls:
            if out_of_calls:
                result.stopped = "tool_limit"
            # The chat shows plain text; drop any Markdown the model slipped in.
            result.response = plain_text((reply.content or "").strip()) or FALLBACK_REPLY
            break

        messages.append(reply)
        for call in reply.tool_calls:
            # gpt-oss doesn't make parallel calls, but run any extras one by one
            # and still count each against the limit.
            if len(result.tools_used) >= max_tool_calls:
                payload = {"error": {"code": "TOOL_LIMIT", "message": "No more tool calls. Answer with what you have."}}
            else:
                args = call.get("args") or {}
                result.tools_used.append(call["name"])
                result.tool_calls.append({"name": call["name"], "args": args})
                payload = tools.call(call["name"], args)
            messages.append(_tool_message(call["id"], payload))

    logger.info(
        "agent request_id=%s tools=%s stopped=%s tokens_in=%s tokens_out=%s ms=%s",
        tools.request_id,
        ",".join(result.tools_used) or "-",
        result.stopped or "-",
        result.input_tokens,
        result.output_tokens,
        round((clock() - started) * 1000),
    )
    return result
