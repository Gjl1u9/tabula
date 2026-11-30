# AGENTS.md — Tabula Development Guide & Router

Tabula is a local-first visual reading atlas for structured guided orientation across books, papers, and knowledge domains.

---

## 1. Product Invariants (Non-Negotiable)

1. **Global Orientation, Not PKM**: Tabula is a read-first visual guide upstream of note-taking tools. Do not add rich-text editors, bi-directional note blocks, user note sync, or gamification.
2. **Neutral, Objective Editorial Tone**: All reading guides, node prose, and assistant communication must remain calm, factual, and analytical—no hype, no emotional filler, no exclamation marks in prose.
3. **Single-Source Grounding (`mode: "source"`)**: Every claim, concept, and figure relationship must trace to the source text. Never fabricate quotes or events. Any `excerpt` marked `verified: true` must pass verbatim verification via `scripts/validate_atlas.py`.
4. **Two-Layer Verification (`mode: "domain"`)**: Domain-exploration atlases may be drafted from model knowledge, but must undergo a second-layer verification pass (e.g., dedicated subagent researching authoritative sources) before publication.
5. **Authoritative Reading Sources (`readings[]`)**: Any `article` entry must come from a primary originator/lecture (e.g., Nobel Lecture, AEA Presidential Address), authoritative academic review/institution (e.g., *SEP*, *JEP*, *NBER*, *IMF*, *VoxEU*), or vetted editorial science/tech publication (e.g., *Quanta*, *ACM Queue*, *The Economist*). Exclude SEO farms, generic secondary blog summaries, and Wikipedia. Never guess `url`; verify every URL externally. (Figure portraits from Wikimedia Commons are images with a `portrait_credit`, not readings; this rule does not cover them.)
6. **Single Source of Truth**: Relationships are stored once (`edges[]`, `nodes[].figure_ids`, `chapters[].primary_node_ids / referenced_node_ids`); reverse indices are derived at runtime.
7. **Compliant Generation Paths (No Consumer OAuth Piggybacking)**: Any built-in `Make Atlas` generator must authenticate solely via standard **BYOK API Keys** (Gemini AI Studio / Anthropic Console / OpenAI Platform / OpenRouter / local Ollama). Never build custom consumer OAuth flows or harvest/proxy consumer CLI tokens (`~/.claude/`, Gemini CLI OAuth) inside Tabula; subscription-based generation is served strictly via standalone Skills executed inside vendors' own official CLIs.
8. **English-Only System Chrome & Zero Implementation Metadata**: All application UI chrome (navigation, buttons, empty states, toasts, modals, tooltips, menus) must default to English (`<html lang="en">`); only atlas content (`nodes`, `edges`, `chapters`, `figures`) renders in the dataset's authored language. Never surface technical metadata (version tags like `v1.0`, filesystem paths, storage engine names like `IndexedDB`, or passive dropzone instructional text) in primary workspace chrome.

---

## 2. Canonical Terms & Deprecated Names

| Canonical Term | Meaning | Deprecated / Do Not Use |
| :--- | :--- | :--- |
| `Atlas` / `Plate` / `Blueprint` / `Chart` / `Folio` | The five supported print editions (`antique`, `plate`, `blueprint`, `chart`, `folio`) | `Swiss`, `Washi`, `Transit` |
| `Region` | Dynamic spatial zone (`2..6` per atlas, `regions[]`) | Hardcoded 4-continent assumption |
| `Node` | Single concept or argument landmark (`nodes[]`) | `Event` (in schema/docs) |
| `Edge` (`strong` / `weak`) | Top-level directed dependency (`edges[]`) | Nested `links[]`, 3-tier `weight 1/2/3`, `Core/Major/Echo` |
| `Primary` / `Referenced` | Chapter ↔ Node relationship (`primary_node_ids`, `referenced_node_ids`) | `Core` / `Callbacks & Threads` |
| `chapter.group` | Optional static grouping label inside `Chapters` drawer only | Map-level `PART` dropdown or `part` highlight mode |
| `Figure` | Optional person/voice (`figures[]`) | `people[]` in Spec-v1 JSON |
| `Excerpt` | Optional verbatim quote on a node (`excerpt?`) | Mandatory `primary_quote` |
| `Folio` | Resizable right-hand reading drawer | — |

---

## 3. Task Router

Read only the document relevant to the current task before making edits:

