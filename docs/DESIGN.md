# Tabula — Visual Design System (Five Print Editions)

This document locks the visual baseline across Tabula's five curated archival print editions (`Atlas`, `Plate`, `Blueprint`, `Chart`, `Folio`) so future UI iterations remain consistent across light and dark modes.

---

## 1. Design Principles

1. **Print Cartography Over Generic SaaS**: The interface evokes physical scholarly plates and archival maps rather than dashboard cards.
2. **Sharp Architectural Geometry**: All panels, toolbars, buttons, inputs, and modals use `border-radius: 0`. Circular geometry is reserved exclusively for semantic map nodes, status dots, check-circle icons, and portrait avatars.
3. **One Symbol = One Meaning**: No purely decorative marks that resemble semantic indicators. Every stroke style, ring, and color carries exactly one meaning across both editions.
4. **Compact, Low-Noise Chrome**: Maximize open canvas area (`44px` masthead, `24–26px` toolbar controls and icon buttons). Keep navigation chrome in crisp English; render reading prose in the atlas's content language.

---

## 2. Supported Print Editions

### Edition A: `Atlas` (`body[data-edition="antique"]`)
Warm cotton-rag parchment with organic stippled regions, subtle compass rose, and curved tangent-aligned Bezier arrows.

| Token | Value | Role |
| :--- | :--- | :--- |
| `--paper` | `#f3ead5` | Secondary chrome, folio header, quote block |
| `--paper-hi` | `#faf5e8` | Masthead, reading folio body, modals |
| `--paper-deep` | `#e3d5b7` | Viewport outer frame |
| `--ink` | `#241b13` | Primary typography, active controls |
| `--ink-mid` | `#534231` | Secondary labels, relation captions |
| `--ink-dim` | `#7f6b53` | Metadata, kickers, weak edges |
| `--crimson` | `#9e2a2b` | Selected concept, `Primary`, `Downstream` |
| `--prussian` | `#225870` | `Upstream`, figure chapter pills |
| `--amber` / `--brass` | `#b8842f` / `#a17428` | `Referenced`, `Figure` footprint, borders |
| `--read-ink` | `#2a5d4f` | `Read` checkmarks and read node labels |

### Edition B: `Plate` (`body[data-edition="plate"]`)
19th-century natural history engraving plate on cool rag paper (`#ebe8dd` / `#f4f2ea`), double-ruled specimen borders (`PLATE I`..`VI`) with `45°` diagonal copperplate hatching, horizontal S-branching phylogenetic curves, and desaturated engraving inks (`#1d1d1b`, `#8f2822`, `#21495b`, `#9c7429`, `#2a5649`).

- **Prohibited across all editions**: No decorative `Fig. XII` numbering beneath nodes; no decorative dashed outer rings on unread nodes.

### Edition C: `Blueprint` (`body[data-edition="blueprint"]` — Dark)
19th-century architectural cyanotype on deep Prussian blue (`#16293a` / `#1b3145`), fine dual-scale drafting grid (`24px` / `120px`), corner brackets (`ZONE 01..06`), and registration crosshairs. Highlight tokens shift to warm drafting amber (`#e08d4f`) for Primary/Downstream, ice cyan (`#77c6e0`) for Upstream, warm gold (`#dfbe6f`) for Referenced, and muted sage-teal (`#6ec4a7`) for Read (with dark `#10202e` checkmark stroke).

### Edition D: `Chart` (`body[data-edition="chart"]` — Dark)
17th-century engraved nocturne celestial chart on obsidian slate (`#15171c` / `#1e2128`), concentric antique-gold meridian arcs, muted mineral-night region polygons, and warm vellum-white typography (`#ece6d8`). Highlights use muted vermilion (`#d96d5b`), slate-blue (`#7da9c9`), antique gold (`#d4b06a`), and verdigris-sage (`#72b899`).

### Edition E: `Folio` (`body[data-edition="folio"]` — Light Minimal)
Scholarly monograph broadsheet on pure off-white paper (`#fcfbf8`), zero background fills, zero hatching, and zero paper grain (`opacity: 0`). Regions are separated strictly by crisp horizontal hairline rules with Roman section headings (`I..VI`) for maximum density legibility.

### Dark-Mode Interaction Invariant
- On dark editions (`blueprint`, `chart`), toolbar hover rules must always be scoped with `:not(.active)` so hovered active buttons preserve their inverted light-on-dark contrast.

