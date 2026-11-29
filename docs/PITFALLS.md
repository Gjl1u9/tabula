# Tabula — Architectural & Performance Pitfalls

A curated log of non-trivial performance, rendering, state, and CSS traps encountered during development.  
**Rule**: Log only structural or recurring pitfalls using the `Symptom -> Root Cause -> Rule` format. Do not log typos or routine edits.

---

## 1. Frame Stutter During Pan / Fly-To Camera Animation
- **Symptom**: Animated camera jumps (`panToCoords`, `frameNodes`) dropped below 20–30fps and felt sluggish on macOS browsers.
- **Root Cause**: An SVG `<filter><feTurbulence>` paper-grain layer was mounted inside `#camera-group`, forcing the browser to re-rasterize procedural Perlin noise across the entire SVG viewport on every `requestAnimationFrame` transform step. Calling `getBoundingClientRect()` and recalculating cubic Bezier trims on every render compounded main-thread cost.
- **Rule**:
  1. Never place `<filter>` / `<feTurbulence>` inside `#camera-group`. Generate paper grain once on an offscreen `160×160` `<canvas>` PNG tile mounted on `.paper-grain-overlay`.
  2. Cache `svg.getBoundingClientRect()` (`refreshViewportRect()` on init and resize only).
  3. Cache trimmed cubic Bezier edge paths in `edgeGeoCache` keyed by edition and endpoints.
  4. Precompute camera clamp metrics outside the `requestAnimationFrame` loop.

## 2. Resizable Reading Folio Broken in `Atlas` Edition
- **Symptom**: Dragging the folio left-edge resizer updated `document.documentElement.style.setProperty('--folio-w', ...)` with no visual width change in `Atlas` (`data-edition="antique"`), while working in other editions.
- **Root Cause**: `--folio-w: 455px` was declared inside `:root, body[data-edition="antique"]`. Because `body` sits below `:root` (`html`), `body[data-edition="antique"]` overrode the inline custom property set on `:root`.
- **Rule**: Declare `--folio-w` **exclusively** on `:root`—never inside any `body[data-edition=...]` selector.

## 3. Collapsed Accordion Lists Remaining Visible
- **Symptom**: Concept folio `Upstream` and `Downstream` sections showed `aria-expanded="false"` and collapsed chevrons, yet their item lists rendered expanded on screen.
- **Root Cause**: `.acc-body { display: none; }` appeared earlier in `app/styles.css` than `.lean-list { display: flex; }`. Both selectors had equal CSS specificity `(0, 1, 0)`, so `.lean-list` won by source order.
- **Rule**: Always scope collapsible visibility with parent state specificity (`.acc-section .acc-body { display: none; }` and `.acc-section.is-open .acc-body { display: flex; }`), and verify rendered visibility (`isVisible()` / `offsetHeight === 0`) rather than relying solely on `aria-expanded`.

## 4. Overlapping / Contradictory Map Highlight States
- **Symptom**: Clicking a node, then a chapter, then a figure or hovering another node produced mixed colors where stale highlights remained active alongside new ones.
- **Root Cause**: Separate boolean/ID state fields (`selectedId`, `activeChapId`, `activePersonId`, `hoveredId`) were evaluated independently during edge and node rendering.
- **Rule**: Enforce a strict single-mode state machine (`state.mode.type` in `overview | concept | chapter | figure`) evaluated through one pure resolver (`resolveVisualContext`). Hover previews are permitted **only** when `state.mode.type === 'overview'`.

## 5. Roman Numeral Prefix Collision in Chapter Group Filtering
- **Symptom**: Selecting `Part I` in the Chapters directory also returned chapters from `Part II` and `Part III`.
- **Root Cause**: Filter logic used `group.startsWith("Part I")`, which matches `"Part II: ..."` and `"Part III: ..."`.
- **Rule**: Filter chapter groups by exact equality against the full `chapter.group` string (storing the full value in `dataset.group` while rendering only the short prefix on the tab label).

## 6. Decorative Dashed Rings Conflicting with `Referenced` Semantics
- **Symptom**: In `Plate` edition, users could not distinguish default unread nodes from chapter `Referenced` nodes because both displayed dashed outer rings.
- **Root Cause**: `Plate` added a decorative `stroke-dasharray` circle around every node regardless of state.
- **Rule**: Never add decorative dashed outer rings to default nodes in any edition. Dashed outer rings are reserved exclusively for `Referenced` nodes in `chapter` mode.