| Task Area | Reference |
| :--- | :--- |
| Schema, highlight state machine, visual semantics, keyboard shortcuts | `docs/SPEC.md` |
| Print editions (`Atlas` / `Plate`), color tokens, layout & component rules | `docs/DESIGN.md` |
| Known performance traps, CSS specificity bugs, and architecture gotchas | `docs/PITFALLS.md` |
| Recent changes, release history, and agent handoff context | `CHANGELOG.md` |
| Canonical JSON validation contract | `schema/atlas.schema.json` |
| Pure graph traversal, state resolver, and region geometry | `app/graph.js` |
| UI rendering, camera, and DOM event wiring | `app/app.js`, `app/styles.css`, `app/index.html` |
| Electron desktop shell, `tabula://` protocol, and local folder watcher | `desktop/main.js`, `desktop/preload.js` |
| Atlas generation Skill (source extraction, layout, verification, domain fact-check) | `plugins/tabula/skills/tabula-atlas/SKILL.md` |
| Claude Code / Codex plugin packaging of the skill | `plugins/tabula/.claude-plugin/plugin.json` (Claude Code), `plugins/tabula/plugin.json` (Codex), marketplaces `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json` |
| Generation pipeline (shared by the CLI harness and the app) and its run log | `harness/lib/pipeline.mjs`, `harness/run.mjs`, `docs/HARNESS-EXPERIMENTS.md` |
| Domain atlases: draft, second-layer fact-check (database lookups, web search, URL checks) | `harness/lib/domain.mjs`, `harness/lib/factcheck.mjs` |
| Desktop Make Atlas: keys (safeStorage), model catalog, jobs, and its Library UI | `desktop/make.js`, `app/make-atlas.js`; mock test `scripts/make_smoke.sh <epub-or-pdf>` |
| Product page (downloads, first steps) and its Cloudflare Pages deploy | `site/public/index.html`, `site/README.md`, `scripts/build_site.mjs` (web reader at `/read`) |
| Product page demo loop and promo video (open-licensed English example atlases in `video/atlases/`) | `video/promo/index.html`, `video/promo/promo.js`, `video/stills.mjs`, `video/promo/publish.mjs` (copies to `site/public/demo/`), `video/promo/render.mjs` (MP4) |

*Skills*: Register new skills under `plugins/tabula/skills/` in this router rather than expanding `AGENTS.md`. `plugins/tabula/skills/tabula-atlas/scripts/validate_atlas.py` and `plugins/tabula/skills/tabula-atlas/schema/atlas.schema.json` are byte-identical copies of `scripts/validate_atlas.py` and `schema/atlas.schema.json` so the skill installs standalone: edit the repo files, then copy them over (`tests/test_skill.py` enforces this). The desktop app runs JS ports of the skill's EPUB extraction, layout and validation (`harness/lib/epub.mjs`, `layout.mjs`, `validate.mjs`) so it needs no Python; change both sides together (`tests/parity.test.mjs` requires identical results).

---

## 4. Development & Test Workflow

- **Branching**: Direct commits to `main` are allowed in v1.x (no PR required), gated by `.githooks/pre-push`.
- **Enable Git Hooks (once per clone)**:
  ```bash
  git config core.hooksPath .githooks
  ```
- **Fast Verification Suite (runs automatically on `git push`)**:
  ```bash
  ./scripts/run_unit_tests.sh
  ```
- **On-Demand Browser E2E Suite (manual or future CI/CD)**:
  ```bash
  npm run test:e2e
  ```
- **Desktop App (Electron)**:
  ```bash
  npm run desktop       # Launch local Electron app (watches ~/Documents/Tabula/atlases)
  npm run desktop:dist  # Package distributable macOS app / DMG into dist/
  ```
- **Changelog Rule (Keep a Changelog + SemVer)**:
  - Before committing any meaningful user-facing, architectural, or data-format change, add a concise bullet under `## [Unreleased]` (`Added` / `Changed` / `Fixed` / `Removed`) in `CHANGELOG.md`. Skip trivial typo/formatting commits.
  - On release (PR or version tag `vX.Y.Z`), move `## [Unreleased]` entries into `## [X.Y.Z] - YYYY-MM-DD`, bump `version` in `package.json`, `plugins/tabula/plugin.json` and `plugins/tabula/.claude-plugin/plugin.json` (`tests/test_skill.py` checks they match), and keep an empty `## [Unreleased]` header at top. CD extracts release notes via `python3 scripts/extract_changelog.py <version>`.
- **Bug & Performance Logging Rule**: Whenever a non-trivial performance, rendering, or architecture bug is resolved, append a concise `Symptom -> Root Cause -> Rule` entry to `docs/PITFALLS.md`. Do not log trivial typos.