---

## 6. Library Workspace Design (`library.html`)

- **Decoupled from Map Print Editions**: The five print editions (`Atlas`, `Plate`, `Blueprint`, `Chart`, `Folio`) belong exclusively to the map canvas. The Library management workspace uses only a clean neutral **Light / Dark** theme (`data-theme="light" | "dark"`).
- **Curated Desk Three-Pane Layout**: Left sidebar (`228px` web / `248px` macOS desktop with flat navigation: `All Atlases`, `Books & Papers`, `Domains`, hairline divider, `Reference Shelf` with per-atlas sub-tree auto-shown only when saved works span 2+ domain atlases, and a single quiet `40px` bottom utility strip with borderless `Import` / desktop `Open Folder` icons on left and a single `☀ / ☾` theme toggle icon on right), center continuous catalog (`1fr` with `112×64px` live inline SVG map plates on atlas rows, segmented kind filter in `Reference Shelf`, and **F3 Header Crossfade** collapsible search — quiet `🔍` icon at rest that fades the `44px` topbar into a full-width search bar on click or `/` press), right specimen inspector (`372px` with aligned `44px` header containing a quiet `⋯` overflow menu for secondary `Export JSON` / `Export CSV` / `Delete` actions, corner-ticked SVG topology plate, `2×2` hairline spec grid, semantic `Primary`/`Referenced` concept links, and a single focused primary CTA `Open Atlas` pinned to the bottom).
- **Explicit Anti-Patterns**: No KPI counter boxes, no dashed dropzone banners sitting above content, no card-grid stacks with pill clutter, no raw `<select>` filters, no orphan single-item sidebar section headers, **no implementation metadata in main chrome** (no `v1.0`, filesystem paths, `IndexedDB` labels, or passive colophon drop hints), **no prominent primary buttons for secondary I/O** (`Import` / `Export` stay quiet utilities), **no dual Light/Dark buttons** (single icon toggle only), and **no monospace (`JetBrains Mono`) on UI labels, kickers, buttons, keycaps, or prose captions** (use `Cinzel` for uppercase section kickers/headers and `Inter` with `tabular-nums` for metadata/tags/counters/keycaps).
- **System Language & Desktop Chrome Rules**:
  - **English-Only System Chrome**: All navigation, empty states, toasts, modals, tooltips, and menus default to English (`<html lang="en">`); only atlas content renders in the atlas's content language.
  - **macOS `hiddenInset` Clearance**: In Electron on macOS (`html.is-desktop-mac`), leave at least `24px` breathing room after the green traffic-light button (`padding-left: 94px` on `.ws-brand-row`, `96px` on `.masthead`) so the brand mark never crowds window controls.
  - **Keyboard Shortcuts Modal (`K1 Tactile Engraved`)**: Physical keys use `Inter` tactile keycaps (`min-width: 24px`, `height: 22px`, `border: 1px solid var(--rule-strong)`, `box-shadow: 0 1.5px 0 var(--rule-strong)`). Pointer gestures (`Right-click node`, `Double-click edge`) render as quiet italic text without keycap boxes.
  - **Canonical Shortcuts**: Atlas supports `⌘K`/`/` (quick search), `↑ ↓ ← →` (2D spatial node navigation via `TabulaGraph.findDirectionalNode`), `[` / `]` (visited trail back/forward), `⌘L` (return to Library), `M` (toggle Read), `0` (fit atlas), and `Esc` (close). Library supports `?` (shortcuts modal), `/` / `⌘K` (F3 filter), `↑` / `↓` (select item), `Enter` (open selected), and `[` / `]` (page history back/forward).
