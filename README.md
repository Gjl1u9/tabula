# Tabula

**Tabula** is a local-first visual reading atlas for structured guided exploration of books, papers, and knowledge domains.

Rather than functioning as a general-purpose note-taking or PKM editor, Tabula focuses strictly on **global conceptual cartography**: mapping thematic regions, core ideas, weighted directional dependencies, source chapters, and key figures into an archival print-inspired interface.

## Core Design Principles

1. **Pure Guided Reading (No Note Editor)**: Focused on pre-reading orientation, mid-reading context lookup, and structural synthesis without duplicating PKM tools (Obsidian, Heptabase, etc.).
2. **Three Universal Primitives**: Every atlas is composed of **Regions** (dynamic thematic zones), **Nodes** (key concepts/arguments), and **Directional Edges** (`strong` / `weak` causal or logical links), indexed by **Chapters/Sections** and optional **Figures**.
3. **Single-Mode Highlight State Machine**: Only one map focus state (`overview`, `concept`, `chapter`, `figure`) is active at a time to eliminate conflicting highlight overlays.
4. **One Visual Symbol = One Semantic Meaning**: Every line weight, dot fill, and outer ring corresponds to exactly one structural state.
5. **Verifiable Grounding**: In single-source mode (`book` / `paper`), optional verbatim excerpts (`excerpt`) are programmatically verified against source text.

## Repository Structure

```text
tabula/
├── docs/
│   └── SPEC.md                  # Formal v1 Product, Data & Visual Specification
├── schema/
│   └── atlas.schema.json        # Canonical JSON Schema (Draft 2020-12)
├── scripts/
│   ├── validate_atlas.py        # Schema, referential integrity & excerpt validator
│   └── migrate_example.py       # Converter from markdown prototype to canonical JSON
├── app/                         # Zero-dependency Spec-v1 reference viewer
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── examples/
│   └── what-is-real/            # Verified single-book example (Adam Becker, What Is Real?)
│       ├── atlas.json
│       └── portraits/
└── server.py                    # Lightweight local preview server (zero third-party deps)
```

## Quick Start

```bash
# Validate the example atlas against schema/atlas.schema.json
python3 scripts/validate_atlas.py examples/what-is-real/atlas.json

# Launch local reference viewer
python3 server.py
# Open http://localhost:8768
```

## Documentation

- Read the full v1 specification in [docs/SPEC.md](docs/SPEC.md).
- Inspect the machine-readable schema in [schema/atlas.schema.json](schema/atlas.schema.json).

## License

MIT
