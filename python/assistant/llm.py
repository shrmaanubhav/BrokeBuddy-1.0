from dotenv import load_dotenv
from langchain_groq import ChatGroq
import os

load_dotenv()

MODEL = "llama-3.3-70b-versatile"

# Express gives up on a chat request after 30 s, so a single LLM call must not
# hang longer than that. Without these, the client has no timeout and retries twice.
LLM_TIMEOUT_SECONDS = 15
LLM_MAX_RETRIES = 1

llm = ChatGroq(
    model=MODEL,
    api_key=os.getenv("API_KEY"),
    temperature=0.1,
    timeout=LLM_TIMEOUT_SECONDS,
    max_retries=LLM_MAX_RETRIES,
)

llm2 = ChatGroq(
    model="openai/gpt-oss-20b",
    api_key=os.getenv("API_KEY"),
    temperature=0.1,
    timeout=LLM_TIMEOUT_SECONDS,
    max_retries=LLM_MAX_RETRIES,
)
