# In-App Generation Harness — Experiment Log

The harness (`harness/run.mjs`) generates a source-mode atlas with plain Messages API calls and no agent loop. It is the prototype for the paid-tier BYOK `Make Atlas` path (AGENTS.md Invariant #7). This log records each run so prompts, models, and stages can be tuned one change at a time.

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
- **Response cache**: `harness/.cache/`, keyed by the request hash. Re-running with a changed write prompt re-bills only the write stage.

## How to run

```bash
# Plumbing only, no API key or cost
node harness/run.mjs --source <book.epub> --id <atlas-id> --label <exp> --mock

# Live run; the key goes in harness/.env.local (gitignored) as ANTHROPIC_API_KEY=...
node harness/run.mjs --source <book.epub> --id <atlas-id> --label <exp> [--install]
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
- cost by stage and total, in tokens and USD (prices from the claude-api skill table, cached 2026-11-03);
- wall time.

**Manual** (filled in after reading the atlas in the app, 1–5 each):

- **Grounding**: no claim beyond the text.
- **Structure**: regions and landmarks match the book's argument.
- **Prose**: reads at the chosen audience level, neutral tone.
- **Edges**: the relations are true and useful.

## Run log

| # | Date | Book | Change under test | Models (read / design / write), effort | Valid | Nodes / edges / ch. | Excerpts | Repairs | Cost | Time | Manual (G/S/P/E) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 0 | 2026-11-29 | Gödel's Proof | Plumbing (`--mock`, no model calls) | — | yes | 13 / 12 / 13 | 13 | none | $0 | <1 s | — | Pipeline, caching, assembly, layout and validation work end to end. |

## Experiment queue

Each experiment changes one thing. Cost-trading choices (cheaper models, lower effort) need the owner's decision before they run.

1. **E1 baseline**: Claude Opus 5.5 at `medium` effort for every stage. Establishes quality and cost.
2. **E2 cheaper readers**: Claude Sonnet 5.5 or Haiku 5.5 for the read stage only. It has the most calls and the most input tokens.
3. **E3 effort**: `low` and `high` on design and write.
4. **E4 grounding**: write from the notes only, without the section text. Expected to be cheaper but less grounded; measures how much the source text matters.
5. **E5 Batch API**: run read and write as a message batch (about 50% cheaper, slower). Fits an offline "generate overnight" mode.
6. **E6 repair loop**: when the validator still fails, send the errors back for one targeted model fix.

## Findings

None yet; added after E1.
