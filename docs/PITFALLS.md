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


## 13. Wikimedia API Errors Cached as Answers
- **Symptom**: The first portrait run reported every figure as `not_found`, and later runs kept returning the same empty result.
- **Root Cause**: Requests carried `maxlag=5`. On Wikidata, `maxlag` also tracks query-service lag, so plain reads came back as HTTP 200 with `{"error":{"code":"maxlag"}}`. The HTTP cache stored that body as a valid response. Parallel requests then drew HTTP 429 with `Retry-After` of about 40 s.
- **Rule**: Send no `maxlag` on reads. Treat any JSON body with an `error` key as a failure: never cache it, and ignore one found in the cache. Send Wikimedia requests serially, honour `Retry-After`, and batch lookups (`wbgetentities` and Commons `titles=` take up to 50 ids each).

## 14. PDF Extraction Ate Section Numbers and Ligature f's
- **Symptom**: A paper without an outline came out as one section, and its text read "safety. Introduction" instead of "safety.\n1 Introduction". Another PDF read "irst", "deinite", "eficiency".
- **Root Cause**: Without an outline, the extractor fell back to 20-page chunks. The note-number cleanup (`[.,;:]\s\d{1,3}` before a capital) matched across the newline, so it deleted the section number that opens the next line. Separately, some PDFs map ligature glyphs (fi, fl, ffi) to text without their f; pdf.js never sees the character.
- **Rule**: Split outline-less PDFs at font-size headings, at the heading's line rather than its page (`findHeadings`). Text cleanups that remove digits match within one line only (`[ \t]`, never `\s`). Repair dropped f's only from a word list, only when one insertion gives one word, and only when at least 8 distinct tokens show the loss, so clean PDFs are untouched.

## 15. A Zero Rate Limit Looked Like a Hang
- **Symptom**: A Gemini 4 Neon request never returned; no error, no output, for minutes.
- **Root Cause**: The key was on Google's free tier, where Gemini 4 Neon's allowance is zero. The API answered HTTP 429 ("limit: 0 input tokens per minute on Free Tier"), and the retry loop kept waiting on `Retry-After` for a limit that never clears.
- **Rule**: Read the 429 body before retrying. A zero allowance, a free-tier refusal or a quota message is a `quota` error to show the reader at once, not a rate limit to wait out. Cap any `Retry-After` wait (30 s).

## 16. Bibliographic Lookups Matched the Wrong Edition, or Nothing
- **Symptom**: The domain fact-check matched Tversky and Kahneman's *Judgment under Uncertainty* to a 1973 technical report instead of the 1974 *Science* paper, and found no record for *Nudge* or *The Wealth of Nations*.
- **Root Cause**: Crossref returns a report, a reprint and the article under one title, and the first candidate within a year's slack won. Open Library matches `title=` as a phrase, so a subtitle after the colon returned nothing; its `first_publish_year` for old books is often a reissue (1784 for *The Wealth of Nations*). Crossref book records often carry no authors, so the author check failed.
- **Rule**: Rank database candidates by year distance and take the closest. Query Open Library with the main title only and allow books a decade of slack. Accept an author-less record only for a near-identical title in the same year. A database match confirms identity, never the first-publication year; the model is told so. Publisher pages (JSTOR, *Science*, Macmillan) answer automated clients with 403 or a bot check, so a reading URL is kept when the page names the work, or when it is the DOI of a confident Crossref match.

## 17. A Concepts Map Came Out as a Diagonal Staircase
- **Symptom**: The first domain atlas without a timeline (mathematics) drew its regions as a staircase from top left to bottom right, with the lower left and upper right of the map empty, so it read like a timeline after all.
- **Root Cause**: `layout_atlas.py` placed every node by its global prerequisite depth, and the draft orders regions from foundational to advanced. Advanced branches sit deep in the global graph, so each band only used a narrow slice of the width, shifted further right band by band.
- **Rule**: Without a timeline, each region band runs on its own from left to right in prerequisite order and spreads over the full width. Cross-branch prerequisites are left to the edges. Global depth only decides order within a band.

## 18. Long Titles Ran Out of the Cartouche
- **Symptom**: *In Search of an Understandable Consensus Algorithm* printed past both edges of the title cartouche.
- **Root Cause**: Each edition drew the title as one SVG `<text>` at a fixed size in a fixed-width frame; SVG text never wraps or shrinks on its own.
- **Rule**: Mark cartouche text with `data-fit` and `data-max` (the usable width) and run `fitCartouche` after every edition render: shrink a title to 78% at most, then break it at the space nearest the middle into two `<tspan>` lines, grow the frame and move the group up so its bottom edge stays put. Measure again after `document.fonts.ready`, since widths taken with a fallback font are wrong.

## 19. Direct / Full Toggle Flickered
- **Symptom**: Switching the lineage depth between Direct and Full made a dozen node dots blink.
- **Root Cause**: `renderNodes` hid a node's centre dot (and read tick) with an instant `display: none` as the node left the neutral state, while the dot's own colour and radius, and the node's dim opacity, faded over 0.22–0.24 s. The centre emptied at once and refilled a moment later.
- **Rule**: Marks inside a node fade with `opacity` and a transition matching the dot's (`.node-mark`), never `display` toggles. To find this kind of flash, record attribute mutations during the change and look for `display` or `style` flips next to transitioned properties.

## 20. Tag Builds Failed Asking for a GitHub Token
- **Symptom**: The first tag-triggered release (v0.2.0) failed on all three platforms at the end of packaging: "GitHub Personal Access Token is not set".
- **Root Cause**: electron-builder publishes on its own when it sees a CI tag build, but the workflow uploads the packages in a separate `release` job, so the build jobs had no token to publish with.
- **Rule**: Packaging scripts pass `--publish never`; only the workflow's `release` job publishes (with the default `GITHUB_TOKEN`).

## 21. The Downloaded Mac App Was "Damaged" With No Open Anyway
- **Symptom**: The 0.2.0 DMG installed, but macOS refused to open Tabula as damaged, and System Settings showed no Open Anyway.
- **Root Cause**: With no Developer ID, electron-builder skipped signing entirely. The bundle kept only the Electron binary's linker ad-hoc signature, which claims sealed resources that are not there (`codesign --verify`: "code has no resources but signature indicates they must be present"). Gatekeeper treats a quarantined app with a broken signature as damaged, not as an unidentified developer.
- **Rule**: Without a Developer ID, ad-hoc sign the whole bundle (`mac.identity: "-"`) and leave hardened runtime off. Check a release with `codesign --verify --deep --strict` and, on a quarantined copy, `spctl -a -vv` must say `rejected` (unidentified developer), never a signature error.
