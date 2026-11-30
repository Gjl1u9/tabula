# Tabula — Agent Handoff Brief

**Date**: 2026-11-29
**Repository**: `/Users/andrew/Desktop/tabula` (`git@github.com:Gjl1u9/tabula.git`, branch `main`)
**Verified Baseline Commit**: `28f3aa7` (all 25 unit/schema/changelog tests, Electron smoke test, and `desktop:pack` passing)

> **First Step for Next Agent**: Read `AGENTS.md`, `CHANGELOG.md`, and `docs/DESIGN.md` before making changes. Follow the **Keep a Changelog** rule in `AGENTS.md` (update `## [Unreleased]` in `CHANGELOG.md` before committing meaningful changes) and keep all communication strictly neutral and objective in Traditional Chinese (no exclamation marks or emotional phrasing).

---

## 1. Current Product State (Complete & Verified)

Tabula is a local-first visual reading atlas for structured guided orientation across single sources (`mode: "source"`) and knowledge domains (`mode: "domain"`).

### What Is Built & Verified
- **Canonical Spec & Validation**:
  - `schema/atlas.schema.json`, `docs/SPEC.md`, `scripts/validate_atlas.py` (supports verbatim source-excerpt verification against extracted `.txt` corpora).
  - Pure graph & storage modules: `app/graph.js` (single-mode highlight resolver, 1-hop/deep lineage, dynamic 2..6 region geometry, domain era timeline math, 2D spatial `findDirectionalNode`), `app/storage.js` (IndexedDB on Web; transparent IPC bridge to local folder on Electron).
- **Atlas Reference Viewer (`app/index.html`, `app/styles.css`, `app/app.js`)**:
  - 5 print editions: `Atlas` (`antique`), `Plate` (`plate`), `Blueprint` (`blueprint`, dark), `Chart` (`chart`, dark), `Folio` (`folio`).
  - Smooth 60fps interaction: persistent SVG DOM pools (`edgeDomPool`, `nodeDomPool`), GPU-composited `#camera-group` `translate3d` camera glide, local visible-edge hover highlight with high-contrast inverted tooltip, zero-flash CSS `@view-transition` cross-page continuity (Dark Library inherits dark `Chart` edition by default).
  - Full keyboard navigation: `⌘K`/`/` quick search, `↑ ↓ ← →` 2D spatial concept navigation, `[`/`]` visited trail, `⌘L` return to Library, `M` toggle Read, `0` fit frame, `?` K1 tactile keycaps modal (`Ctrl+` auto-substituted on Windows/Linux).
- **Library Workspace (`app/library.html`, `app/library.css`, `app/library.js`)**:
  - Curated Desk 3-pane layout (`44px` aligned top rule, unified Tabula geometric compass mark + `favicon.svg`, `Cinzel` headers + `Inter` tabular metadata — zero monospace UI labels).
  - Quiet chrome: zero technical metadata (`v1.0` / paths / `IndexedDB` removed), F3 header-crossfade collapsible search (`🔍` → full-width bar, no `Esc` chip), single `☀ / ☾` theme toggle, inspector `⋯` overflow menu for `Export JSON`/`Export CSV`/`Delete`, Library `?` shortcuts modal + `↑`/`↓`/`Enter`/`[`/`]` keyboard navigation.
  - Opt-in `Reference Shelf`: strictly domain `readings[]` (never self-bookmarks `source` atlases), auto-hides per-atlas sub-tree when saved works span < 2 domain atlases, undoable `Remove` via inverted Undo toast.
- **Electron Cross-Platform Desktop App (`desktop/main.js`, `desktop/preload.js`)**:
  - Serves `app/` and APIs over privileged `tabula://app/` protocol (zero open TCP ports).
  - Real local folder archive (`~/Documents/Tabula/atlases/`) with `fs.watch` live reload, atomic file save/delete, macOS `hiddenInset` (`94–96px` clearance), external `https://` links delegated to system browser.
  - Cross-platform app icons (`build/icon.svg`, `icon.png`, `icon.icns`, `icon.ico`), 3-platform `electron-builder` config in `package.json` (`mac` dmg/zip, `win` nsis/portable, `linux` AppImage/deb), and 3-platform GitHub Actions release CD (`.github/workflows/release.yml`) reading release notes via `scripts/extract_changelog.py`.
- **Three Verified Example Atlases (`examples/`)**:
  - `examples/what-is-real/atlas.json`: `source`, 4 regions, 30 nodes (22 EPUB-verified excerpts), 58 edges, 14 chapters, 18 figures + portraits.
  - `examples/economics/atlas.json`: `domain`, 4 regions, 4 timeline eras (`1750–2025`), 25 nodes, 32 edges, 14 readings (incl. externally verified authoritative `article` URLs), 21 figures.
  - `examples/six-math-essentials/atlas.json`: `source` (Terence Tao, 2026), 6 regions, 30 nodes (30/30 EPUB-verified excerpts), 45 edges, 8 chapters, 25 figures.

---

## 2. Locked Product & Design Decisions (Do Not Re-Litigate)

