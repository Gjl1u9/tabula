#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "[1/4] Validating example Spec-v1 atlases..."
python3 scripts/validate_atlas.py examples/what-is-real/atlas.json
python3 scripts/validate_atlas.py examples/economics/atlas.json
python3 scripts/validate_atlas.py examples/six-math-essentials/atlas.json

echo "[2/4] Checking JavaScript syntax..."
node --check app/storage.js
node --check app/graph.js
node --check app/app.js
node --check app/library.js
node --check desktop/main.js
node --check desktop/preload.js
node --check tests/graph.test.mjs
node --check playwright.config.mjs
node --check tests/e2e/atlas.spec.mjs

echo "[3/4] Running Node unit tests (TabulaGraph)..."
node --test tests/graph.test.mjs

echo "[4/4] Running Python unit & server integration tests..."
python3 -m unittest discover -s tests -p "test_*.py" -v

echo "All unit & schema checks passed."
