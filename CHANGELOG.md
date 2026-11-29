# Changelog

All notable changes to Tabula will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Experimental generation harness (`harness/`)**: A non-agent Messages API pipeline (extract → per-section read → design → batched write → assemble) as the prototype for in-app BYOK `Make Atlas`. It caches responses by request hash, records per-stage token cost, has a `--mock` mode for keyless plumbing tests, and shares the skill's format rules, scripts, and preferences file. Runs are logged in `docs/HARNESS-EXPERIMENTS.md`. Supports OpenAI (`gpt-*`, Responses API) and Anthropic (`claude-*`) models, extracts PDFs in JS with pdf.js (no Python), and takes excerpts from first/last-word anchors cut from the local text, so the model never reproduces book passages.
- **Tabula Atlas Skill (`skills/tabula-atlas/`)**: Agent-agnostic Skill that generates validated atlases straight into the desktop archive folder. It covers source mode (EPUB/PDF extraction, full reading, verbatim excerpt verification) and domain mode (drafting plus a mandatory second-layer fact-check). It bundles `extract_source.py` (standard-library EPUB extractor with TOC-aware section titles and footnote-marker cleanup, plus `pypdf` / `pdftotext` PDF support), `layout_atlas.py` (deterministic coordinates that clear the compass rose and cartouche), and standalone copies of the validator and schema. Onboarding picks the mode from the input (a file means source mode; a topic means domain mode) and asks once for content language, audience (`intro` by default, or `advanced`), map scale, and figures, remembering the answers in `~/Documents/Tabula/preferences.json`.
- **Skill clarifications from a fresh-session test**: The extractor marks each EPUB image in place (`[Image: <alt>]`) and counts images per section, so figures and typeset formulas are no longer dropped without notice. The skill now defines which front matter becomes a chapter, the `Ch. N` label form, chapters without a primary landmark, the absence of an excerpt quota, how lengths are counted, `"figures": []` when no one is listed, and a 900-word cap on reader reports.
- Electron desktop shell (`desktop/main.js`, `desktop/preload.js`) serving Tabula over the privileged `tabula://app/` protocol with macOS inset titlebar alignment and external link delegation to the system browser.
- Local-folder archive (`~/Documents/Tabula/atlases/`) with live `fs.watch` auto-reload, Finder folder shortcut, and direct `.atlas.json` file persistence in desktop mode.
- Zero-dependency `scripts/extract_changelog.py` helper and cross-platform `.github/workflows/release.yml` CD pipeline building macOS (`.dmg`/`.zip`), Windows (`.exe` NSIS/portable), and Linux (`.AppImage`/`.deb`) packages from `v*.*.*` tags, paired with custom cartographic app icons (`build/icon.icns`, `build/icon.ico`, `build/icon.png`) and automatic `⌘` / `Ctrl+` shortcut labels.

### Changed
- **Stricter Validator (`scripts/validate_atlas.py`)**: Now enforces `atlas.schema.json` (required and unknown keys, types, enums), canvas layout (bounds, compass and cartouche clearance, minimum node spacing), edge hygiene (no isolated nodes, self-loops, or duplicate edges), and `Primary` chapter coverage in source mode. It also reports how many verified excerpts were matched.
- **Desktop Smoke Test**: `TABULA_SMOKE_ATLAS=<id>` opens any atlas from the examples or the archive folder in the viewer step, which now checks that the rendered title, node, region, and edge counts match the atlas data instead of fixed numbers.
- **Quiet Library Chrome**: Removed technical metadata (`v1.0`, local path / IndexedDB colophon), consolidated sidebar utilities into a single quiet bottom icon strip (`Import`, desktop `Open Folder`, and a single `☀ / ☾` theme toggle), moved inspector `Export JSON` / `Export CSV` / `Delete` into a header `⋯` overflow menu, and increased macOS `hiddenInset` traffic-light clearance (`94–96px`).
- **Collapsible Header-Crossfade Filter (`F3`)**: Replaced the static Library search box with a quiet `🔍` icon that smoothly crossfades the topbar into a full-width filter bar on click or `/` press.
- **Keyboard Shortcuts (`K1`) & Navigation**: Upgraded keycaps to tactile engraved `Inter` chips, separated pointer gestures into borderless italic labels, added 2D spatial arrow-key (`↑ ↓ ← →`) concept navigation and `⌘L` return-to-Library shortcut in Atlas, added a Library `?` shortcuts modal with `↑ ↓` / `Enter` / `[ ]` navigation, removed redundant `Esc` chip from the F3 filter bar, and standardized all system UI chrome and empty states to English.

### Fixed
- `validate_atlas.py` reported `VALID` when the source text directory was missing or empty, silently skipping excerpt verification; this is now an error.
- Hovering a node right after opening an atlas showed no lineage highlight until a node had been opened and closed once: `init()` overwrote the highlight mode with the atlas kind. The desktop smoke test now checks first-load hover.
- `server.py` now sends `Cache-Control: no-store` for static files, so edited scripts are never served stale during local preview.
- Camera zoom animations (`0` fit to frame, node fly-to, wheel zoom) dropped frames because every scale change re-laid out all SVG labels. The camera now moves an HTML wrapper (`#camera-layer`) on the compositor: Layout per fit animation fell from 225 ms to 0.2 ms, and keypress-to-first-frame latency from 221 ms to 30 ms. As a side effect, viewport metrics are no longer measured mid-intro, which had offset folio-open framing and wheel-zoom anchoring by about 2%.

## [0.1.0] - 2026-11-29

### Added
- **Tabula Atlas Spec v1.0 & Validator**: Canonical JSON Schema (`schema/atlas.schema.json`), `scripts/validate_atlas.py` with verbatim source-excerpt verification, and pure graph/storage modules (`app/graph.js`, `app/storage.js`).
- **Five Curated Print Editions**: `Atlas` (`antique`), `Plate` (`plate`), `Blueprint` (`blueprint`), `Chart` (`chart`), and `Folio` (`folio`) with dynamic 2..6 region geometry and domain-mode segmented era timelines.
- **Curated Desk Library Workspace (`app/library.html`)**: Three-pane desktop layout with `44px` aligned headers, inline live SVG topology plates, opt-in `Reference Shelf` (domain readings only) with undoable removal, structured `/` search, drag-and-drop `.atlas.json` import, and decoupled neutral Light / Dark theme.
- **Smooth Rendering & Navigation**: Persistent SVG DOM pools (`edgeDomPool`, `nodeDomPool`), GPU-composited `#camera-group` `translate3d` camera glide, local visible-edge hover highlight with inverted contrast tooltip, and zero-flash CSS `@view-transition` cross-page continuity with dark-edition inheritance.
- **Three Verified Example Atlases**:
  - `What Is Real?` (Adam Becker, `mode: "source"`, 4 regions, 30 nodes, 22 EPUB-verified excerpts, 14 chapters, 18 figures).
  - `Economics` (`mode: "domain"`, 4 regions, 4 timeline eras, 25 nodes, 14 readings with externally verified authoritative articles, 21 figures).
  - `Six Math Essentials` (Terence Tao, `mode: "source"`, 6 regions, 30 nodes, 30 EPUB-verified excerpts, 8 chapters, 25 figures).
- **Automated Verification**: `pre-push` hook running `scripts/run_unit_tests.sh` (schema checks, JS syntax checks, Node unit tests, Python unit & server integration tests) plus on-demand Playwright E2E suite.