- **Opt-In Reference Shelf (Domain Readings Only, Undoable Remove)**: `Reference Shelf` collects only external books, papers, and authoritative articles explicitly saved (`+ Save`) from Domain Atlas `Readings` panels — single-source atlases (`mode: "source"`) already belong to `Books & Papers` and are never self-bookmarked into `Reference Shelf`. Saved works carry no `Finished` / to-do status; the inspector surfaces their conceptual footprint (`Primary Concepts` solid crimson dot & `Referenced Concepts` dashed amber ring, deep-linking directly into the atlas) plus external source link and an undoable `Remove` action backed by an inverted bottom-center Undo toast.
- **Unified Brand Lockup & Header Rhythm**: Both `library.html` and `index.html` share the same geometric cartographic mark (`favicon.svg` + `14×14px` `.tabula-mark` SVG), uppercase `Cinzel` `TABULA` wordmark (`13px`, `letter-spacing: 1.5px`), matching `44px` top header hairline height, and unified `Cinzel` / `Cormorant Garamond` / `Noto Serif TC` / `JetBrains Mono` typography. Atlas view appends `/ <Atlas Title>` in the masthead (`TABULA` links back to `library.html`; no raw `←` arrow icon).
- **Zero-Flash Cross-Page Continuity (`library.html` ↔ `index.html`)**: Uses native CSS `@view-transition { navigation: auto; }` with opaque old-frame stacking (`::view-transition-old(root) { animation: none; z-index: 1; }`, `::view-transition-new(root) { animation: vtFadeIn 0.22s; z-index: 2; }`) to prevent midpoint background bleed-through; `<head>` synchronous boot scripts set `html[data-theme]` / `html[data-edition]` + `color-scheme` before stylesheet paint; `library.js` synchronously hydrates from `sessionStorage` cache before first paint so returning to Library never flashes an empty list; and a Dark-mode Library defaults to opening dark `Chart` unless that atlas already has a user-saved edition in `localStorage` or an explicit `?edition=` override.

### Dynamic Region Palette (2–6 Regions)
Regions cycle deterministically through 6 muted mineral fills (`.land-0` to `.land-5`) in `Atlas` and 6 pale engraving washes (`PLATE_TINTS[0..5]`) in `Plate`.

---

## 3. Typography

| Role | Stack | Usage |
| :--- | :--- | :--- |
| `--font-display` | `"Cinzel", Georgia, serif` | Masthead title, section kickers, region titles, toolbar labels |
| `--font-serif` | `"Cormorant Garamond", "Noto Serif TC", "Songti TC", Georgia, serif` | Node labels, headings, reading prose (`15.5px`, `line-height: 1.88`) |
| `--font-mono` | `"JetBrains Mono", "SF Mono", Menlo, monospace` | Location tags (`Ch. 7`), counts, status badges, keycaps |

---

## 4. Visual Semantics Matrix

| Element | Visual Form | Meaning |
| :--- | :--- | :--- |
| Unread Node | Hollow ivory circle + solid border + center pin | Neutral unread concept |
| Read Node | Deep botanical-green fill + ivory `✓` + `✓` location prefix | Marked as read locally |
| Active / Primary Node | Crimson fill + solid crimson outer ring | Active concept or active chapter `Primary` |
| Referenced Node | Pale amber fill + **dashed amber outer ring** | Active chapter `Referenced` (sole use of dashed ring) |
| Figure Footprint | Brass fill + solid brass outer ring | Concept linked to active `Figure` |
| Strong Edge | Solid curve + barbed arrowhead | Direct causal or necessary dependency |
| Weak Edge | Dashed curve (`3.5 3.5`) + barbed arrowhead | Secondary influence or indirect echo |
| Upstream / Downstream | Prussian blue / Crimson highlight | Directed lineage in `concept` or `overview` hover |
| Edge Hover (Local Only) | Single-edge `+1.15px` width & `0.98` opacity + inverted tooltip (`--ink` plate, `--paper-hi` text, `3.5px` semantic left bar) | Inspect relation text on **visible** edges only (`showArrow === true`); never dims other nodes/edges or alters `state.mode` |

---

## 5. Chrome & Component Rules

- **Top Masthead (`44px`)**: Brand title + author (left), dynamic Region tabs (center), `Chapters` + `Figures` triggers + borderless `24×24px` utility icons (`Search`, `?`, `Export`) (right). Hide `Figures` when `figures.length === 0`.
- **On-Canvas Controls (No Nested Box-in-Box)**:
  - Never nest a bordered control box inside another bordered toolbar box. Grouped controls share a single `1px solid var(--rule-strong)` outer frame (`26px` height) divided internally into flush full-height cells by `1px solid var(--rule)` hairlines (e.g., `[ LINKS | Direct | Full ]`, `[ EDITION | Atlas | Plate | ✓ X / N ]`).
  - Framed icon buttons use tight optical padding (icon spans ~65% of the button frame, e.g., `17×17px` SVG inside `26×26px` fit-to-frame button; `12×12px` SVG inside `18×18px` toggle box).
  - Top-left: Single `26×26px` fit-to-frame button (`⌖`) + `[ LINKS | Direct | Full ]` flush bar (mouse wheel / trackpad handles zoom; no `+`/`−` stack and no `Part` filter on canvas).
  - Bottom-left: `[ EDITION | Atlas | Plate | Blueprint | Chart | Folio | ✓ X / N ]` flush bar.
  - Bottom-right: Compact key (`Strong | Weak | Upstream | Downstream | ✓ Read`), automatically shifted left of open folio (`right: calc(var(--folio-w) + 12px)`).
