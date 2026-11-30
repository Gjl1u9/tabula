#!/usr/bin/env python3
"""
Zero-dependency validator for Tabula Atlas v1.0 JSON files.
Checks the JSON schema (atlas.schema.json), foreign-key integrity, canvas layout,
and optional verbatim excerpt verification against an extracted source-text directory.

The copy in plugins/tabula/skills/tabula-atlas/scripts/ must stay byte-identical to scripts/validate_atlas.py
(enforced by tests/test_skill.py).
"""
from __future__ import annotations

import itertools
import json
import math
import re
import sys
from pathlib import Path

SCHEMA_CANDIDATES = (
    Path(__file__).resolve().parent.parent / "schema" / "atlas.schema.json",
    Path(__file__).resolve().parent / "atlas.schema.json",
)

# Logical canvas is 2200 x 1180. Ornaments drawn by the Atlas/Chart editions occupy fixed spots.
NODE_X_RANGE = (150, 2050)
NODE_Y_RANGE = (110, 1040)
COMPASS_CENTER, COMPASS_CLEARANCE = (252, 735), 110
CARTOUCHE_ZONE = (0, 500, 840, 1180)  # x0, x1, y0, y1 (cartouche box 64..444 x 886..1056 plus margin)
MIN_NODE_SPACING = 120

# Embedded figure portraits: small base64 thumbnails only, so one .atlas.json stays portable.
PORTRAIT_DATA_URI = re.compile(r"^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$")
MAX_PORTRAIT_CHARS = 96 * 1024


def _schema_errors(value, schema: dict, path: str, errors: list[str]) -> None:
    """Validate the JSON-schema subset used by atlas.schema.json."""
    typ = schema.get("type")
    type_ok = {
        "object": isinstance(value, dict),
        "array": isinstance(value, list),
        "string": isinstance(value, str),
        "integer": isinstance(value, int) and not isinstance(value, bool),
        "number": isinstance(value, (int, float)) and not isinstance(value, bool),
        "boolean": isinstance(value, bool),
    }
    if typ and not type_ok.get(typ, True):
        errors.append(f"{path}: expected {typ}, got {type(value).__name__}")
        return
    if "const" in schema and value != schema["const"]:
        errors.append(f"{path}: must equal {schema['const']!r}")
    if "enum" in schema and value not in schema["enum"]:
        errors.append(f"{path}: {value!r} not in {schema['enum']}")
    if isinstance(value, str):
        if len(value) < schema.get("minLength", 0):
            errors.append(f"{path}: empty string")
        if "pattern" in schema and not re.search(schema["pattern"], value):
            errors.append(f"{path}: {value!r} does not match {schema['pattern']}")
    if isinstance(value, (int, float)) and "minimum" in schema and value < schema["minimum"]:
        errors.append(f"{path}: {value} < minimum {schema['minimum']}")
    if isinstance(value, dict):
        props = schema.get("properties", {})
        for key in schema.get("required", []):
            if key not in value:
                errors.append(f"{path}: missing required key {key!r}")
        if schema.get("additionalProperties") is False:
            for key in value:
                if key not in props:
                    errors.append(f"{path}: unknown key {key!r}")
        for key, sub in props.items():
            if key in value:
                _schema_errors(value[key], sub, f"{path}.{key}", errors)
    if isinstance(value, list):
        if len(value) < schema.get("minItems", 0) or len(value) > schema.get("maxItems", math.inf):
            errors.append(f"{path}: has {len(value)} items, allowed {schema.get('minItems', 0)}..{schema.get('maxItems', 'any')}")
        prefix = schema.get("prefixItems", [])
        for i, item in enumerate(value):
            sub = prefix[i] if i < len(prefix) else schema.get("items")
            if sub:
                _schema_errors(item, sub, f"{path}[{i}]", errors)


def _layout_errors(nodes: list[dict]) -> list[str]:
    errors = []
    placed = [n for n in nodes if isinstance(n.get("coords"), list) and len(n["coords"]) == 2]
    for n in placed:
        x, y = n["coords"]
        if not (NODE_X_RANGE[0] <= x <= NODE_X_RANGE[1] and NODE_Y_RANGE[0] <= y <= NODE_Y_RANGE[1]):
            errors.append(f"Node {n['id']!r} coords {n['coords']} outside x {NODE_X_RANGE} / y {NODE_Y_RANGE}")
        if math.dist((x, y), COMPASS_CENTER) < COMPASS_CLEARANCE:
            errors.append(f"Node {n['id']!r} coords {n['coords']} sit on the compass rose at {COMPASS_CENTER}")
        x0, x1, y0, y1 = CARTOUCHE_ZONE
        if x0 <= x <= x1 and y0 <= y <= y1:
            errors.append(f"Node {n['id']!r} coords {n['coords']} sit under the title cartouche (x<{x1}, y>{y0})")
    for a, b in itertools.combinations(placed, 2):
        if math.dist(a["coords"], b["coords"]) < MIN_NODE_SPACING:
            errors.append(f"Nodes {a['id']!r} and {b['id']!r} are closer than {MIN_NODE_SPACING}px")
    return errors


