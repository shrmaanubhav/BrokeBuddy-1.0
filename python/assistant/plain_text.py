"""Turn stray Markdown in a model's answer into plain text.

The chat shows plain text and the prompt asks for no Markdown, but models
still slip in **bold**, # headings or tables now and then. This makes the
answer read cleanly anyway. It only removes formatting: words and figures
are kept as they are.
"""

import re

_BOLD = re.compile(r"(\*\*|__)(?=\S)(.+?)(?<=\S)\1")
_ITALIC = re.compile(r"(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])")
_CODE = re.compile(r"`([^`\n]+)`")
_HEADING = re.compile(r"^\s{0,3}#{1,6}\s+", re.MULTILINE)
_BULLET = re.compile(r"^(\s*)[*•+]\s+", re.MULTILINE)
_TABLE_RULE = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$")


def _table_row(line: str) -> str:
    cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
    return " · ".join(cell for cell in cells if cell)


def plain_text(text: str) -> str:
    if not text:
        return text
    lines = []
    for line in text.split("\n"):
        if _TABLE_RULE.match(line) and "-" in line:
            continue
        if line.strip().startswith("|") and line.strip().endswith("|"):
            line = _table_row(line)
        lines.append(line)
    out = "\n".join(lines)
    out = _HEADING.sub("", out)
    out = _BULLET.sub(r"\1- ", out)
    out = _BOLD.sub(r"\2", out)
    out = _ITALIC.sub(r"\1", out)
    out = _CODE.sub(r"\1", out)
    return out.strip()