- **Reading Folio**:
  - Resizable left edge (`340px` to `78vw`, default `455px`), persisted in `localStorage`, double-click edge to reset.
  - `--folio-w` must be declared **only** on `:root` (never inside `body[data-edition=...]`).
  - Minimal `24×24px` check-circle Read icon placed beside `×` in the Concept header.
- **Collapsible Relation Sections (Concept & Figure Folios)**:
  - Unified component applied to Concept (`Upstream`, `Downstream`, `Chapters`) and Figure (`Associated Concepts`, `Connected Figures`) lists.
  - Default to collapsed on every view open, displaying the count inline beside the section title.
  - Toggle control: subdued `18×18px` architectural square `[+]` / `[−]` box (`12×12px` inner icon) at the right end of the header (`border: 1px solid var(--rule)`, transparent background when collapsed; light tinted outline with `−` when expanded — never a heavy solid block). Click-to-toggle only.
  - Transition: progressive smooth reveal + fade (`grid-template-rows: 0fr <-> 1fr`, `opacity: 0 <-> 1`, `translateY(-4px -> 0)`, `220–240ms`).

---

## 7. Make Atlas (Desktop)

- **Entry**: a compact `btn-primary sm` (`+ Make Atlas`, ⌘N) in the Library topbar; Settings is a quiet gear in the sidebar utility strip. Both are desktop-only.
- **Sheets, not pages**: setup, source, review and Settings are `.mk-sheet` dialogs over the Library. They are the one place that departs from the print-edition chrome: system font (`--font-system`), `10px` sheet corners, `8px` grouped rows (`.mk-group` on `--bg-subtle`, `44px` rows), a centred `48px` header (back link or step count · title · round close), and a right-aligned footer with one crimson `.mk-btn.primary`. Only the page title keeps the serif. Review is the wide variant (`900px`) with sections on the left and settings plus estimate on the right. Colors come from the theme tokens plus `--mk-raised / --mk-track / --mk-well / --mk-shadow`, defined for light and dark.
- **Setup runs once**: model choice, API key and reading preferences on one sheet; afterwards Make Atlas is source → review. Keys live in Settings › Models & Keys, never re-asked in the flow.
- **Dropdowns**: model and guide language use one component (`.mk-popup`): the value, then the arrow in its own `26px` well; when open the well turns crimson and the arrow flips. The menu (`.mk-menu`) is `position: fixed` on `<body>` so a scrolling sheet never clips it, with a search field, section labels, two-line items and a footer note. Arrow keys and Enter work from the search field.
- **Recommended means checked**: only models that have passed the harness benchmark (`recommended` in `desktop/make.js`) are listed as Recommended; others are listed per provider with the footnote that they have not been checked with Tabula. No per-model "tested" labels. Setup shows `featured` models under "Also available" until they are benchmarked. Providers without a working key show why instead of hiding.
- **A field of knowledge**: the source sheet's second tab takes a field, an optional angle and an optional span of years. Its review sheet replaces the section list with the four steps (draft, write, fact-check, correct) and the authority policy; the estimate includes the provider's web search fee. Guide language has no "Same as the book" here. The field page asks for a focus (what to emphasize) and the map's shape (Auto, Timeline, Concepts); Years appear only for a timeline and set its span. On the review sheet, Reading years limit the recommended readings by publication year, a separate setting from the map's span. A domain job is tagged `Domain` in the Library, its stages read Drafting · Writing · Fact-checking · Portraits · Checking, and the ready toast says how many items the fact-check corrected and removed.
- **Progress lives in the Library**: an atlas being made is a `.c-plate-row` (hatched pending thumbnail, `Making` / `Paused` / `Failed` tag, crimson progress bar) and the inspector shows the stage list (`.stage-row` with semantic dots), spend and elapsed time. A pause explains itself in a `.notice` (crimson left bar) and offers the one action that fixes it.
- **Money is always visible**: per-book estimates in pickers, an estimate against the spending limit on review, running spend while making, and the final cost on the finished atlas.
