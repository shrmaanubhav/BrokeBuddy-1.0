"""
Client for Express's internal tool API (server/src/internal).

Python never decides whose data it reads. Express signs a short-lived tool
context for the logged-in user, and this client only passes it back. Results
and errors are turned into plain dicts for the model; nothing here raises on a
tool failure, so one bad call can't end the conversation.
"""
import logging
import os
import threading
import time

import httpx

logger = logging.getLogger("brokebuddy.agent.tools")

DEFAULT_URL = "http://server:4001"
TOOL_TIMEOUT_SECONDS = 10
DEFINITIONS_TTL_SECONDS = 300


def internal_api_url() -> str:
    return (os.getenv("EXPRESS_INTERNAL_URL") or DEFAULT_URL).rstrip("/")


class ToolApiUnavailable(Exception):
    """The tool definitions could not be loaded, so the agent can't run."""


_definitions_cache: dict = {"at": 0.0, "url": None, "tools": None}
_definitions_lock = threading.Lock()


def _error(code: str, message: str, **extra) -> dict:
    return {"error": {"code": code, "message": message, **extra}}


class ToolClient:
    def __init__(
        self,
        tool_context: str,
        *,
        request_id: str | None = None,
        base_url: str | None = None,
        internal_token: str | None = None,
        http: httpx.Client | None = None,
    ):
        self.tool_context = tool_context
        self.request_id = request_id or "-"
        self.base_url = (base_url or internal_api_url()).rstrip("/")
        token = internal_token if internal_token is not None else os.getenv("INTERNAL_API_TOKEN", "")
        self._http = http or httpx.Client(timeout=TOOL_TIMEOUT_SECONDS)
        self._headers = {"X-Internal-Token": token, "X-Request-ID": self.request_id}

    def definitions(self) -> list[dict]:
        """Tool name, description and JSON schema, cached for a few minutes."""
        with _definitions_lock:
            cache = _definitions_cache
            fresh = time.monotonic() - cache["at"] < DEFINITIONS_TTL_SECONDS
            if cache["tools"] is not None and cache["url"] == self.base_url and fresh:
                return cache["tools"]

        try:
            response = self._http.get(f"{self.base_url}/internal/tools", headers=self._headers)
            response.raise_for_status()
            tools = response.json()["tools"]
        except (httpx.HTTPError, KeyError, ValueError) as exc:
            raise ToolApiUnavailable(type(exc).__name__) from exc

        with _definitions_lock:
            _definitions_cache.update(at=time.monotonic(), url=self.base_url, tools=tools)
        return tools

    def call(self, name: str, args: dict) -> dict:
        """{"result": ...} or {"error": {...}}; never raises."""
        started = time.monotonic()
        try:
            response = self._http.post(
                f"{self.base_url}/internal/tools/{name}",
                json={"args": args},
                headers={**self._headers, "X-Tool-Context": self.tool_context},
            )
        except httpx.HTTPError as exc:
            logger.warning("tool request_id=%s tool=%s failed=%s", self.request_id, name, type(exc).__name__)
            return _error("TOOL_UNAVAILABLE", "The data service could not be reached.")

        elapsed_ms = round((time.monotonic() - started) * 1000)
        logger.info("tool request_id=%s tool=%s status=%s ms=%s", self.request_id, name, response.status_code, elapsed_ms)

        try:
            body = response.json()
        except ValueError:
            body = {}

        if response.status_code == 200 and "result" in body:
            return {"result": body["result"]}

        if response.status_code == 422:
            fields = body.get("error", {}).get("fields", {})
            return _error("INVALID_ARGUMENTS", "Fix these arguments and call the tool again.", fields=fields)

        if response.status_code == 404:
            return _error("UNKNOWN_TOOL", f"There is no tool named {name}.")

        # 401/403 mean the request itself isn't allowed (expired context, wrong
        # token): retrying won't help, and the model must not guess an answer.
        return _error("TOOL_FAILED", "The data could not be loaded. Tell the user to try again shortly.")
