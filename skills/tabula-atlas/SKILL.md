---
name: tabula-atlas
description: Build a Tabula reading atlas (`.atlas.json`) for a book or paper (EPUB/PDF) or for a knowledge domain, validate it, and save it where the Tabula desktop app loads it. Use when asked to make, map, or chart a Tabula atlas of a book, paper, or field.
---

# Tabula Atlas

An atlas maps the **landmarks** of a work or a field: 20–35 concept nodes grouped into 2–6 regions, joined by directed edges, and indexed by chapters (or readings) and figures. Tabula draws the map; this skill writes the data.

Two modes:

- **source**: one book or paper. Everything is *grounded* in the extracted text, and every excerpt marked `verified: true` is *verbatim*, which the validator proves.
- **domain**: a field across time. Drafted from knowledge, then fact-checked against authoritative sources in a separate pass before it ships.

`<skill>` below is this skill's directory. Run scripts with `python3` (`python` on Windows); they need only the standard library, plus `pypdf` or `pdftotext` for PDFs.

## 1. Intake

Settle these with the user before reading the source:

- **Mode** and **input**: the EPUB/PDF path (source), or the field and its scope (domain).
- **Content language**: the language of the user's request unless they name another. Node titles, prose, relations, summaries, and bios are written in it; excerpts stay in the source's own language.
- **Atlas id**: a lowercase kebab-case slug of the title. List `~/Documents/Tabula/atlases/` and choose an id no file there uses, unless the user asked to replace that atlas.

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

## 4. Validate

```bash
python3 <skill>/scripts/validate_atlas.py ~/Documents/Tabula/work/<id>/atlas.json ~/Documents/Tabula/work/<id>/source   # source mode
python3 <skill>/scripts/validate_atlas.py ~/Documents/Tabula/work/<id>/atlas.json                                    # domain mode
```

Done when the output starts with `VALID` and, in source mode, the `N verified excerpt(s) matched` count equals the number of excerpts you marked verified. Fix each error at its cause. A failed excerpt is copied again from the `.txt` file, or deleted when the passage cannot be found. Rerun after every fix.

## 5. Save

Write to `~/Documents/Tabula/atlases/<id>.atlas.json`, or to `$TABULA_ARCHIVE_DIR` when that variable is set. Copy to `<id>.atlas.json.tmp` in that folder first, then rename it, so the app's folder watcher never reads a half-written file. The Tabula desktop app loads the atlas automatically. In the web version, the user opens it with **Import** in the Library.

## 6. Report

Tell the user in a few neutral sentences:

- the saved path;
- the counts from the `VALID` line;
- the verified-excerpt count (source mode), or what the fact-check corrected and removed (domain mode);
- anything left out and why.
