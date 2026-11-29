# Tabula

**Tabula** is a local-first visual reading atlas for structured guided exploration of books, papers, and knowledge domains.

Rather than functioning as a general-purpose note-taking or PKM editor, Tabula focuses strictly on **global conceptual cartography**: mapping thematic regions, core ideas, weighted directional dependencies, source chapters, and key figures into an archival print-inspired interface.

## Core Design Principles

1. **Pure Guided Reading (No Note Editor)**: Focused on pre-reading orientation, mid-reading context lookup, and structural synthesis without duplicating PKM tools (Obsidian, Heptabase, etc.).
2. **Three Universal Primitives**: Every atlas is composed of **Regions** (`2..6` dynamic thematic zones), **Nodes** (key concepts/arguments), and **Directional Edges** (`strong` / `weak` causal or logical links), indexed by **Chapters/Sections** and optional **Figures**.
3. **Single-Mode Highlight State Machine**: Only one map focus state (`overview`, `concept`, `chapter`, `figure`) is active at a time to eliminate conflicting highlight overlays.
4. **One Visual Symbol = One Semantic Meaning**: Every line weight, dot fill, and outer ring corresponds to exactly one structural state.
5. **Verifiable Grounding**: In single-source mode (`book` / `paper`), optional verbatim excerpts (`excerpt`) are programmatically verified against source text.

## Repository Structure

```text
tabula/
├── AGENTS.md                    # Core invariants, canonical terms, and task router
├── docs/
│   ├── SPEC.md                  # Formal v1 Product, Data & Visual Specification
│   ├── DESIGN.md                # Atlas & Plate visual design system
│   └── PITFALLS.md              # Known architectural & performance traps
├── schema/
│   └── atlas.schema.json        # Canonical JSON Schema (Draft 2020-12)
├── skills/
│   └── tabula-atlas/            # Agent Skill: generate verified atlases into the desktop archive
├── scripts/
│   ├── validate_atlas.py        # Schema, referential integrity, layout & excerpt validator
│   ├── migrate_example.py       # Converter from markdown prototype to canonical JSON
│   └── run_unit_tests.sh        # Fast zero-dependency unit & schema test runner
├── app/                         # Zero-dependency Spec-v1 reference viewer
│   ├── index.html
│   ├── styles.css
│   ├── graph.js                 # Pure graph traversal, state resolver & region layout
│   └── app.js                   # SVG renderer, camera & DOM wiring
├── tests/
│   ├── graph.test.mjs           # Node built-in unit tests for app/graph.js
│   ├── test_validator.py        # Python unit tests for validate_atlas.py
│   ├── test_server.py           # Local HTTP server integration tests
│   └── e2e/
│       └── atlas.spec.mjs       # On-demand / CI Playwright browser E2E suite
├── .githooks/
│   └── pre-push                 # Runs run_unit_tests.sh before every push
├── examples/
│   └── what-is-real/            # Verified single-book example (Adam Becker, What Is Real?)
│       ├── atlas.json
│       └── portraits/
├── playwright.config.mjs        # On-demand Playwright E2E configuration
├── package.json                 # Convenience scripts & optional Playwright devDependency
└── server.py                    # Lightweight local preview server (zero third-party deps)
```

## Quick Start

```bash
# Enable pre-push unit test hook (once per clone)
git config core.hooksPath .githooks

# Run fast unit, schema & server integration tests (zero third-party deps)
./scripts/run_unit_tests.sh

# Launch local reference viewer & 3-pane Library workspace
python3 server.py
# Library Workspace: http://localhost:8768/library.html
# Source Example:    http://localhost:8768/
# Domain Example:    http://localhost:8768/?atlas=economics
```

### Generate an Atlas with the Skill

`skills/tabula-atlas/` is a self-contained Agent Skill that runs inside your own agent CLI. It extracts an EPUB or PDF, builds the atlas, lays out the map, verifies every excerpt verbatim against the extracted text, and saves the result to `~/Documents/Tabula/atlases/<id>.atlas.json`, where the desktop app loads it automatically. Domain atlases go through a separate fact-check pass before saving.

```bash
# Claude Code: link the skill into your personal skills folder
ln -s "$(pwd)/skills/tabula-atlas" ~/.claude/skills/tabula-atlas
```

Then ask the agent, for example: *Make a Tabula atlas of ~/Books/godels-proof.epub*. Agents without skill support can be pointed at `skills/tabula-atlas/SKILL.md` directly. The scripts need Python 3.9+ and only the standard library; PDF input also needs `pypdf` or `pdftotext`.

### On-Demand Browser E2E Tests (Manual / Future CI)

```bash
npm install
npx playwright install chromium
npm run test:e2e
```

## Documentation

- Agent entry & invariants: [AGENTS.md](AGENTS.md)
- Formal v1 specification: [docs/SPEC.md](docs/SPEC.md)
- Visual design system (`Atlas` & `Plate`): [docs/DESIGN.md](docs/DESIGN.md)
- Architectural & performance pitfalls: [docs/PITFALLS.md](docs/PITFALLS.md)
- Canonical JSON Schema: [schema/atlas.schema.json](schema/atlas.schema.json)

## License

MIT