def norm(s: str) -> str:
    s = s.replace("“", '"').replace("”", '"').replace("‘", "'").replace("’", "'")
    s = re.sub(r"\[[^\]]*\]", "", s)
    return re.sub(r"\s+", " ", s).strip().lower()


def validate_atlas(atlas_path: Path, source_dir: Path | None = None) -> list[str]:
    data = json.loads(atlas_path.read_text(encoding="utf-8"))

    schema_errors: list[str] = []
    schema_path = next((p for p in SCHEMA_CANDIDATES if p.exists()), None)
    if schema_path is None:
        schema_errors.append("atlas.schema.json not found next to the validator or in ../schema/")
    else:
        _schema_errors(data, json.loads(schema_path.read_text(encoding="utf-8")), "$", schema_errors)
    errors = _check_semantics(data, source_dir)
    return schema_errors + [e for e in errors if e not in schema_errors]


def _check_semantics(data: dict, source_dir: Path | None) -> list[str]:
    errors: list[str] = []

    if data.get("schema_version") != "1.0":
        errors.append(f"Unsupported schema_version: {data.get('schema_version')!r} (expected '1.0')")

    for key in ("meta", "regions", "nodes", "edges"):
        if key not in data:
            errors.append(f"Missing required top-level key: {key}")
    if errors:
        return errors

    mode = data["meta"].get("mode", "source")
    collection_key = "readings" if mode == "domain" and "readings" in data else "chapters"
    if collection_key not in data:
        errors.append(f"Missing required collection key for mode={mode!r}: {collection_key}")
        return errors

    # A domain atlas is either historical (a timeline of eras, every node dated) or conceptual
    # (no timeline; nodes run from foundations to advanced topics and need no year).
    timeline = data.get("timeline") if mode == "domain" else None
    if timeline is not None:
        if not isinstance(timeline.get("eras"), list) or not (2 <= len(timeline["eras"]) <= 6):
            errors.append("A domain timeline needs timeline.eras with 2..6 era entries")
        else:
            prev_end = None
            for era in timeline["eras"]:
                sy, ey = era.get("start_year"), era.get("end_year")
                if not isinstance(sy, int) or not isinstance(ey, int) or sy >= ey:
                    errors.append(f"Invalid era year range in {era.get('id')!r}: {sy}..{ey}")
                if prev_end is not None and sy < prev_end:
                    errors.append(f"Overlapping era start_year in {era.get('id')!r}: {sy} < {prev_end}")
                prev_end = ey

    regions = data["regions"]
    if not (2 <= len(regions) <= 6):
        errors.append(f"regions count must be 2..6, got {len(regions)}")
    region_ids = set()
    for r in regions:
        rid = r.get("id")
        if not rid or rid in region_ids:
            errors.append(f"Invalid or duplicate region id: {rid!r}")
        region_ids.add(rid)

    figures = data.get("figures", [])
    figure_ids = set()
    for f in figures:
        fid = f.get("id")
        if not fid or fid in figure_ids:
            errors.append(f"Invalid or duplicate figure id: {fid!r}")
        figure_ids.add(fid)
        portrait = f.get("portrait")
        if isinstance(portrait, str) and portrait.startswith("data:"):
            # Embedded portraits come from outside the source, so their licence travels with them.
            if not PORTRAIT_DATA_URI.match(portrait):
                errors.append(f"Figure {fid!r}: embedded portrait must be a base64 JPEG, PNG or WebP data URI")
            elif len(portrait) > MAX_PORTRAIT_CHARS:
                errors.append(f"Figure {fid!r}: embedded portrait is {len(portrait) // 1024} KB, limit {MAX_PORTRAIT_CHARS // 1024} KB")
            if "portrait_credit" not in f:
                errors.append(f"Figure {fid!r}: embedded portrait needs portrait_credit (license and source_url)")
        if "portrait_credit" in f and not portrait:
            errors.append(f"Figure {fid!r}: portrait_credit without a portrait")

    node_ids = set()
    for n in data["nodes"]:
        nid = n.get("id")
        if not nid or nid in node_ids:
            errors.append(f"Invalid or duplicate node id: {nid!r}")
        node_ids.add(nid)
        if n.get("region_id") not in region_ids:
            errors.append(f"Node {nid!r} references unknown region_id {n.get('region_id')!r}")
        if timeline is not None and not isinstance(n.get("year"), int):
            errors.append(f"Domain node {nid!r} missing integer year (required when the atlas has a timeline)")
        for fid in n.get("figure_ids", []):
            if fid not in figure_ids:
                errors.append(f"Node {nid!r} references unknown figure_id {fid!r}")

    for i, e in enumerate(data["edges"]):
        if e.get("from") not in node_ids:
            errors.append(f"Edge[{i}] unknown from={e.get('from')!r}")
        if e.get("to") not in node_ids:
            errors.append(f"Edge[{i}] unknown to={e.get('to')!r}")
        if e.get("strength") not in ("strong", "weak"):
            errors.append(f"Edge[{i}] invalid strength={e.get('strength')!r} (expected 'strong' or 'weak')")
        if not e.get("relation"):
            errors.append(f"Edge[{i}] missing relation description")

    seen_pairs = set()
    for e in data["edges"]:
        pair = (e.get("from"), e.get("to"))
        if pair[0] == pair[1]:
            errors.append(f"Edge {pair} links a node to itself")
        elif pair in seen_pairs:
            errors.append(f"Duplicate edge {pair}")
        seen_pairs.add(pair)
    linked = {e.get("from") for e in data["edges"]} | {e.get("to") for e in data["edges"]}
    for nid in sorted(node_ids - linked):
        errors.append(f"Node {nid!r} has no edges")

    valid_kinds = {"book", "paper", "essay", "report", "article"}
    chap_ids = set()
    for c in data[collection_key]:
        cid = c.get("id")
        if not cid or cid in chap_ids:
            errors.append(f"Invalid or duplicate {collection_key[:-1]} id: {cid!r}")
        chap_ids.add(cid)
        if collection_key == "readings":
            kind = c.get("kind")
            if kind is not None and kind not in valid_kinds:
                errors.append(f"Reading {cid!r} has invalid kind={kind!r}")
            url = c.get("url")
            if url is not None and not (isinstance(url, str) and (url.startswith("https://") or url.startswith("http://"))):
                errors.append(f"Reading {cid!r} has invalid url={url!r} (must start with http:// or https://)")
        prim = set(c.get("primary_node_ids", []))
        ref = set(c.get("referenced_node_ids", []))
        for nid in prim | ref:
            if nid not in node_ids:
                errors.append(f"{collection_key[:-1].title()} {cid!r} references unknown node id {nid!r}")
        overlap = prim & ref
        if overlap:
            errors.append(f"{collection_key[:-1].title()} {cid!r} has nodes in both primary and referenced: {sorted(overlap)}")

    if collection_key == "chapters":
        primary_anywhere = {nid for c in data["chapters"] for nid in c.get("primary_node_ids", [])}
        for nid in sorted(node_ids - primary_anywhere):
            errors.append(f"Node {nid!r} is not primary in any chapter")

    errors.extend(_layout_errors(data["nodes"]))

    if source_dir is not None:
        txt_files = sorted(source_dir.glob("*.txt")) if source_dir.is_dir() else []
        if not txt_files:
            errors.append(f"Source text directory {source_dir} is missing or has no .txt files; excerpts were not verified")
            return errors
        corpus = norm("\n".join(p.read_text(encoding="utf-8") for p in txt_files))
        for n in data["nodes"]:
            ex = n.get("excerpt")
            if ex and ex.get("verified"):
                q = ex.get("text", "")
                parts = [p.strip() for p in re.split(r"…|\.\.\.|\[[^\]]+\]", q) if len(p.strip()) >= 18]
                ok = all(norm(p) in corpus for p in parts) if parts else (norm(q) in corpus)
                if not ok:
                    errors.append(f"Node {n['id']!r} excerpt failed verbatim verification against {source_dir}")

    return errors


