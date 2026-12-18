"""Usage and Credit Tracking Endpoint."""

from app.api.v1.auth import get_optional_user
from app.billing.ledger import get_user_credit_balance
from app.config import settings
from app.db.models import User
from app.db.session import get_db
from fastapi import APIRouter, Depends, Header
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(prefix="/usage", tags=["Usage & Billing"])


@router.get("")
async def get_usage_metrics(
    authorization: str | None = Header(None),
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Returns real credit balance, tier, and usage metrics."""
    if user:
        plan_name = user.plan
        plan = settings.get_plan_limits(user.plan)
        credits_remaining = await get_user_credit_balance(db, user.id)
    else:
        plan_name = "starter" if authorization else "developer_payg"
        plan = settings.get_plan_limits("starter" if authorization else "free")
        credits_remaining = plan.credits_per_day

    return {
        "plan": plan_name,
        "rate_per_page": "$0.001 USD",
        "daily_limit_credits": plan.credits_per_day,
        "credits_remaining_today": credits_remaining,
        "credit_balance": credits_remaining,
        "rate_limit_per_minute": 120,
        "documentation": "https://api.openocr.io/v1/pricing",
    }
