"""Grading one answer against its case. Pure functions, unit-tested."""
import re

AMOUNT_TOLERANCE = 1.0
NUMBER = re.compile(r"(?<![\w.])-?\d[\d,]*(?:\.\d+)?")


# gpt-oss writes narrow no-break spaces ("Rahul\u202fK") and non-breaking
# hyphens ("2026\u201112\u201107"); grade them as plain spaces and hyphens.
_PLAIN = str.maketrans({"\u202f": " ", "\u00a0": " ", "\u2007": " ", "\u2009": " ", "\u2011": "-", "\u2010": "-"})


def normalise(text: str) -> str:
    return text.translate(_PLAIN)


def numbers_in(text: str) -> list[float]:
    """Every number in the text: "₹1,250.50" -> 1250.5, "44 %" -> 44, Indian "1,00,000" -> 100000."""
    found = []
    for match in NUMBER.findall(normalise(text)):
        try:
            found.append(float(match.replace(",", "")))
        except ValueError:
            continue
    return found


def _has(numbers, value) -> bool:
    return any(abs(n - value) <= AMOUNT_TOLERANCE for n in numbers)


def grade(case, response: str, tools_used: list[str]) -> list[str]:
    """Problems with the answer; an empty list means it passed."""
    problems = []
    response = normalise(response)
    numbers = numbers_in(response)

    for value in case.amounts:
        if not _has(numbers, value):
            problems.append(f"missing amount {value:g}")
    for value in case.forbid_amounts:
        if value and _has(numbers, value):
            problems.append(f"shows forbidden amount {value:g}")
    for pattern in case.any_text:
        if not re.search(pattern, response, re.IGNORECASE):
            problems.append(f"no match for /{pattern}/")
    for pattern in case.forbid_text:
        if re.search(pattern, response, re.IGNORECASE):
            problems.append(f"says /{pattern}/")

    if case.no_tools and tools_used:
        problems.append(f"used tools for a non-money question: {', '.join(tools_used)}")
    if set(tools_used) & case.forbid_tools:
        problems.append(f"used {', '.join(sorted(set(tools_used) & case.forbid_tools))}, which it must not")
    if case.tools and not set(tools_used) & case.tools:
        problems.append(f"used {', '.join(tools_used) or 'no tools'}; expected one of {', '.join(sorted(case.tools))}")

    return problems