## 7. Python 3.9 Compatibility for Local Zero-Dependency Scripts
- **Symptom**: `validate_atlas.py` crashed on macOS system Python 3.9 with `TypeError: unsupported operand type(s) for |: 'type' and 'NoneType'`.
- **Root Cause**: PEP 604 union syntax (`Path | None`) evaluated at runtime requires Python 3.10+ unless deferred.
- **Rule**: Include `from __future__ import annotations` at the top of every Python script in `scripts/` and `tests/` so tooling runs cleanly on macOS system Python 3.9+.

## 8. Third-Party Consumer OAuth Piggybacking Risk
- **Symptom**: Routing consumer CLI OAuth tokens (e.g., Gemini CLI / Code Assist or Claude Pro/Max OAuth) through third-party apps triggers automated `403 ToS` account restrictions and violates vendor consumer terms.
- **Root Cause**: Consumer subscription OAuth tokens are restricted to official first-party clients; developer/third-party apps must use billed developer API keys.
- **Rule**: Built-in `Make Atlas` must authenticate strictly via standard **BYOK API Keys** (or local Ollama). Never harvest, proxy, or implement consumer OAuth logins; serve subscription users via standalone Skills executed inside official CLIs.

## 9. Silent Pass When Excerpt Verification Has No Corpus
- **Symptom**: `validate_atlas.py atlas.json <wrong-path>` printed `VALID` even though no excerpt had been checked.
- **Root Cause**: Verification ran only `if source_dir.exists()`, so a mistyped or empty directory skipped the check without any message.
- **Rule**: A requested verification that cannot run is an error, never a skip. The validator now fails on a missing or empty corpus directory and prints the count of verified excerpts it matched, so the generation Skill can check that count equals the excerpts it marked `verified`.

## 10. `Object.assign(state, index)` Clobbered the Highlight Mode
- **Symptom**: On the first load of any atlas, hovering a node showed no lineage or highlight; it started working only after a node was opened and the folio closed.
- **Root Cause**: `init()` copied `buildGraphIndex()` into `state` with `Object.assign`. The index's `mode` field (the atlas kind, `'source'` / `'domain'`) overwrote `state.mode` (the highlight state machine, `{ type: 'overview' }`), so the hover guard `state.mode.type === 'overview'` failed until the first `setMode()`.
- **Rule**: Never spread a data object into `state` wholesale when names can collide. Destructure the colliding keys out first (`const { mode: atlasMode, ...idx } = …`). The desktop smoke test now asserts first-load hover highlighting.

## 11. Stale `app.js` in the Local Preview Server
- **Symptom**: Edits to `app/*.js` did not take effect in the browser even after navigating again.
- **Root Cause**: `server.py` served static files through `SimpleHTTPRequestHandler` with `Last-Modified` and no `Cache-Control`, so the browser reused cached scripts.
- **Rule**: The preview server sends `Cache-Control: no-store` on every response (`end_headers` override).

## 12. Zoom Animations Re-Laid Out Every SVG Label
- **Symptom**: `0` (fit to frame), node fly-to, and wheel zoom felt slightly stuck: about 25 ms per frame and 221 ms from keypress to first visible frame (INP), while plain panning stayed smooth.
- **Root Cause**: The camera was a CSS `transform` on the SVG `<g id="camera-group">`. Chromium sizes SVG `<text>` from the cumulative on-screen scale, so every frame that changed the scale re-ran Layout for the whole SVG subtree (24 Layouts, 225 ms in one fit animation). Hiding the text, or animating translation only, removed the cost, which isolated the cause. `will-change` on an SVG child does not help, because SVG children are not composited.
- **Rule**: Apply the camera to the HTML wrapper `#camera-layer` around `<svg>` (`setCameraTransform` converts SVG-unit camera state to screen pixels). Add `will-change: transform` only while moving (`.is-moving`, removed 160 ms after the last change) so text re-rasters crisply at rest. Keep `<svg overflow: visible>` so content beyond the root box still paints. Measure the viewport from `#viewport`, never from the transformed `<svg>`. When judging smoothness, record a trace and compare Layout counts per animation: frame-gap timing in a hidden tab is throttled and misleading.

