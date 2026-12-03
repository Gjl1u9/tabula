# Domain mode: a field of knowledge

The map is drafted from knowledge, so a second, independent fact-check pass is part of the build, not an option.

## 1. Scope

Use the field, focus (for example "core theories and their lineage"), map shape, and span of years settled in onboarding.

The map's axis follows the shape the user chose; when they left it to you, choose:

- **History** (a timeline): how the field developed. Use it when a span of years is given, or when the field is best understood through its development (a science, a school of thought, a technology).
- **Concepts** (no timeline): how the field's ideas depend on one another, from foundations to advanced topics. Use it when the user leaves history out, or when the field is a body of knowledge learned by prerequisites (the branches of mathematics, a programming discipline). Leave out `timeline` and every node's `year`; set `location_tag` to the region's short label, and `meta.author` to `Domain Exploration`. The layout places each node by the longest chain of prerequisites leading to it.

## 2. Draft

- **Timeline eras (2–6, history only)**: consecutive, non-overlapping integer year ranges covering the span. Each era gets equal width on the map whatever its length, so cut eras where the field's character changes.
- **Regions (2–6)**: subfields, branches or schools. On a concepts map, order them from the most foundational to the most advanced and keep each to about seven landmarks. On a history map, put the region whose landmarks are most recent last: the bottom-left of the map holds the title cartouche, and the layout pushes early bottom-row nodes rightward, off their year. Every era is drawn at the same width, so one region holds about three landmarks per era: spread a busy period across regions, or cut the eras so it gets more than one.
- **Landmarks (count set by `scale`)**: ideas. On a history map, each has `year` and `location_tag` set to that year as text; the year is that of the publication the field dates the idea by: usually the journal article or book scholars cite, not an earlier working paper, technical report or draft.
- **Readings (10–20)**: by the `readings` and `reading_kinds` preferences and the reading years in the scope. With `readings: no`, write `"readings": []` and skip every reading step below. Otherwise list only the chosen kinds published in the chosen years; fewer than 10 is fine when few canonical works fit, and a landmark whose works fall outside the limits is primary in no reading. The readings are the canonical works a newcomer should know, each dated by the version listed (the journal article's year, the book's first edition), each linked to the landmarks it establishes (`primary_node_ids`) or engages (`referenced_node_ids`).
- **Figures**: by the `figures` preference; under `auto`, the people behind the landmarks.

Write it by `atlas-format.md`. Leave `url` off any reading until step 3 confirms it.

### Reading authority policy

`kind: "article"` entries come only from:

1. primary originators and lectures (a Nobel Lecture, an AEA Presidential Address);
2. authoritative academic reviews or research institutions (*Stanford Encyclopedia of Philosophy*, *Journal of Economic Perspectives*, *NBER*, *IMF*, *VoxEU*, *Our World in Data*);
3. vetted editorial science and technology publications (*Quanta Magazine*, *ACM Queue*, *The Economist*).

Content farms, generic secondary blog summaries, and Wikipedia are excluded.

## 3. Fact-check (second layer)

Run this as a separate pass with fresh context and web access: a subagent when your harness has them (in Claude Code with `model` set to `sonnet`; elsewhere the harness's comparable mid-size model), otherwise a distinct pass of your own that works from the JSON alone. Brief:

> Fact-check `~/Documents/Tabula/work/<id>/atlas.json` against authoritative sources found on the web. Check every node's year (the publication the field dates it by, not an earlier working paper or report) when it has one, its attribution, its central claim, and the prerequisites its prose names. Check every figure's name, dates, and role. Check every reading's author, title, year, kind, and source, and whether each `article` meets the authority policy. For each reading, find its canonical public URL, open it, and confirm the page is that work. Return a list of corrections, each with the source that supports it, plus the confirmed URLs. Mark anything you could not confirm.

Apply the result:

- Corrections go into the JSON.
- Confirmed URLs are added.
- A reading whose URL could not be confirmed keeps no `url`.
- A reading or claim that could not be confirmed is removed, or rewritten to what the sources support.

Done when every node, figure, and reading has been checked and every correction is applied. Keep the list for the report.

Return to step 3 of `SKILL.md`.
