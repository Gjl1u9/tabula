# In-App Generation Harness — Experiment Log

The harness (`harness/run.mjs`) generates a source-mode atlas with plain model API calls and no agent loop. It is the prototype for the paid-tier BYOK `Make Atlas` path (AGENTS.md Invariant #7). This log records each run so prompts, models, and stages can be tuned one change at a time.

## Pipeline (v0)

| Stage | Calls | Input | Output | Notes |
| :--- | :--- | :--- | :--- | :--- |
| 1. extract | none | EPUB / PDF | numbered `.txt` sections | Reuses `skills/tabula-atlas/scripts/extract_source.py`. A title / word-count heuristic filters apparatus (`harness/lib/text.mjs` `isBody`). |
| 2. read (map) | 1 per body section, 4 in parallel | section text | argument, landmarks, people, back-references, 1–3 quotes | Every quote is checked locally with the validator's matching rule. |
| 3. design (reduce) | 1 | all reader notes + `atlas-format.md` + preferences | meta, regions, nodes (with gist), edges, chapters, figures | No prose yet. |
| 4. write | 1 per batch of ≤ 5 nodes, 3 in parallel; +1 for figure bios | the batch's section text; cached system prefix = format rules + full design | `content_md`, excerpt, attribution | Grounded in the original section text, not in the notes. |
| 5. assemble | none | design + prose | atlas JSON | Deterministic repairs, each counted; then `layout_atlas.py` and `validate_atlas.py`. |

- **Format contract**: the design and write prompts embed `skills/tabula-atlas/references/atlas-format.md`, so the harness and the skill share one rule set.
- **Preferences**: read from `~/Documents/Tabula/preferences.json` (shared with the skill).
- **Providers**: the model ID picks the provider (`harness/lib/llm.mjs`). `claude-*` uses the Anthropic Messages API (`@anthropic-ai/sdk`); `gpt-*` uses the OpenAI Responses API (`openai`). Both use strict JSON-schema output and streaming. OpenAI requests send `store: false`, so book text is not kept server-side, and its prompt caching is automatic for the stable prefix. Usage from both is normalized to the same cost fields.
- **Response cache**: `harness/.cache/`, keyed by the request hash. Re-running with a changed write prompt re-bills only the write stage.

## How to run

```bash
# Plumbing only, no API key or cost
node harness/run.mjs --source <book.epub> --id <atlas-id> --label <exp> --mock

# Live run; keys go in harness/.env.local (gitignored): OPENAI_API_KEY=... and/or ANTHROPIC_API_KEY=...
node harness/run.mjs --source <book.epub> --id <atlas-id> --label <exp> --model gpt-6.1-terra [--install]
```

Each run writes `harness/runs/<stamp>-<id>-<label>/` containing `notes.json`, `design.json`, `written.json`, `atlas.json`, `validate.txt`, and `metrics.json`. `--install` copies a valid atlas into the archive as `<id>-harness`, so it can be compared with the skill-made atlas in the desktop app.

## Benchmark

- **Primary**: *Gödel's Proof* (bilingual EPUB, 13 body sections). The reference is the skill-made atlas `godels-proof` (33 nodes, 33/33 verified excerpts, `full` scale). The current preferences are `concise` / `intro`, so compare structure and grounding, not node count.
- **Secondary**: *A Philosophy of Software Design* (English EPUB, 22 chapters). Reference: `a-philosophy-of-software-design`, built by a fresh-session skill run.

## Metrics

**Automatic** (from `metrics.json`):

- validator pass;
- node, edge, and chapter counts;
- excerpts kept, and reader quotes that matched verbatim;
- repairs by type (each one is a model mistake the assembler corrected);
- cost by stage and total, in tokens and USD (`PRICES` in `harness/lib/llm.mjs`: Claude from the claude-api skill table cached 2026-11-03; `gpt-6.1-terra` from the OpenAI pricing page read 2026-11-29: $1 input, $0.05 cached, $5 output per 1M tokens);
- wall time.

**Manual** (filled in after reading the atlas in the app, 1–5 each):

- **Grounding**: no claim beyond the text.
- **Structure**: regions and landmarks match the book's argument.
- **Prose**: reads at the chosen audience level, neutral tone.
- **Edges**: the relations are true and useful.

## Run log

| # | Date | Book | Change under test | Models (read / design / write), effort | Valid | Nodes / edges / ch. | Excerpts | Repairs | Cost | Time | Manual (G/S/P/E) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 0 | 2026-11-29 | Gödel's Proof | Plumbing (`--mock`, no model calls) | — | yes | 13 / 12 / 13 | 13 | none | $0 | <1 s | — | Pipeline, caching, assembly, layout and validation work end to end; provider routing checked for both `claude-*` and `gpt-*`. |
| 1 | 2026-11-29 | Gödel's Proof | E1 baseline, prompts v0 | `gpt-6.1-terra` ×3, medium | yes | 22 / 36 / 13 | 21 of 22 nodes | 1 excerpt dropped (failed verbatim check) | $0.447 (read $0.173, design $0.056, write $0.219) | 193 s (design alone 92 s) | pending | Prose good: zh-Hant, intro glosses, neutral tone, 241–415 chars per node (mean 317). Structural faults: `TABLE 1` / `TABLE 3` spill-over pages became chapters; lettered subsections labelled by title (`A Gödel numbering`); titles kept numerals; foreword excerpt contains a running-header artifact (`arithmetixvili Douglas R. Hofstadter cal operations`); excerpt location doubled when label equals title. |
| 2 | 2026-11-29 | Gödel's Proof | E1b: chapters may span several sections, explicit label/title rules, excerpt artifact rule, location de-duplication | `gpt-6.1-terra` ×3, medium; read stage from cache | yes | 21 / 34 / 11 | 21 of 21 | none | $0.262 (read cached) | 142 s | pending | All E1 structural faults fixed: 11 chapters as in the book, `Ch. VII-A/B/C` grouped under their parent, clean excerpts. `Ch. VIII` (concluding reflections) has no primary landmark at concise scale. Installed as `godels-proof-harness`. |

## Experiment queue

Each experiment changes one thing. Cost-trading choices (cheaper models, lower effort) need the owner's decision before they run.

1. **E1 baseline**: `gpt-6.1-terra` at `medium` reasoning effort for every stage (owner's choice). Establishes quality and cost; estimated under $1 for *Gödel's Proof*. A Claude Opus 5.5 baseline on the same book can follow for comparison.
2. **E2 cheaper readers**: a cheaper model for the read stage only (it has the most calls and the most input tokens), or `none` / `low` reasoning effort there.
3. **E3 effort**: `low` and `high` on design and write.
4. **E4 grounding**: write from the notes only, without the section text. Expected to be cheaper but less grounded; measures how much the source text matters.
5. **E5 Batch API**: run read and write as a message batch (about 50% cheaper, slower). Fits an offline "generate overnight" mode.
6. **E6 repair loop**: when the validator still fails, send the errors back for one targeted model fix.

## Findings

1. **Cost and speed are already in range.** A full run on a 13-section book costs about US$0.45 with `gpt-6.1-terra` at medium effort; re-running design and write with a cached read stage costs about US$0.26. The design call is the latency bottleneck (about 90 s of a 140–190 s run).
2. **Prose quality is not the problem; structure is.** The model followed Voice and Audience well on the first try. Every E1 fault was structural and came from the EPUB's section split (spill-over pages, lettered subsections), the same issues the fresh-session skill test reported. Rules that fix them belong in both prompts and the skill (`atlas-format.md` already holds the label rule).
3. **Verbatim checking is necessary but not sufficient.** An excerpt containing a running header still matches the corpus. The prompt rule fixed it here; a deterministic check (for example, rejecting excerpts that contain a known running-header string from the section) would make it independent of the model.
4. **Concise scale can leave a chapter without a landmark.** In E1b the concluding chapter's arguments appear only as referenced nodes. Whether that is acceptable is an editorial call for the manual review.
5. **Terminology drifts between runs.** *Consistency* was rendered 相容性 in E1 and 一致性 in E1b. A per-language glossary (or "keep the first rendering throughout") would keep atlases consistent with each other.
6. **Cost accounting caveat.** OpenAI reports most first-time input as `cache_write_tokens`; the harness prices those at the published cache-write rate ($1.25/M), which may overstate cost by up to about 20% if they are billed at the plain input rate. Compare with the OpenAI usage dashboard once.
