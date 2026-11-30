#!/usr/bin/env python3
"""
Assign canvas coordinates to atlas nodes so the map passes validate_atlas.py layout checks.

    python3 layout_atlas.py <atlas.json>          # fill nodes that have no coords
    python3 layout_atlas.py <atlas.json> --all    # recompute every node

Regions become horizontal bands (top to bottom by `order`) on the 2200 x 1180 canvas.
- source mode: nodes run left to right in `order`, zig-zagging around the band's midline.
- domain mode with a timeline: x follows `year` on the same equal-width era axis the app draws;
  collisions are resolved by moving within the band, then nudging sideways.
- domain mode without a timeline: each band runs left to right in prerequisite order (the longest chain of edges
  leading to the node), spread over the full width; collisions are resolved the same way.
Bands that reach the lower-left ornaments (compass rose, title cartouche) start further right.
The file is rewritten in place.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from validate_atlas import (  # noqa: E402
    CARTOUCHE_ZONE, COMPASS_CENTER, COMPASS_CLEARANCE, MIN_NODE_SPACING, NODE_X_RANGE,
)

BAND_TOP, BAND_BOTTOM = 135, 1015
X_START, X_START_CLEAR_ORNAMENTS, X_END = 210, 570, 1990
ORNAMENT_TOP = COMPASS_CENTER[1] - COMPASS_CLEARANCE  # bands reaching below this avoid the lower-left
SPACING = MIN_NODE_SPACING + 8


def year_to_x(eras: list[dict], year: int, x_min: float = 110, x_max: float = 2090) -> float:
    """Mirror of TabulaGraph.yearToX (app/graph.js)."""
    seg_w = (x_max - x_min) / len(eras)
    if year <= eras[0]["start_year"]:
        return x_min + 24
    if year >= eras[-1]["end_year"]:
        return x_max - 24
    for i, era in enumerate(eras):
        if era["start_year"] <= year <= era["end_year"]:
            t = (year - era["start_year"]) / max(1, era["end_year"] - era["start_year"])
            return round(x_min + i * seg_w + t * seg_w)
    return (x_min + x_max) / 2


def blocked(x: float, y: float) -> bool:
    x0, x1, y0, y1 = CARTOUCHE_ZONE
    return math.dist((x, y), COMPASS_CENTER) < COMPASS_CLEARANCE or (x0 <= x <= x1 and y0 <= y <= y1)


def prerequisite_depth(nodes: list[dict], edges: list[dict]) -> dict[str, int]:
    """Longest chain of edges leading to each node (0 for foundations); cycles are cut."""
    ids = {n["id"] for n in nodes}
    ups: dict[str, list[str]] = {i: [] for i in ids}
    for e in edges:
        if e.get("from") in ids and e.get("to") in ids:
            ups[e["to"]].append(e["from"])
    memo: dict[str, int] = {}

    def walk(nid: str, seen: frozenset) -> int:
        if nid in memo:
            return memo[nid]
        d = max((walk(u, seen | {nid}) + 1 for u in ups[nid] if u not in seen), default=0)
        memo[nid] = d
        return d

    return {i: walk(i, frozenset()) for i in ids}


def main(argv: list[str]) -> int:
    if len(argv) < 2 or argv[1].startswith("-"):
        print(__doc__.strip())
        return 2
    path = Path(argv[1]).expanduser()
    redo_all = "--all" in argv[2:]
    data = json.loads(path.read_text(encoding="utf-8"))
    domain = data["meta"].get("mode") == "domain"
    eras = (data.get("timeline") or {}).get("eras") or []
    depth = prerequisite_depth(data["nodes"], data["edges"]) if domain and not eras else {}

    regions = sorted(data["regions"], key=lambda r: r.get("order", 0))
    band_h = (BAND_BOTTOM - BAND_TOP) / len(regions)
    amp = max(0.0, min(40.0, band_h * 0.2, (band_h - SPACING) / 2))  # keeps adjacent bands >= SPACING apart

    if redo_all:
        for n in data["nodes"]:
            n.pop("coords", None)
    placed = [tuple(n["coords"]) for n in data["nodes"] if isinstance(n.get("coords"), list)]
    warnings: list[str] = []

    def free(x: float, y: float) -> bool:
        return not blocked(x, y) and all(math.dist((x, y), p) >= SPACING for p in placed)

    for idx, region in enumerate(regions):
        top, bottom = BAND_TOP + idx * band_h, BAND_TOP + (idx + 1) * band_h
        mid = (top + bottom) / 2
        x_start = X_START_CLEAR_ORNAMENTS if bottom > ORNAMENT_TOP else X_START
        todo = [n for n in data["nodes"] if n.get("region_id") == region["id"] and not isinstance(n.get("coords"), list)]
        if not todo:
            continue

        if not domain:
            todo.sort(key=lambda n: n.get("order", 0))
            step = (X_END - x_start) / (len(todo) - 1) if len(todo) > 1 else 0
            if len(todo) > 1 and math.hypot(step, 2 * amp) < MIN_NODE_SPACING:
                warnings.append(f"Region {region['id']!r} has {len(todo)} nodes, too many for one band; split the region or merge nodes")
            for i, n in enumerate(todo):
                x = x_start + i * step if len(todo) > 1 else (x_start + X_END) / 2
                y = mid + (-amp if i % 2 == 0 else amp)
                n["coords"] = [round(x), round(y)]
                placed.append(tuple(n["coords"]))
            continue

        todo.sort(key=lambda n: (depth.get(n["id"], 0), n.get("year", 0), n.get("order", 0)))
        for i, n in enumerate(todo):
            y_offsets = [-amp, amp, 0.0, -2 * amp, 2 * amp] if i % 2 == 0 else [amp, -amp, 0.0, 2 * amp, -2 * amp]
            y_offsets = [o for o in y_offsets if top + 25 <= mid + o <= bottom - 25] or [0.0]
            if eras and isinstance(n.get("year"), int):
                base_x = year_to_x(eras, n["year"])
            elif depth:
                # Each band spans the full width on its own: its nodes run from its most
                # foundational to its most advanced in prerequisite order. Global depth alone
                # would push whole advanced branches to the right and stack the bands diagonally.
                base_x = x_start + (X_END - x_start) * (i / (len(todo) - 1)) if len(todo) > 1 else (x_start + X_END) / 2
            else:
                base_x = (x_start + X_END) / 2
            base_x = min(max(base_x, NODE_X_RANGE[0]), NODE_X_RANGE[1])
            spot = None
            for shift in [0, 45, -45, 90, -90, 135, -135, 180, 225, 270, 315, 360]:
                x = min(max(base_x + shift, NODE_X_RANGE[0]), NODE_X_RANGE[1])
                spot = next(((x, mid + o) for o in y_offsets if free(x, mid + o)), None)
                if spot:
                    if abs(shift) > 90:
                        warnings.append(f"Node {n['id']!r} moved {shift:+d}px from its year position to find space")
                    break
            if spot is None:
                warnings.append(f"Node {n['id']!r} found no free spot in region {region['id']!r}; place it by hand")
                spot = (base_x, mid)
            n["coords"] = [round(spot[0]), round(spot[1])]
            placed.append(tuple(n["coords"]))

    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Laid out {len(data['nodes'])} nodes across {len(regions)} region bands -> {path}")
    for w in warnings:
        print(f"  warning: {w}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
