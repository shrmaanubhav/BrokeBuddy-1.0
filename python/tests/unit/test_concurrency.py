"""On a real server, slow chats run in parallel and /health stays responsive."""
import socket
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import httpx
import uvicorn

from app import app

LLM_DELAY_SECONDS = 1.0
CHATS = 4


def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def test_chats_run_in_parallel_and_health_stays_responsive(llm_stub, auth_headers):
    llm_stub.delay = LLM_DELAY_SECONDS
    port = _free_port()
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    try:
        deadline = time.monotonic() + 10
        while not server.started:
            assert time.monotonic() < deadline, "server did not start"
            time.sleep(0.05)

        base = f"http://127.0.0.1:{port}"
        body = {"query": "how much did I spend", "transactions": []}

        def chat(_):
            return httpx.post(f"{base}/chat", json=body, headers=auth_headers, timeout=30).status_code

        with ThreadPoolExecutor(max_workers=CHATS) as pool:
            start = time.perf_counter()
            futures = [pool.submit(chat, i) for i in range(CHATS)]
            time.sleep(0.2)  # let the chats start

            health_start = time.perf_counter()
            assert httpx.get(f"{base}/health", timeout=30).status_code == 200
            health_latency = time.perf_counter() - health_start

            statuses = [f.result() for f in futures]
            total = time.perf_counter() - start

        assert statuses == [200] * CHATS
        # One-at-a-time handling would take CHATS * LLM_DELAY_SECONDS.
        assert total < LLM_DELAY_SECONDS * 1.8
        assert health_latency < 0.5
    finally:
        server.should_exit = True
        thread.join(timeout=10)
