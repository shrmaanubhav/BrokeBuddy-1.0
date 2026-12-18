from rapidfuzz import fuzz, process

# Minimum full-string similarity (0-100) for a typo to count as a known payee,
# e.g. "swigy" -> "Swiggy" (91). Partial scorers are not used: they matched
# unrelated names, such as "amazon" -> "Manoj Canteen BH".
FUZZY_MATCH_CUTOFF = 85


def match_merchant_name(extracted_name, candidates):
    """
    Map a payee name taken from the user's question onto this user's own payee
    names (`candidates`, e.g. the expense table's Name column).

    - Same name, ignoring case: the user's spelling of it is returned.
    - Part of one or more known names ("zepto" in "Zepto Market"): returned
      as typed, so every name containing it is counted.
    - Close typo of one known name: that name is returned.
    - Anything else is returned as typed. The answer is then "no payments to
      <name>" rather than another payee's or the overall total.

    Returns None when no name was extracted.
    """
    if not extracted_name or not str(extracted_name).strip():
        return None

    name = str(extracted_name).strip()
    lowered = name.lower()

    known = []
    for candidate in candidates:
        if candidate is None:
            continue
        candidate = str(candidate).strip()
        if candidate and candidate not in known:
            known.append(candidate)

    for candidate in known:
        if candidate.lower() == lowered:
            return candidate

    if any(lowered in candidate.lower() for candidate in known):
        return name

    best = process.extractOne(
        lowered,
        [candidate.lower() for candidate in known],
        scorer=fuzz.ratio,
        score_cutoff=FUZZY_MATCH_CUTOFF,
    )

    if best is not None:
        return known[best[2]]

    return name
