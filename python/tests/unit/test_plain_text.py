from assistant.plain_text import plain_text


def test_bold_headings_bullets_code():
    text = "## Summary\n**Total spent:** ₹4,250\n* Dining: ₹1,200\n• Travel: `₹450`\n__done__"
    assert plain_text(text) == "Summary\nTotal spent: ₹4,250\n- Dining: ₹1,200\n- Travel: ₹450\ndone"


def test_tables_become_lines():
    text = "| Category | Spent |\n|---|---:|\n| Dining | ₹1,200 |\n| Travel | ₹450 |"
    assert plain_text(text) == "Category · Spent\nDining · ₹1,200\nTravel · ₹450"


def test_plain_text_is_unchanged():
    text = "You spent ₹990 on Swiggy in November 2026.\n- Dining: ₹1,200\n- 2 * 3 = 6, a*b stays"
    assert plain_text(text) == text


def test_italics_only_when_wrapped():
    assert plain_text("That's *a lot* this month") == "That's a lot this month"
    assert plain_text("5 * 4 and 3 * 2") == "5 * 4 and 3 * 2"


def test_empty():
    assert plain_text("") == ""
    assert plain_text(None) is None