def main():
    if len(sys.argv) < 2:
        print("Usage: validate_atlas.py <path/to/atlas.json> [source_txt_dir]")
        sys.exit(2)
    atlas_path = Path(sys.argv[1])
    source_dir = Path(sys.argv[2]) if len(sys.argv) >= 3 else None
    errs = validate_atlas(atlas_path, source_dir)
    if errs:
        print(f"VALIDATION FAILED ({len(errs)} error(s)):")
        for e in errs:
            print(f"  - {e}")
        sys.exit(1)
    data = json.loads(atlas_path.read_text(encoding="utf-8"))
    mode = data["meta"].get("mode", "source")
    col_key = "readings" if mode == "domain" and "readings" in data else "chapters"
    ex_cnt = sum(1 for n in data["nodes"] if n.get("excerpt"))
    print(
        f"VALID Tabula v1.0 Atlas ({mode}): {data['meta']['title']} — "
        f"{len(data['regions'])} regions, {len(data['nodes'])} nodes ({ex_cnt} excerpts), "
        f"{len(data['edges'])} edges, {len(data[col_key])} {col_key}, {len(data.get('figures', []))} figures"
    )
    verified = sum(1 for n in data["nodes"] if (n.get("excerpt") or {}).get("verified"))
    if verified and source_dir is not None:
        print(f"  {verified} verified excerpt(s) matched verbatim against {source_dir}")
    elif verified:
        print(f"  {verified} excerpt(s) marked verified were NOT checked: pass the source text directory as the second argument")


if __name__ == "__main__":
    main()
