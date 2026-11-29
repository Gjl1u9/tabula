# Tabula — Formal Specification (v1.0)

Status: v1.0 (Source + Domain Modes)  
Scope: Single-Source Guided Reading (`mode: "source"`) and Domain Exploration (`mode: "domain"`).

---

## 1. Product Positioning & Boundaries

Tabula is a **local-first visual reading atlas** designed for two distinct user intents:

1. **Single-Source Guided Reading (`mode: "source"`)**: Structural orientation and conceptual mapping for a specific book, academic paper, or monograph.
2. **Domain Exploration (`mode: "domain"`)**: Broad conceptual cartography across a discipline, combining geographic thematic `regions[]` (Y-axis) with essential literature `readings[]` (replacing `chapters[]`). The X-axis is either a segmented equal-width `timeline.eras[]` chronology (a history map, every node dated) or, without `timeline`, prerequisite depth from foundations to advanced topics (a concepts map, nodes undated).

### Explicit Non-Goals
- **No note-taking / PKM editor**: Tabula does not include rich-text editing, bi-directional block linking, daily journals, or workspace sync. It is a read-first companion upstream of tools like Obsidian or Heptabase.
- **No gamification or quizzes**: Reading progress is tracked solely through a minimal local read-state toggle (`Read` / `Unread`).
- **No forced chronological timeline axis**: In `mode: "source"`, layout represents thematic regions and conceptual/argumentative dependency rather than historical calendar years.

---

## 2. Canonical Data Model (`mode: "source"`)

All atlas instances must conform to `schema/atlas.schema.json`. To prevent drift, every relationship has a single source of truth; reverse indices are derived at runtime.

### 2.1 Top-Level Structure

| Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `schema_version` | `"1.0"` | Yes | Schema version identifier. |
| `meta` | `AtlasMeta` | Yes | Title, author, mode, source type, and language metadata. |
| `regions` | `Region[]` | Yes | Dynamic array of 2–6 thematic spatial zones. |
| `nodes` | `Node[]` | Yes | Core conceptual or argumentative landmarks. |
| `edges` | `Edge[]` | Yes | Standalone directed dependency graph (`strong` / `weak`). |
| `chapters` / `readings` | `Chapter[]` / `Reading[]` | Yes (mode-dependent) | `chapters[]` for `mode: "source"`, or `readings[]` (essential books & papers) for `mode: "domain"`, which may be empty when the reader asked for no recommended readings (the app then hides the Readings index). Both share identical `primary_node_ids` / `referenced_node_ids` semantics. |
| `timeline` | `{ eras: Era[] }` | Optional (`domain`) | Segmented chronological axis (`2..6` equal-width era bands with vertical meridian guides) for a history map in `mode: "domain"`. With a timeline, every node needs an integer `year`; without one (a concepts map), nodes are placed by prerequisite depth and carry no year. |
| `figures` | `Figure[]` | No (default `[]`) | Key people/voices in the source. If empty, the Figures index is hidden. |

### 2.2 Entities & Relationships

#### `Region` (Dynamic Spatial Zones)
- **Cardinality**: 2 to 6 regions per atlas (not hardcoded to 4). Determined organically by the source's thematic axes.
- **Fields**: `id`, `title`, `subtitle?`, `latin_title?` (optional display watermark for `Atlas` edition), `order`.
- **Ownership**: Each `Node` belongs to **exactly one** `region_id` (`1:N`).

#### `Node` (Concept / Argument Unit)
- **Fields**:
  - `id`: unique slug
  - `order`: integer sequence index
  - `title`: concise concept title
  - `region_id`: foreign key to `regions[].id`
  - `location_tag`: concise source location label displayed beneath the node on the canvas (e.g., `"Ch. 7"`, `"Sec. 3.2"`, `"Appendix"`). No decorative figure numbers (`Fig. XII`).
  - `figure_ids`: `string[]` — M:N foreign keys to `figures[].id` (single source of truth for Figure ↔ Node mapping).
  - `excerpt?`: **optional** verbatim source quote (`text`, `attribution?`, `location`, `verified: boolean`).
  - `content_md`: structured Markdown reading guide (supports both concise synthesis and multi-section long-form narratives).
  - `coords?`: optional `[x, y]` in `2200 × 1180` logical canvas space (when omitted, computed by deterministic layout).

