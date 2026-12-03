# Source mode: one book or paper

Every sentence the atlas says about the work traces to the extracted text. Background the work does not state stays out.

## 1. Extract

```bash
python3 <skill>/scripts/extract_source.py <book.epub|paper.pdf> ~/Documents/Tabula/work/<id>/source
```

This writes one `NNN-<slug>.txt` per section plus `index.json`, which gives each file's title, origin, word count, and image count. Classify each section as body (a preface, foreword, or introduction that argues; the chapters; an epilogue; appendices that argue) or apparatus (copyright, contents, notes, bibliography, index, acknowledgments, and a preface that only thanks people or recounts the book's history).

Each EPUB image is replaced by an `[Image: <alt text>]` marker. Diagrams and typeset formulas are therefore missing from the text: describe one only as far as the surrounding prose explains it.

- A PDF without a text layer is rejected. Tell the user it needs OCR first.
- PDF sections that are page ranges (no outline) do not match chapters. Map them to chapters with the contents page.

## 2. Read every body section in full

Parallel reading is part of this workflow, so invoking the skill is the request for it: when your harness has subagents, dispatch one reader per one to three body sections, in parallel, on a mid-size model: in Claude Code set each reader's `model` to `sonnet`; elsewhere use the harness's comparable model. The readers only take notes; the map design and the prose stay with you. Otherwise read them in order and take the same notes yourself. Reader brief:

> Read `<files>` in full. Return, per section: (a) its argument in 3–5 sentences; (b) candidate landmarks, each with a name, a one-sentence gist, and where it is introduced; (c) people who matter to the argument and their role; (d) explicit references back to earlier ideas; (e) one to three quotable passages, each copied character for character with its file name. Report only what the text says, in at most 900 words per section.

Done when every body section has notes.

## 3. Design the map

- **Regions (2–6)**: the work's thematic axes. Parts become regions only when each part is a theme.
- **Landmarks (count set by `scale`)**: the ideas a reader must hold to follow the argument. Merge near-duplicates. Every landmark belongs to one region and is `Primary` in the chapter that introduces it.
- **Edges**: for each landmark, ask which earlier landmarks it needs (strong) or echoes (weak).
- **Figures**: by the `figures` preference; under `auto`, the people the argument turns on, and none for a work without a cast.

## 4. Write the JSON

Follow `atlas-format.md`. For each excerpt, return to the `.txt` file and copy the passage from there, not from notes or memory. Confirm it with a fixed-string search before writing:

```bash
grep -F "<a distinctive phrase from the passage>" ~/Documents/Tabula/work/<id>/source/*.txt
```

Return to step 3 of `SKILL.md`.
