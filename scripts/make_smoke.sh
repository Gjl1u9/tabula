#!/usr/bin/env bash
# Make Atlas desktop smoke test in mock mode: no keys, no model calls, no network.
# Usage: scripts/make_smoke.sh <book.epub|paper.pdf> [screenshot-dir]
# Runs against a throwaway profile, archive and preferences file, never the real ones.
set -euo pipefail
SOURCE="${1:?usage: scripts/make_smoke.sh <book.epub|paper.pdf> [screenshot-dir]}"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/tabula-make-smoke.XXXXXX")"
mkdir -p "$TMP/archive" "$TMP/userdata"
cd "$(dirname "$0")/.."
TABULA_MAKE_MOCK=1 TABULA_MAKE_MOCK_DELAY=250 \
TABULA_ARCHIVE_DIR="$TMP/archive" TABULA_USER_DATA="$TMP/userdata" TABULA_PREFS_FILE="$TMP/prefs.json" \
TABULA_SMOKE_SHOT_DIR="${2:-$TMP/shots}" TABULA_SMOKE_MAKE_SOURCE="$SOURCE" \
npx electron . --make-smoke
echo "screenshots: ${2:-$TMP/shots}"