#### `Edge` (Directed Conceptual Dependency)
- Stored as a standalone top-level array `edges[]` rather than nested inside `nodes`.
- **Fields**:
  - `from`: upstream `node.id`
  - `to`: downstream `node.id`
  - `strength`: `"strong" | "weak"` (strictly 2 tiers)
    - `strong`: direct causal link, necessary prerequisite, or pivotal argumentative turn (rendered as solid line).
    - `weak`: secondary influence, contrast, or indirect echo (rendered as thin dashed line).
  - `relation`: concise one-sentence description of the exact relationship.

#### `Chapter` (Source Structure — M:N with Nodes)
- **Fields**:
  - `id`, `order`, `label` (e.g., `"Chapter 7"`), `title`, `subtitle?`, `summary`
  - `group?`: **optional** structural grouping label (e.g., `"Part II: Quantum Dissidents"`).
    - **Rule**: `group` is strictly a static display/grouping label used inside the `Chapters` directory (section headers and directory-only list filter) and the Chapter detail header. It is **never** a map canvas control or map highlight mode.
  - `primary_node_ids`: `string[]` — concepts primarily established or introduced in this chapter (`Primary`).
  - `referenced_node_ids`: `string[]` — concepts from other chapters explicitly echoed, depended upon, or revisited here (`Referenced`).
- **Reverse Index**: A node's appearing chapters are derived at runtime from `chapters[]` (never duplicated on `Node`).

#### `Reading` (`mode: "domain"` — Essential Literature)
- Shares the exact `primary_node_ids` / `referenced_node_ids` / `group?` contract with `Chapter`, plus optional bibliographic metadata:
  - `kind?`: `"book" | "paper" | "essay" | "report" | "article"`
  - `year?`: original publication year
  - `source?`: publisher, journal, or authoritative platform (e.g., `"Nobel Prize Lecture"`, `"Journal of Economic Perspectives"`, `"Stanford Encyclopedia of Philosophy"`)
  - `url?`: verified public URL (`https://...`); must be externally verified during second-layer fact-checking (never guessed).
- **Article Authority Policy**: Entries with `kind: "article"` must originate from (1) primary originators/lectures, (2) authoritative academic reviews or research institutions (*SEP*, *JEP*, *NBER*, *IMF*, *VoxEU*, *Our World in Data*), or (3) vetted editorial science/technical publications (*Quanta Magazine*, *ACM Queue*, *The Economist*). Content farms, generic secondary blog summaries, and Wikipedia entries are excluded.

#### `Figure` (Key People — Optional)
- **Fields**: `id`, `order`, `name`, `role`, `summary_role?`, `bio_md`, `portrait?`, `portrait_credit?`.
- **`summary_role`**: starts with life years when known (`1815–1852 · Ch. 1`, `1955– · Part II`); the portrait step matches people by them.
- **`portrait`**: either a relative path served by the desktop app (`portraits/<file>`) or an embedded thumbnail (`data:image/jpeg|png|webp;base64,…`, at most 96 KB), so one `.atlas.json` stays complete when exported or imported.
- **`portrait_credit`** (`license`, `source_url`, `author?`, `license_url?`): required with an embedded portrait. Generated portraits come only from Wikimedia Commons under public domain, CC0, CC BY, or CC BY-SA, found through the person's Wikidata image (P18); the figure panel shows the credit under the portrait.
- **Reverse Index**: A figure's associated nodes and chapters are derived at runtime from `nodes[].figure_ids` and `chapters[]`.

### 2.3 Verbatim Excerpt Policy (`excerpt?`)
- `excerpt` is strictly **optional**. Include an excerpt only when the source contains a genuinely representative, standalone statement (a defining thesis, decisive historical quote, or core paper conclusion). Omit it for transitional or purely synthetic nodes.
- In `mode: "source"`, any included excerpt marked `verified: true` must pass programmatic substring verification against the extracted source text.

---

## 3. Highlight State Machine (Strict Single-Mode Rule)

To avoid overlapping, contradictory map highlights, the canvas operates as a **mutually exclusive state machine** with exactly four modes:

