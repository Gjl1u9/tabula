# Tabula — Visual Design System (`Atlas` & `Plate`)

This document locks the visual baseline established by the v1.0 reference viewer so future UI iterations remain consistent across components and editions.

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

- **Prohibited in `Plate`**: No decorative `Fig. XII` numbering beneath nodes; no decorative dashed outer rings on unread nodes.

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

---

## 5. Chrome & Component Rules

- **Top Masthead (`44px`)**: Brand title + author (left), dynamic Region tabs (center), `Chapters` + `Figures` triggers + borderless `24×24px` utility icons (`Search`, `?`, `Export`) (right). Hide `Figures` when `figures.length === 0`.
- **On-Canvas Controls**:
  - Top-left: Single `26×26px` fit-to-frame button (`⌖`) + `Links: Direct | Full` segmented toggle aligned on one row (mouse wheel / trackpad pinch handles zoom; no `+`/`−` zoom buttons and no `Part` filter on canvas).
  - Bottom-left: `Edition: Atlas | Plate` + local `✓ X / N` read counter.
  - Bottom-right: Compact key (`Strong | Weak | Upstream | Downstream | ✓ Read`), automatically shifted left of open folio (`right: calc(var(--folio-w) + 12px)`).
- **Reading Folio**:
  - Resizable left edge (`340px` to `78vw`, default `455px`), persisted in `localStorage`, double-click edge to reset.
  - `--folio-w` must be declared **only** on `:root` (never inside `body[data-edition=...]`).
  - Minimal `24×24px` check-circle Read icon placed beside `×` in the Concept header.
- **Collapsible Relation Sections (Concept & Figure Folios)**:
  - Unified component applied to Concept (`Upstream`, `Downstream`, `Chapters`) and Figure (`Associated Concepts`, `Connected Figures`) lists.
  - Default to collapsed on every view open, displaying the count inline beside the section title.
  - Toggle control: subdued `17×17px` architectural square `[+]` / `[−]` box at the right end of the header (`border: 1px solid var(--rule)`, transparent background when collapsed; light tinted outline with `−` when expanded — never a heavy solid block). Click-to-toggle only (never hover-triggered).
