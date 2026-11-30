---
name: tabula-atlas
description: Build a Tabula reading atlas (`.atlas.json`) for a book or paper (EPUB/PDF) or for a knowledge domain, validate it, and save it where the Tabula desktop app loads it. Use when asked to make, map, or chart a Tabula atlas of a book, paper, or field.
---

# Tabula Atlas

An atlas maps the **landmarks** of a work or a field: concept nodes grouped into 2–6 regions, joined by directed edges, and indexed by chapters (or readings) and figures. Tabula draws the map; this skill writes the data.

Two modes:

- **source**: one book or paper. Everything is *grounded* in the extracted text, and every excerpt marked `verified: true` is *verbatim*, which the validator proves.
- **domain**: a field across time. Drafted from knowledge, then fact-checked against authoritative sources in a separate pass before it ships.

`<skill>` below is this skill's directory. Run scripts with `python3` (`python` on Windows); they need only the standard library, plus `pypdf` or `pdftotext` for PDFs.

## 1. Onboarding

Settle the mode, then the preferences, before reading anything.

### Mode: decided by what the user gave

| The user gave | Mode | Next |
| :--- | :--- | :--- |
| An EPUB or PDF file | source | No domain questions |
| A field or topic, no file | domain | Ask the scope: field, focus (what to emphasize), map shape (timeline, concepts, or your choice), the span of years for a timeline, and the years of the readings to recommend (any, or a range) |
| A specific book or paper, no file | none yet | Source mode needs the text for verbatim verification: ask for the file, or offer a domain atlas of the book's field |
| A file and a wish to map the wider field | unclear | Ask which mode |

### Preferences: asked once, then remembered

Read `~/Documents/Tabula/preferences.json` when it exists. It holds:

```json
{ "content_language": "zh-Hant", "audience": "intro", "scale": "full", "figures": "auto", "readings": "yes", "reading_kinds": ["book", "paper", "article", "essay", "report"] }
```

| Key | Values | Default |
| :--- | :--- | :--- |
| `content_language` | a BCP 47 tag | the language of the user's request |
| `audience` | `intro` (newcomers) or `advanced` (readers at home with the field's vocabulary) | `intro` |
| `scale` | `concise` (18–22 nodes) or `full` (28–35 nodes) | `full` |
| `figures` | `auto` (a figures index when the work or field turns on people), `yes`, `no` | `auto` |
| `readings` | domain mode: `yes` (recommend readings) or `no` (none; the atlas has an empty `readings` list) | `yes` |
| `reading_kinds` | domain mode: which kinds to recommend, any of `book`, `paper`, `article`, `essay`, `report` | all five |

- **Preferences file exists**: state the preferences in one line and ask whether to keep them.
- **No preferences file**: ask every preference in a single message, each with its default, together with the domain scope when there is one; use your harness's question tool when it has one. "Use the defaults" accepts them all. Then write the answers to the file.
- A preference the user changes for this atlas only stays out of the file unless they say to keep it.

The content language covers node titles, prose, relations, summaries, and bios; excerpts stay in the source's own language. The audience sets how the prose is written (see `atlas-format.md`), never the tone, which is neutral at every level. The source and fact-check standards are fixed and are not preferences.

### Atlas id

A lowercase kebab-case slug of the title. List `~/Documents/Tabula/atlases/` and choose an id no file there uses, unless the user asked to replace that atlas.

Work in `~/Documents/Tabula/work/<id>/`. The draft is `atlas.json`, and source mode keeps the extracted text in `source/` so the atlas can be re-verified later.

## 2. Build

Run the mode's workflow to its end, then return here:

- source → [`references/source-mode.md`](references/source-mode.md)
- domain → [`references/domain-mode.md`](references/domain-mode.md)

Both write JSON by [`references/atlas-format.md`](references/atlas-format.md). Read it before writing the first node.

## 3. Lay out

```bash
python3 <skill>/scripts/layout_atlas.py ~/Documents/Tabula/work/<id>/atlas.json --all
```

Done when it prints no `warning:` lines. A crowded region means splitting the region or merging nodes; fix the data and rerun.

## 4. Portraits

Skip this step when `figures` is empty. Otherwise:

```bash
python3 <skill>/scripts/fetch_portraits.py ~/Documents/Tabula/work/<id>/atlas.json
```

It matches each figure to Wikidata by the life years at the start of `summary_role`, then embeds a free-licence Commons thumbnail and its `portrait_credit`. For each `AMBIGUOUS` figure, compare the listed candidates with the figure's name, dates, and role. Rerun with `--pick <figure-id>=<Qid>` for each one that is clearly the same person; leave the rest out. Never write `portrait` or `portrait_credit` by hand. A figure without a portrait shows initials in the app.

## 5. Validate

```bash
python3 <skill>/scripts/validate_atlas.py ~/Documents/Tabula/work/<id>/atlas.json ~/Documents/Tabula/work/<id>/source   # source mode
python3 <skill>/scripts/validate_atlas.py ~/Documents/Tabula/work/<id>/atlas.json                                    # domain mode
```

Done when the output starts with `VALID` and, in source mode, the `N verified excerpt(s) matched` count equals the number of excerpts you marked verified. Fix each error at its cause. A failed excerpt is copied again from the `.txt` file, or deleted when the passage cannot be found. Rerun after every fix.

## 6. Save

Write to `~/Documents/Tabula/atlases/<id>.atlas.json`, or to `$TABULA_ARCHIVE_DIR` when that variable is set. Copy to `<id>.atlas.json.tmp` in that folder first, then rename it, so the app's folder watcher never reads a half-written file. The Tabula desktop app loads the atlas automatically; there is nothing to import. Without the desktop app, the user opens https://tabula-atlas.pages.dev/read/ and drops the file onto the Library, or chooses **Import** there. The file stays in that browser.

## 7. Report

Tell the user in a few neutral sentences:

- the saved path, and how to open it: it is already in the Tabula desktop app's Library; without the desktop app, drop the file into https://tabula-atlas.pages.dev/read/;
- the counts from the `VALID` line;
- the verified-excerpt count (source mode), or what the fact-check corrected and removed (domain mode);
- anything left out and why.
