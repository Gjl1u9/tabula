# Domain mode: a field across time

The map is drafted from knowledge, so a second, independent fact-check pass is part of the build, not an option.

## 1. Scope

Use the field, angle (for example "core theories and their lineage"), and span of years settled in onboarding.

## 2. Draft

- **Timeline eras (2–6)**: consecutive, non-overlapping integer year ranges covering the span. Each era gets equal width on the map whatever its length, so cut eras where the field's character changes.
- **Regions (2–6)**: subfields or schools. Put the region whose landmarks are most recent last: the bottom-left of the map holds the title cartouche, and the layout pushes early bottom-row nodes rightward, off their year.
- **Landmarks (count set by `scale`)**: ideas, each with `year` (first publication or formulation) and `location_tag` set to that year as text.
- **Readings (10–20)**: the canonical works a newcomer should know, each linked to the landmarks it establishes (`primary_node_ids`) or engages (`referenced_node_ids`).
- **Figures**: by the `figures` preference; under `auto`, the people behind the landmarks.

Write it by `atlas-format.md`. Leave `url` off any reading until step 3 confirms it.

### Reading authority policy

`kind: "article"` entries come only from:

1. primary originators and lectures (a Nobel Lecture, an AEA Presidential Address);
2. authoritative academic reviews or research institutions (*Stanford Encyclopedia of Philosophy*, *Journal of Economic Perspectives*, *NBER*, *IMF*, *VoxEU*, *Our World in Data*);
3. vetted editorial science and technology publications (*Quanta Magazine*, *ACM Queue*, *The Economist*).

Content farms, generic secondary blog summaries, and Wikipedia are excluded.

## 3. Fact-check (second layer)

Run this as a separate pass with fresh context and web access: a subagent when your harness has them, otherwise a distinct pass of your own that works from the JSON alone. Brief:

> Fact-check `~/Documents/Tabula/work/<id>/atlas.json` against authoritative sources found on the web. Check every node's year, attribution, and central claim. Check every figure's name, dates, and role. Check every reading's author, title, year, kind, and source, and whether each `article` meets the authority policy. For each reading, find its canonical public URL, open it, and confirm the page is that work. Return a list of corrections, each with the source that supports it, plus the confirmed URLs. Mark anything you could not confirm.

Apply the result:

- Corrections go into the JSON.
- Confirmed URLs are added.
- A reading whose URL could not be confirmed keeps no `url`.
- A reading or claim that could not be confirmed is removed, or rewritten to what the sources support.

Done when every node, figure, and reading has been checked and every correction is applied. Keep the list for the report.

Return to step 3 of `SKILL.md`.
