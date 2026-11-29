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
node --check tests/portraits.test.mjs
node --check tests/extract.test.mjs
node --check harness/lib/extract.mjs
node --check harness/lib/pipeline.mjs
node --check tests/pipeline.test.mjs
node --check desktop/make.js
node --check app/make-atlas.js
node --check harness/lib/portraits.mjs
node --check harness/lib/factcheck.mjs
node --check harness/lib/domain.mjs
node --check harness/lib/common.mjs
node --check tests/factcheck.test.mjs
node --check harness/lib/epub.mjs
node --check harness/lib/layout.mjs
node --check harness/lib/validate.mjs
node --check tests/parity.test.mjs
node --check playwright.config.mjs
node --check tests/e2e/atlas.spec.mjs

echo "[3/4] Running Node unit tests (TabulaGraph, portrait matcher, PDF headings, domain fact-check)..."
node --test tests/graph.test.mjs tests/portraits.test.mjs tests/extract.test.mjs tests/pipeline.test.mjs tests/factcheck.test.mjs tests/parity.test.mjs

echo "[4/4] Running Python unit & server integration tests..."
python3 -m unittest discover -s tests -p "test_*.py" -v

echo "All unit & schema checks passed."