1. **Commercial & Generation Tiering**:
   - **Free / Open-Source Tier (Immediate Focus)**: Tabula Desktop Reader + Official Skill/Plugin (`plugins/tabula/skills/tabula-atlas/`) executed inside users' own AI agent harnesses (Claude Code / Codex / Antigravity / Gemini CLI). Skill writes validated `.atlas.json` directly into `~/Documents/Tabula/atlases/`, which Tabula auto-loads via `fs.watch`.
   - **Paid Tier (Future)**: App-integrated BYOK API Key / hosted one-click generation harness for non-CLI readers. Never piggyback consumer OAuth tokens (`~/.claude/`, Gemini CLI OAuth) inside Tabula (see `AGENTS.md` Invariant #7).
2. **UI & Editorial Invariants**:
   - English-only system UI chrome (`<html lang="en">`); atlas content renders in its dataset language.
   - Zero implementation/debug metadata in primary workspace chrome (no version badges, filesystem paths, storage engine names, or dropzone banners).
   - No monospace (`JetBrains Mono`) on UI labels, kickers, buttons, keycaps, or prose captions.
   - Neutral, objective editorial tone (no hype, no exclamation marks in prose or assistant replies).
   - Auto-commit workflow: Once changes pass `./scripts/run_unit_tests.sh` (and relevant browser/Electron verification), commit and push directly to `origin main` (`.githooks/pre-push` runs automatically).

---

## 3. Recommended Next Work (In Priority Order)

### Priority 1 — Build & Verify Official Skill / Plugin (`plugins/tabula/skills/tabula-atlas/`) — Done (2026-11-29)
> Built and verified end to end: the extractor reproduces 30/30 and 22/22 verified excerpts for the two source examples, and a new *Gödel's Proof* atlas (33 nodes, 33/33 verified excerpts) was generated into `~/Documents/Tabula/atlases/` and loaded by the desktop app. The PDF path has not been run here (no `pypdf` / `pdftotext` installed), and domain mode has not had a live end-to-end run. The plan below is kept for reference.

Package our proven generation methodology into a reusable, agent-agnostic Skill so any Claude Code / Codex / Antigravity user can generate verified atlases directly into Tabula:
- `plugins/tabula/skills/tabula-atlas/SKILL.md`:
  - **Mode A (`source` — Books / Papers)**: Extract text via bundled script → parallel chapter reading → author Spec v1.0 JSON (2..6 regions, non-overlapping coords avoiding bottom-left compass rose `cx=252,cy=735` & cartouche `x=64..444,y=886..1056`) → verify 100% verbatim quotes with `scripts/validate_atlas.py <out> <extracted_txt_dir>` → save directly to `~/Documents/Tabula/atlases/<id>.atlas.json`.
  - **Mode B (`domain` — Knowledge Domains)**: Draft timeline eras (2..6), regions (2..6), nodes with `year`, and curated `readings[]` (strictly authoritative `article` policy from `AGENTS.md` #5) → run mandatory second-layer fact-check & external URL verification pass → validate via `scripts/validate_atlas.py` → save to `~/Documents/Tabula/atlases/<id>.atlas.json`.
- `plugins/tabula/skills/tabula-atlas/scripts/extract_source.py`: Zero-dependency EPUB extractor (plus clean PDF extraction support using `pypdf`/`pdftotext` fallback) outputting numbered `.txt` chapter files compatible with `scripts/validate_atlas.py`.
- Register `plugins/tabula/skills/tabula-atlas/SKILL.md` in `AGENTS.md` Task Router and document installation in `README.md`.

### Priority 2 — Product Landing Page & First Official Release (`v0.2.0`)
- Create a clean archival static landing page (e.g. `site/` or GitHub Pages) showcasing Tabula's positioning, 5 print editions, live interactive web demo (`app/`), 3-platform desktop download links (from GitHub Releases), and 1-step Skill setup.
- Cut the first desktop release: move `CHANGELOG.md` `## [Unreleased]` into `## [0.2.0] - YYYY-MM-DD`, bump `package.json` `version` to `"0.2.0"`, commit, and push tag `v0.2.0` to trigger `.github/workflows/release.yml` across macOS, Windows, and Linux.

### Priority 3 — Small Polish Backlog (Optional / As Requested)
1. **Inline `` `code` `` rendering in `renderProse()` (`app/app.js`)**: Currently `renderProse()` formats `***`, `**`, and `*`, leaving inline backticks (e.g. `` `x = 0` `` in *Six Math Essentials*) literal. Adding subtle `<code>` formatting improves math/technical readability.
2. **Offline Font Bundling (`app/fonts/`)**: Currently Google Fonts CDN is used; bundling WOFF2 subsets (`Cinzel`, `Cormorant Garamond`, `Inter`, `JetBrains Mono`) ensures 100% offline visual fidelity in Electron.
3. **Optional Sidebar Folder Icon Cleanup**: Confirm with user whether to keep the quiet bottom-left `Open Local Atlas Folder` icon in Electron or rely solely on macOS `File → Open Local Atlas Folder…` (`⌘⇧O`).
4. **Optional Portraits for *Six Math Essentials***: Currently 25 mathematicians render with crisp initial badges; public-domain portraits can be added under `examples/six-math-essentials/portraits/` if desired.

---

## 4. Verification & Development Commands

```bash
cd /Users/andrew/Desktop/tabula

# Fast verification suite (runs automatically on git push via .githooks/pre-push)
./scripts/run_unit_tests.sh

# Validate an atlas against extracted source text (verbatim excerpt check)
python3 scripts/validate_atlas.py <path/to/atlas.json> <extracted_txt_dir>

# Local Web viewer server
python3 server.py --port 8768

# Electron desktop app
npm run desktop        # Interactive desktop launch (watches ~/Documents/Tabula/atlases)
npm run desktop:smoke  # Headless-safe automated Electron smoke check
TABULA_SMOKE_ATLAS=<id> TABULA_SMOKE_SHOT_DIR=<dir> npm run desktop:smoke  # Open a given atlas (example or archive folder) and save screenshots
npm run desktop:pack   # Unpacked macOS .app verification in dist/
npm run desktop:dist   # Full installer build for current OS

# Extract release notes from CHANGELOG.md
python3 scripts/extract_changelog.py 0.1.0
```