| Mode | Trigger | Highlighted on Map | Dimmed | Hover Behavior |
| :--- | :--- | :--- | :--- | :--- |
| `overview` | Initial load, closing drawer, or clicking a top Region tab | All nodes in active Region filter (`All` or 1 region) | Non-matching regions | Hovering a node previews its direct 1-hop Upstream/Downstream links |
| `concept` | Clicking any node on map or inside any list | Selected node + Upstream (Prussian blue) + Downstream (Crimson), respecting `Links: Direct \| Full` | All unrelated nodes & edges | Hover does **not** hijack focus |
| `chapter` | Selecting a chapter in `Chapters` | Chapter's `Primary` nodes (Crimson) + `Referenced` nodes (Amber) + edges between them | All other nodes & edges | Hover does **not** hijack focus |
| `figure` | Selecting a figure in `Figures` | All nodes referencing that figure (Brass ring) + internal edges | All other nodes & edges | Hover does **not** hijack focus |

### Transition Invariants
- Entering `concept`, `chapter`, or `figure` immediately clears the previous mode's overlays.
- Clicking a concept inside a Chapter or Figure view transitions cleanly to `concept` mode; pressing `[` or `Alt+←` restores the previous view and mode via the reading trail stack.
- Opening a directory list (`Chapters` or `Figures`) returns the canvas cleanly to `overview`.

---

## 4. Visual Semantics (One Symbol = One Meaning)

Every graphical cue on the canvas carries a single unambiguous meaning across all print editions:

| Visual Cue | Sole Semantic Meaning |
| :--- | :--- |
| Hollow ivory circle with solid border | Unread concept (neutral state) |
| Deep botanical-green filled circle with ivory `✓` + `✓` location prefix | Concept marked as **Read** (persisted locally) |
| Crimson filled circle + solid outer ring | Active selected **Concept** or active chapter's **Primary** concept |
| Pale amber circle + **dashed outer ring** | Active chapter's **Referenced** concept |
| Brass outer ring | Active **Figure** footprint |
| Solid edge line | `strong` dependency |
| Dashed edge line | `weak` dependency |
| Prussian blue edge / node | `Upstream` dependency (when in `concept` or `overview` hover) |
| Crimson edge / node | `Downstream` dependency (when in `concept` or `overview` hover) |

*Rule*: Decorative dashed rings on default nodes (formerly used in `Plate` prototype) are prohibited so dashed rings exclusively signal `Referenced` state.

---

## 5. Print Editions & Editorial UI Standards

### 5.1 Supported Editions
1. **`Atlas` (`antique`, Light)**: Warm cotton parchment, organic stippled regions, compass rose, barbed tangent-aligned Bezier arrows, classical serif typography (`Cinzel`, `Cormorant Garamond`, `Noto Serif TC`).
2. **`Plate` (`plate`, Light)**: 19th-century natural history engraving on cool rag paper, double-ruled specimen frames with diagonal copperplate hatching, phylogenetic S-branching curves, muted engraving palette. No arbitrary decorative `Fig. XII` numbering.
3. **`Blueprint` (`blueprint`, Dark)**: 19th-century architectural cyanotype on deep Prussian blue (`#16293a`), engineering grid, corner brackets, and registration crosshairs; ice-cyan upstream and warm amber downstream.
4. **`Chart` (`chart`, Dark)**: Engraved nocturne celestial chart on obsidian slate (`#15171c`), concentric antique-gold meridian arcs, muted night-mineral regions, and engraved star compass.
5. **`Folio` (`folio`, Light Minimal)**: Ultra-clean scholarly broadsheet on pure off-white paper (`#fcfbf8`), zero background fills or paper grain, divided strictly by horizontal rules and Roman section headings.

### 5.2 Chrome & Folio Layout Rules
- **Sharp architectural corners**: `border-radius: 0` on all panels, cards, inputs, and modals (circular geometry reserved for semantic markers/dots and portraits).
- **Compact chrome**: `44px` masthead, `24–26px` toolbar controls and utility icons (`Search`, `?` Shortcuts, `Export`).
- **On-canvas controls**: Top-left contains only a single `26×26px` fit-to-frame (`⌖`) button and `Links: Direct | Full` segmented switch (mouse wheel / trackpad handles zoom; no `+`/`−` stack and no `PART` dropdown). Bottom-left contains `Edition: Atlas | Plate | Blueprint | Chart | Folio` and local `✓ X / N` read counter.
- **Collapsible Reading Sections (Accordion)**: Inside Concept (`Upstream`, `Downstream`, `Chapters`) and Figure (`Associated Concepts`, `Connected Figures`) folios, relation lists default to **collapsed single-line headers** showing exact counts with a subdued right-end `[+]` / `[−]` square toggle box, expanding on click.
- **Minimal Read Toggle**: A single `24×24px` check-circle icon placed beside `×` in the Concept header, paired with right-click (`contextmenu`) or `Shift+Click` directly on any map node to toggle Read without opening the drawer.

