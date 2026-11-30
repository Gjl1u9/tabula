<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/logo-light.svg" />
    <img alt="Tabula — Visual Reading Atlas" src="docs/assets/logo-light.svg" width="420" />
  </picture>
</p>

<p align="center">
  <strong>Read with a map in front of you.</strong><br />
  A local-first visual reading atlas for books, papers, and knowledge domains.
</p>

<p align="center">
  <a href="https://tabula-atlas.pages.dev">Website &amp; Downloads</a> ·
  <a href="#get-started">Get Started</a> ·
  <a href="#generate-an-atlas">Agent Skill</a> ·
  <a href="#keyboard-shortcuts">Shortcuts</a> ·
  <a href="docs/SPEC.md">Atlas Spec</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

**Tabula** turns dense books, research papers, and entire disciplines into quiet, navigable conceptual maps—so you can see how ideas descend, branch, and connect before and while you read.

<p align="center"><img src="docs/assets/atlas-chart.png" alt="The Tabula desktop app showing the What Is Real? atlas in the Chart edition, with Bohm’s Pilot-Wave Interpretation open in the Folio" width="900" /></p>

Rather than acting as another note editor or cloud SaaS workspace, Tabula separates **reading** from **generation**: pair the offline Desktop Reader with the open **Tabula Agent Skill** in your own AI agent, and every atlas lives as a plain JSON file on your machine.

## Highlights

- **Books & Domains in one reader** — Map a single book or paper (`source` mode, with chapters, figures, and verbatim verified quotes) or survey an entire discipline (`domain` mode, with curated primary readings and a local Reference Shelf).
- **Five archival print editions** — Switch freely between `Atlas`, `Plate`, `Blueprint`, `Chart`, and `Folio`, alongside a clean Light/Dark library workspace.
- **Keyboard-native exploration** — Move spatially across concepts with arrow keys, retrace your reading trail, jump via quick search, and track read progress locally.
- **Local-first & zero lock-in** — Every atlas is a single `.atlas.json` file stored in `~/Documents/Tabula/atlases/`. Drop a file in and Tabula updates live—no accounts, no API keys, no telemetry.

---

## Get Started

### 1. Run the Desktop App

Download the latest build for **macOS**, **Windows**, or **Linux** from [GitHub Releases](https://github.com/Gjl1u9/tabula/releases), or launch directly from source:

```bash
git clone https://github.com/Gjl1u9/tabula.git
cd tabula
npm install
npm run desktop
```

Prefer running in your browser without Electron? Start the zero-dependency local preview server:

```bash
python3 server.py
# Open http://localhost:8768/library.html
```

### 2. Install the Agent Skill

Tabula ships with a self-contained Agent Skill, [`tabula-atlas`](plugins/tabula/skills/tabula-atlas/), that extracts books (EPUB/PDF), lays out regions and dependencies, verifies quotes verbatim against source text, and writes directly to your local Tabula folder. It is packaged as the `tabula` plugin for Claude Code and Codex. Helper scripts require only the Python 3.9+ standard library (`pypdf` or `pdftotext` for PDF input).

| Agent | Install (in a terminal) |
| :--- | :--- |
| **Claude Code** | `claude plugin install tabula --marketplace Gjl1u9/tabula` |
| **Codex** | `codex plugin marketplace add Gjl1u9/tabula && codex plugin add tabula@tabula` |
| **Other agents** (Gemini CLI, Cursor, Antigravity, …) | `npx skills add Gjl1u9/tabula` |

Start a new agent session afterwards. Inside Claude Code you can also run `/plugin marketplace add Gjl1u9/tabula` and then `/plugin install tabula@tabula`. To install by hand, copy [`plugins/tabula/skills/tabula-atlas/`](plugins/tabula/skills/tabula-atlas/) into your agent's skills folder.

<a id="generate-an-atlas"></a>

### 3. Generate Your First Atlas

Open your agent and ask for either a single source or a broader field:

```text
Make a Tabula atlas of ~/Books/origin-of-species.epub
```

```text
Build a Tabula domain atlas of modern economics from 1870 to 2020
```

Your agent saves the validated file to `~/Documents/Tabula/atlases/<id>.atlas.json`, and Tabula Desktop opens it automatically.

---

## Keyboard Shortcuts

| Action | Atlas View | Library |
| :--- | :--- | :--- |
| Quick search / filter | `⌘K` / `/` | `⌘K` / `/` |
| Spatial node navigation | `↑` `↓` `←` `→` | `↑` `↓` / `Enter` |
| Previous / next in trail | `[` / `]` | `[` / `]` |
| Toggle Read mark | `M` *(or right-click node)* | — |
| Fit full atlas to frame | `0` | — |
| Return to Library | `⌘L` | — |
| Shortcuts help | `?` | `?` |

*(On Windows and Linux, use `Ctrl` in place of `⌘`.)*

---

## Development & Specs

```bash
# Run unit, schema, validator & server tests (zero third-party deps)
./scripts/run_unit_tests.sh

# Desktop headless smoke test
npm run desktop:smoke

# Package desktop app for current OS
npm run desktop:pack
```

- [docs/SPEC.md](docs/SPEC.md) — Atlas v1 data & product specification
- [docs/DESIGN.md](docs/DESIGN.md) — Visual design system & five print editions
- [schema/atlas.schema.json](schema/atlas.schema.json) — Canonical JSON Schema
- [AGENTS.md](AGENTS.md) — Contributor & agent invariants

## License

[MIT](LICENSE)
