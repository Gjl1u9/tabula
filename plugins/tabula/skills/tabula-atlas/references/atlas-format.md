# Atlas format (Spec v1.0)

The contract is [`../schema/atlas.schema.json`](../schema/atlas.schema.json), and `validate_atlas.py` enforces it: unknown keys are errors. Each relationship is stored once; Tabula derives the reverse indices.

## Voice

The atlas is a calm, factual reading guide: analytical, no hype, no exclamation marks. Write in the content language. Mark key terms in **bold**; when the content language differs from the source's, follow a term's first mention with the original in parentheses: **波函數（Wave Function）**. `content_md` supports `**bold**` and `*italic*`.

### Audience

The `audience` preference changes how much the prose assumes, never the tone.

| | `intro` (default) | `advanced` |
| :--- | :--- | :--- |
| Terms | Each technical term gets a plain one-clause gloss the first time a node uses it | Terms used as the work uses them, defined only where the work defines them |
| Notation | Described in words; a formula appears only when the argument turns on it, followed by what it says | Kept as the work writes it |
| Argument | The idea, the work's clearest example of it, and why it matters downstream | The idea, the steps of the work's argument, and its exact claims and limits |
| Length | 150–250 words, or 250–400 CJK characters | 200–300 words, or 300–450 CJK characters |

Lengths are targets, not limits, and exclude the original-language terms in parentheses.

Both levels stay grounded in the same text; `intro` chooses the work's own examples over outside analogies.

## Skeleton

```json
{
  "schema_version": "1.0",
  "meta": { "id": "…", "mode": "source", "title": "…", "author": "…", "subtitle": "…", "source_type": "book", "language": "zh-Hant" },
  "regions": [],
  "nodes": [],
  "edges": [],
  "chapters": [],
  "figures": []
}
```

Domain mode replaces `chapters` with `readings`, and a history map adds `"timeline": { "eras": [ … ] }` (a concepts map has none; see `domain-mode.md`).

## meta

- `title`, `subtitle`, `author`: the work's own (source mode). In domain mode, `title` is the field and `author` reads like `Domain Exploration · 1776–2020s`.
- `source_type`: `book`, `paper`, or `article`; `domain` in domain mode.
- `language`: BCP 47 tag of the content language (`zh-Hant`, `en`, `ja`).

## regions (2–6)

`id`, `order` (1…), `title`, `short_label` (14 characters or fewer, shown as a map tab), `subtitle` (one line naming what the region holds), and optional `latin_title` (a Latin-style watermark in capitals, such as `TERRA NUMERORUM` or `MARE PROBABILITATIS`). Region titles, short labels, and subtitles are in English: they double as map navigation.

## nodes (count set by `scale`: concise 18–22, full 28–35)

| Field | Rule |
| :--- | :--- |
| `id` | kebab-case slug, unique |
| `order` | 1…N in the work's reading order |
| `title` | the landmark's name, short enough for a map label (about 6 words or 14 CJK characters) |
| `region_id` | one region |
| `location_tag` | where it lives, in the chapter `label` form: `Ch. 7`, `Preface`, `Ch. 7 · Sec. 3`; in domain mode, the year (history) or the region's short label (concepts) |
| `year` / `year_end` | domain mode with a timeline: integer year (required), optional end year; none on a concepts map |
| `figure_ids` | figures involved, `[]` when none |
| `content_md` | 2–3 paragraphs at the length the audience sets: what the idea is, how the work argues it, and what it sets up downstream |
| `excerpt` | optional, see below |

Leave `coords` to `layout_atlas.py`.

### excerpt

`{ "text": …, "location": "Ch. 1 · <chapter title>", "attribution": "<author or speaker>", "verified": true }`

- Give a node an excerpt when the work has a genuinely representative line for it: a thesis, a definition, a decisive remark. There is no quota; a work full of thesis sentences can have one on every node, and a transitional node gets none.
- `text` is copied character for character from the extracted `.txt`, in the source's language: one to three sentences.
- `…` elides a gap; every kept piece is at least 18 characters. `[square brackets]` mark an editorial insertion, and matching ignores them.
- Curly and straight quotes and whitespace differences are tolerated. Anything else that differs fails.

## edges

`{ "from": upstream_id, "to": downstream_id, "strength": "strong" | "weak", "relation": "…" }`

- **Direction**: `from` is what `to` builds on, such as a prerequisite, a cause, or an earlier step.
- **`strong`**: a direct dependency or pivotal turn. **`weak`**: a secondary influence, contrast, or echo.
- **`relation`**: one sentence in the content language saying how `from` leads to `to`.
- Aim for 1.5–2 edges per node; every node has at least one edge.

## chapters (source mode)

`id` (`ch-01`), `order`, `label`, `title` (the work's chapter title, untranslated), optional `subtitle` and `group` (the Part it sits in, such as `Part I: …`), `summary` (1–2 sentences), `primary_node_ids` (landmarks introduced here), and `referenced_node_ids` (earlier landmarks this chapter leans on).

- **Which sections**: every body section from `source-mode.md` step 1, in reading order. Front matter that argues (preface, foreword, introduction) takes `order` 0; the numbered chapters follow from 1.
- **`label`**: `Ch. ` plus the work's own numeral (`Ch. 7`, `Ch. VII`) for numbered chapters; `Sec. ` plus the section number (`Sec. 5`) for a paper's numbered sections; the work's own name (`Preface`, `Introduction`, `Abstract`, `Epilogue`, `Appendix A`) otherwise. A timeline, chronology, or cast list before the first chapter is front matter, not a chapter.
- **Coverage**: every node is primary in at least one chapter and never both primary and referenced in the same chapter. A chapter may have no primary node of its own when the scale leaves fewer landmarks than chapters; it then lists the landmarks it leans on as referenced.

## readings (domain mode)

As chapters, plus `year`, `kind` (`book`, `paper`, `essay`, `report`, or `article`), `source` (the publisher of a book or report, the journal or venue of a paper or article), and `url` (only when confirmed in the fact-check). `label` reads like `1776 · Book`; `subtitle` is the authors, then ` — ` and the title in the content language when it differs: `Adam Smith — 國富論` (the app shows the two parts as the author row and the translated title). The list may be empty when the reader asked for no readings.

## figures

When the `figures` preference leaves no one to list, write `"figures": []`. Otherwise each figure has `id`, `order`, `name` (in the content language, with the original in parentheses when it differs: `尼爾斯·波耳 (Niels Bohr)`), `role` (one line), `summary_role` (a short tag such as `1885–1962 · Part I–II`; start it with the person's life years whenever they are known, `1955– ·` for the living, because the portrait step matches people by those years), and `bio_md` (one or two paragraphs about the person's part in the work, grounded like everything else). Leave out `portrait` and `portrait_credit`; `fetch_portraits.py` adds them.

## timeline (domain mode, history maps only)

`eras`: 2–6 entries of `{ "id", "label", "start_year", "end_year" }`, consecutive and non-overlapping.