### 5.3 Camera, Bounds & Performance Requirements
- **Strict Frame Clamping**: Zoom clamped to `[1.0, 2.8]`; pan clamped to the map's outer frame boundaries (automatically accounting for open/resized folio width so rightmost nodes remain reachable).
- **Smooth Animated Transitions**: All jumps (`panToCoords`, `frameNodes`, `resetCamera`) use `requestAnimationFrame` eased interpolation (~`420ms`) cancelled immediately by user drag or wheel input.
- **Cursor-Centered Zoom & 1:1 Panning**: Wheel zoom anchors at the SVG point beneath the pointer; mouse drag translates 1:1 in SVG coordinates.
- **Resizable Folio**: Left edge of the reading drawer drags smoothly (`340px` to `78vw`), persists in `localStorage`, and resets on double-click; bottom-right legend shifts dynamically to avoid collision.
- **60fps Rendering Budget**: No live per-frame SVG `<feTurbulence>` filters inside transformed camera groups; paper grain uses a one-time static offscreen `<canvas>` tile; viewport bounding rect and trimmed Bezier edge geometry are cached.

### 5.4 Keyboard Shortcuts (Documented in `?` Modal; No Dedicated Trail UI Buttons)
- `⌘K` / `/`: Quick index search across concepts, chapters, and figures
- `[` / `Alt+←`: Previous item in reading trail
- `]` / `Alt+→`: Next item in reading trail
- `M`: Toggle Read status on active concept
- `Right-click` on node: Quick-toggle Read directly on canvas
- `0`: Fit atlas to frame
- `Esc`: Close active modal or reading folio

---

## 6. Local-First Library & Storage Architecture

1. **Multi-Atlas Storage (`IndexedDB`)**: User-imported `.atlas.json` files and built-in seeded examples are stored locally in browser `IndexedDB` (`tabula_db_v1`), with no login or remote backend required. User read progress (`tabula_read_<id>_v1`), saved reading queue (`tabula_saved_readings_v1`), and UI preferences persist in `localStorage`.
2. **Three-Pane Library Workspace (`library.html`)**:
   - Uses a neutral **Light / Dark** theme only (decoupled from the five map canvas print editions).
   - Continuous three-pane desktop layout (left navigation sidebar, center hairline-divided list, right detail inspector with live SVG topology preview) with zero dashboard KPI blocks or card stacks.
   - **Opt-In Reading List**: Global `Reading List` defaults to works explicitly **Saved** by the user from inside atlases (avoiding uncurated cross-atlas noise when 10+ atlases exist), with optional `By Atlas` filtering and a secondary `All Works` explorer.
3. **Export Formats**: Canonical `.atlas.json` (lossless), static `SVG` map snapshot (for embedding visual overviews in Notion/docs), Notion-friendly `CSV` tables, and Markdown reading notes.

---

## 7. Atlas Generation Architecture (`Make Atlas` — Planned)

To avoid vendor Terms-of-Service violations and account bans associated with third-party consumer OAuth piggybacking (e.g., Google Gemini CLI `403` enforcement and Anthropic consumer OAuth restrictions), Tabula adopts a strict two-track generation policy:

1. **In-App Generation (`Make Atlas`) — Standard BYOK API Key Only**:
   - Runs as a deterministic 5-stage pipeline (`Intake -> Source Parsing -> Two-Pass JSON Generation -> Fact-Check / Excerpt Verification -> Schema Validation`) using standard developer API keys (Gemini / Anthropic / OpenAI / OpenRouter / local Ollama).
   - Tabula never builds custom consumer OAuth login screens and never reads or proxies consumer CLI token stores.
2. **Zero-Extra-Cost Subscription Path — Standalone Official Skill**:
   - Package Tabula's schema, `validate_atlas.py`, and authoring workflow as a standalone Skill so users with existing Claude Code, Codex CLI, or Gemini subscriptions can generate `.atlas.json` directly inside vendors' own official tools and import the result into Tabula.
