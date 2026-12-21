import logging

from fastapi import Depends, FastAPI
from datetime import datetime, timezone

from api.security import require_internal_token
from api.chat import router as chat_router
from api.agent import router as agent_router
from api.expense import router as expense_router

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)

app = FastAPI()

# No CORS middleware: this service is only called server-to-server by Express,
# never from a browser.

@app.get("/health", tags=["Health"])
def health():
    return {
        "status": "ok",
        "service": "brokebuddy-python",
        "timestamp": datetime.now(timezone.utc).isoformat()
    }

app.include_router(chat_router, dependencies=[Depends(require_internal_token)])
app.include_router(agent_router, dependencies=[Depends(require_internal_token)])
app.include_router(expense_router, dependencies=[Depends(require_internal_token)])
