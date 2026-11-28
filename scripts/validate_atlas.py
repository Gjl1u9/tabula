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

    for key in ("meta", "regions", "nodes", "edges", "chapters"):
        if key not in data:
            errors.append(f"Missing required top-level key: {key}")
    if errors:
        return errors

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

    chap_ids = set()
    for c in data["chapters"]:
        cid = c.get("id")
        if not cid or cid in chap_ids:
            errors.append(f"Invalid or duplicate chapter id: {cid!r}")
        chap_ids.add(cid)
        prim = set(c.get("primary_node_ids", []))
        ref = set(c.get("referenced_node_ids", []))
        for nid in prim | ref:
            if nid not in node_ids:
                errors.append(f"Chapter {cid!r} references unknown node id {nid!r}")
        overlap = prim & ref
        if overlap:
            errors.append(f"Chapter {cid!r} has nodes in both primary and referenced: {sorted(overlap)}")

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
    ex_cnt = sum(1 for n in data["nodes"] if n.get("excerpt"))
    print(
        f"VALID Tabula v1.0 Atlas: {data['meta']['title']} — "
        f"{len(data['regions'])} regions, {len(data['nodes'])} nodes ({ex_cnt} excerpts), "
        f"{len(data['edges'])} edges, {len(data['chapters'])} chapters, {len(data.get('figures', []))} figures"
    )


if __name__ == "__main__":
    main()
