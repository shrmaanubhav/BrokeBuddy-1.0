"""
Calendar periods the agent can use without doing date arithmetic.

gpt-oss-120b got "last week" wrong in testing (9-15 Dec instead of 7-13 Dec),
so the prompt lists the common periods already worked out, in India time.
"""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

INDIA = ZoneInfo("Asia/Kolkata")


def today_in_india(now: datetime | None = None) -> date:
    return (now or datetime.now(INDIA)).astimezone(INDIA).date()


def _month_start(day: date) -> date:
    return day.replace(day=1)


def named_periods(today: date) -> dict[str, tuple[date, date]]:
    """Inclusive (first day, last day) for each period, as of `today`."""
    week_start = today - timedelta(days=today.weekday())  # Monday
    month_start = _month_start(today)
    last_month_end = month_start - timedelta(days=1)

    return {
        "today": (today, today),
        "yesterday": (today - timedelta(days=1), today - timedelta(days=1)),
        "this week (Monday to today)": (week_start, today),
        "last week (Monday to Sunday)": (week_start - timedelta(days=7), week_start - timedelta(days=1)),
        "last 7 days": (today - timedelta(days=6), today),
        "this month": (month_start, today),
        "last month": (_month_start(last_month_end), last_month_end),
        "last 30 days": (today - timedelta(days=29), today),
        "this year": (today.replace(month=1, day=1), today),
        "last year": (date(today.year - 1, 1, 1), date(today.year - 1, 12, 31)),
    }


def describe_periods(today: date) -> str:
    lines = [f"- {name}: {start.isoformat()} to {end.isoformat()}" for name, (start, end) in named_periods(today).items()]
    return "\n".join(lines)
