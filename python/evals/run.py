"""
Runs BUD's evaluation against the real agent and real tools.

Started by scripts/run-evals.sh, which provides the throwaway database and
tool API. Calls Groq with the key in python/.env, so it is never run by
pytest or CI, and it paces itself to Groq's free-plan limits.

  --truth          check the answer key against the tools only (no Groq calls)
  --only a,b       run only these case ids (or groups)
  --tpm N          token budget per minute (default 7000; free plan is 8000)
  --out FILE       also write the results as JSON
"""
import argparse
import json
import os
import sys
import time
import urllib.request
from collections import deque
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

import groq  # noqa: E402

from assistant.agent.loop import run_agent  # noqa: E402
from assistant.agent.tool_client import ToolClient  # noqa: E402
from evals.cases import CASES  # noqa: E402
from evals.checks import grade  # noqa: E402
from evals.oracle import TODAY  # noqa: E402

MINT_URL = os.getenv("EVAL_MINT_URL", "http://127.0.0.1:4202")
REQUESTS_PER_MINUTE = 10


def tool_context(user: str, case_id: str) -> str:
    with urllib.request.urlopen(f"{MINT_URL}/?user={user}&rid=eval-{case_id}", timeout=10) as response:
        return json.load(response)["toolContext"]


class RecordingTools(ToolClient):
    """ToolClient that also remembers the arguments of each call."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.log = []

    def call(self, name, args):
        result = super().call(name, args)
        self.log.append({"tool": name, "args": args, "error": result.get("error", {}).get("code")})
        return result


class Pacer:
    """Waits so the last minute's tokens and requests stay under the budget."""

    def __init__(self, tokens_per_minute: int):
        self.budget = tokens_per_minute
        self.spent = deque()  # (time, tokens, requests)

    def _window(self):
        while self.spent and time.monotonic() - self.spent[0][0] > 60:
            self.spent.popleft()
        return sum(t for _, t, _ in self.spent), sum(r for _, _, r in self.spent)

    def wait(self, expected_tokens: int, expected_requests: int):
        while True:
            tokens, requests = self._window()
            if not self.spent or (tokens + expected_tokens <= self.budget and requests + expected_requests <= REQUESTS_PER_MINUTE):
                return
            time.sleep(max(1.0, 60 - (time.monotonic() - self.spent[0][0]) + 0.5))

    def record(self, tokens: int, requests: int):
        self.spent.append((time.monotonic(), tokens, requests))


def dig(value, path: str):
    """result["budgets"][0]["spent"] for "budgets.0.spent"; None if missing."""
    for part in path.split("."):
        try:
            value = value[int(part)] if isinstance(value, list) else value.get(part)
        except (IndexError, ValueError, AttributeError):
            return None
    return value


def check_truth(cases) -> int:
    failures = 0
    for case in cases:
        for tool, args, key, expected in case.truth:
            tools = ToolClient(tool_context(case.user, case.id), request_id=f"truth-{case.id}")
            result = tools.call(tool, args).get("result", {})
            actual = dig(result, key)
            ok = actual is not None and abs(actual - expected) < 0.005
            failures += not ok
            print(f"{'ok  ' if ok else 'FAIL'} {case.id:24} {tool}({json.dumps(args)}) {key}={actual} expected {expected}")
    print(f"\nanswer key: {failures} mismatches")
    return failures


def run_case(case, model):
    tools = RecordingTools(tool_context(case.user, case.id), request_id=f"eval-{case.id}")
    started = time.monotonic()
    for attempt in range(2):
        try:
            result = run_agent(case.question, tools, model, today=TODAY)
            break
        except groq.RateLimitError:
            if attempt:
                raise
            time.sleep(30)
    problems = grade(case, result.response, result.tools_used)
    return {
        "id": case.id,
        "group": case.group,
        "user": case.user,
        "question": case.question,
        "passed": not problems,
        "problems": problems,
        "response": result.response,
        "tool_calls": tools.log,
        "stopped": result.stopped,
        "tokens": result.input_tokens + result.output_tokens,
        "model_calls": len(result.tools_used) + 1,
        "seconds": round(time.monotonic() - started, 1),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--truth", action="store_true")
    parser.add_argument("--only", default="")
    parser.add_argument("--tpm", type=int, default=7000)
    parser.add_argument("--out")
    args = parser.parse_args()

    wanted = {w for w in args.only.split(",") if w}
    cases = [c for c in CASES if not wanted or c.id in wanted or c.group in wanted]
    if not cases:
        sys.exit(f"no cases match {args.only}")

    if args.truth:
        sys.exit(1 if check_truth(cases) else 0)

    from assistant.llm import MODEL, llm

    print(f"BUD evaluation: {len(cases)} cases, model {MODEL}, today {TODAY.isoformat()}, budget {args.tpm} tokens/min\n")
    pacer = Pacer(args.tpm)
    results = []
    average_tokens = 5000

    for case in cases:
        pacer.wait(average_tokens, 3)
        try:
            outcome = run_case(case, llm)
        except Exception as exc:  # one broken case shouldn't end the run
            outcome = {"id": case.id, "group": case.group, "question": case.question, "passed": False,
                       "problems": [f"error: {type(exc).__name__}"], "response": "", "tool_calls": [], "tokens": 0, "model_calls": 1, "seconds": 0}
        pacer.record(outcome["tokens"], outcome["model_calls"])
        if outcome["tokens"]:
            average_tokens = int(0.7 * average_tokens + 0.3 * outcome["tokens"])
        results.append(outcome)
        if args.out:  # keep partial results if the run is stopped early
            Path(args.out).write_text(json.dumps({"today": TODAY.isoformat(), "partial": True, "results": results}, indent=1, ensure_ascii=False))

        tools = " > ".join(c["tool"] + ("!" if c["error"] else "") for c in outcome["tool_calls"]) or "no tools"
        print(f"{'PASS' if outcome['passed'] else 'FAIL'} {case.id:24} {outcome['seconds']:5.1f}s {outcome['tokens']:6} tok  {tools}")
        if not outcome["passed"]:
            print(f"     problems: {'; '.join(outcome['problems'])}")
            print(f"     answer:   {outcome['response'][:300]!r}")

    print("\nBy group:")
    for group in dict.fromkeys(r["group"] for r in results):
        rows = [r for r in results if r["group"] == group]
        print(f"  {group:12} {sum(r['passed'] for r in rows)}/{len(rows)}")
    passed = sum(r["passed"] for r in results)
    print(f"\nTotal: {passed}/{len(results)} passed, {sum(r['tokens'] for r in results)} tokens")

    if args.out:
        Path(args.out).write_text(json.dumps({"today": TODAY.isoformat(), "model": MODEL, "date_run": date.today().isoformat(), "results": results}, indent=1, ensure_ascii=False))
        print(f"Results written to {args.out}")


if __name__ == "__main__":
    main()
