import logging
import os

from dotenv import load_dotenv
from langchain_groq import ChatGroq

load_dotenv()

logger = logging.getLogger("brokebuddy.llm")


def groq_api_key():
    """
    GROQ_API_KEY, as documented in .env.example. API_KEY is still accepted
    for existing deployments that set it; prefer GROQ_API_KEY if both exist.
    """
    key = os.getenv("GROQ_API_KEY")
    if key:
        return key

    legacy = os.getenv("API_KEY")
    if legacy:
        logger.warning("API_KEY is deprecated for the Groq key; rename it to GROQ_API_KEY")
        return legacy

    raise RuntimeError("GROQ_API_KEY must be set (see python/.env.example)")


GROQ_API_KEY = groq_api_key()

# Groq retires models regularly (llama-3.3-70b-versatile stopped being served
# to free and developer accounts on 2026-08-16), so the IDs can be changed
# without a code change.
MODEL = os.getenv("GROQ_MODEL") or "openai/gpt-oss-120b"
FAST_MODEL = os.getenv("GROQ_FAST_MODEL") or "openai/gpt-oss-20b"

# gpt-oss models reason before answering, and reasoning tokens count against
# Groq's per-minute token limit. BUD's steps are short extractions and
# summaries, so keep it low.
REASONING_EFFORT = os.getenv("GROQ_REASONING_EFFORT") or "low"

# Express gives up on a chat request after 30 s, so a single LLM call must not
# hang longer than that. Without these, the client has no timeout and retries twice.
LLM_TIMEOUT_SECONDS = 15
LLM_MAX_RETRIES = 1

llm = ChatGroq(
    model=MODEL,
    api_key=GROQ_API_KEY,
    temperature=0.1,
    timeout=LLM_TIMEOUT_SECONDS,
    max_retries=LLM_MAX_RETRIES,
    reasoning_effort=REASONING_EFFORT,
)

llm2 = ChatGroq(
    model=FAST_MODEL,
    api_key=GROQ_API_KEY,
    temperature=0.1,
    timeout=LLM_TIMEOUT_SECONDS,
    max_retries=LLM_MAX_RETRIES,
    reasoning_effort=REASONING_EFFORT,
)
