from fastapi import APIRouter
from pydantic import BaseModel

from mail.service import get_transactions

router = APIRouter()


class ExpenseRequest(BaseModel):
    userId: str
    email: str
    date: str
    bankSenderEmail: str


# A plain `def`: the Gmail calls are blocking, so FastAPI runs this in a worker
# thread instead of on the event loop.
@router.post("/expense")
def parse_email(req: ExpenseRequest):
    return get_transactions(
        user_id=req.userId,
        recipient=req.email,
        start_date=req.date,
        sender=req.bankSenderEmail,
    )