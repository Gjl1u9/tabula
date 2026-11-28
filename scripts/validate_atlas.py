#!/usr/bin/env python3
"""
Zero-dependency validator for Tabula Atlas v1.0 JSON files.
Checks structural schema constraints, foreign-key integrity, and optional source-text quote verification.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path


def norm(s: str) -> str:
    s = s.replace("“", '"').replace("”", '"').replace("‘", "'").replace("’", "'")
    s = re.sub(r"\[[^\]]*\]", "", s)
    return re.sub(r"\s+", " ", s).strip().lower()


def validate_atlas(atlas_path: Path, source_dir: Path | None = None) -> list[str]:
    errors: list[str] = []
    data = json.loads(atlas_path.read_text(encoding="utf-8"))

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

    if mode == "domain":
        timeline = data.get("timeline")
        if not timeline or not isinstance(timeline.get("eras"), list) or not (2 <= len(timeline["eras"]) <= 6):
            errors.append("Domain mode requires timeline.eras with 2..6 era entries")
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

    node_ids = set()
    for n in data["nodes"]:
        nid = n.get("id")
        if not nid or nid in node_ids:
            errors.append(f"Invalid or duplicate node id: {nid!r}")
        node_ids.add(nid)
        if n.get("region_id") not in region_ids:
            errors.append(f"Node {nid!r} references unknown region_id {n.get('region_id')!r}")
        if mode == "domain" and not isinstance(n.get("year"), int):
            errors.append(f"Domain node {nid!r} missing integer year")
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

    if source_dir and source_dir.exists():
        corpus = norm("\n".join(p.read_text(encoding="utf-8") for p in sorted(source_dir.glob("*.txt"))))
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


if __name__ == "__main__":
    main()
