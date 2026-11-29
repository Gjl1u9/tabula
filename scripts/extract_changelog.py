#!/usr/bin/env python3
"""Extract a version section from CHANGELOG.md (Keep a Changelog format) for CD release notes."""
from __future__ import annotations

import re
import sys
from pathlib import Path

CHANGELOG = Path(__file__).resolve().parent.parent / "CHANGELOG.md"


def extract_version(version: str, text: str) -> str | None:
    clean = version.lstrip("vV").strip()
    pattern = re.compile(
        rf"^## \[{re.escape(clean)}\][^\n]*\n(.*?)(?=^## \[|\Z)",
        re.MULTILINE | re.DOTALL,
    )
    match = pattern.search(text)
    if not match:
        return None
    return match.group(1).strip()


def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: extract_changelog.py <version|Unreleased>", file=sys.stderr)
        sys.exit(2)
    text = CHANGELOG.read_text(encoding="utf-8")
    body = extract_version(sys.argv[1], text)
    if not body:
        print(f"Version section not found in CHANGELOG.md: {sys.argv[1]}", file=sys.stderr)
        sys.exit(1)
    print(body)


if __name__ == "__main__":
    main()
