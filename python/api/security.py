import hmac
import os

from dotenv import load_dotenv
from fastapi import Header, HTTPException

load_dotenv()

# Shared secret between the Express server and this service. Every route except
# /health requires it, so the service can't be used by anyone who reaches the
# port directly. Must be identical in the Express and Python environments.
MIN_TOKEN_LENGTH = 32

INTERNAL_API_TOKEN = os.getenv("INTERNAL_API_TOKEN", "")

if len(INTERNAL_API_TOKEN) < MIN_TOKEN_LENGTH:
    raise RuntimeError(
        "INTERNAL_API_TOKEN must be set to a random value of at least "
        f"{MIN_TOKEN_LENGTH} characters (generate one with: openssl rand -hex 32)."
    )


def require_internal_token(
    x_internal_token: str | None = Header(default=None),
) -> None:
    if not x_internal_token or not hmac.compare_digest(
        x_internal_token.encode(),
        INTERNAL_API_TOKEN.encode(),
    ):
        raise HTTPException(status_code=401, detail="Unauthorized")
