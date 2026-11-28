#!/usr/bin/env python3
"""
Migrate the prototype 'What Is Real?' Markdown dataset into a canonical
Tabula Atlas v1.0 JSON file (examples/what-is-real/atlas.json) and copy portraits.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
from pathlib import Path

TABULA_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = TABULA_ROOT / "examples" / "what-is-real"
OUT_JSON = OUT_DIR / "atlas.json"
OUT_PORTRAITS = OUT_DIR / "portraits"

# Per Tabula v1.0 optional excerpt policy, omit excerpts on purely transitional
# or summary narration nodes; keep standalone historical quotes and core thesis statements.
OMIT_EXCERPT_IDS = {
    "copenhagen-myth",
    "epr-dilemma",
    "de-broglie-1927",
    "bohm-pilot-wave",
    "everett-many-worlds",
    "delayed-choice-four-views",
    "aspect-1982",
    "physics-philosophy-schism",
}

REGIONS = [
    {
        "id": "orthodoxy",
        "title": "The Orthodoxy",
        "short_label": "Orthodoxy",
        "subtitle": "Formation and institutionalization of the Copenhagen consensus",
        "latin_title": "TERRA COPENHAGEN",
        "order": 1,
    },
    {
        "id": "challenge",
        "title": "The Challenge",
        "short_label": "Challenge",
        "subtitle": "Realist objections, paradoxes, and logical refutations",
        "latin_title": "TERRA DUBII",
        "order": 2,
    },
    {
        "id": "alternatives",
        "title": "Alternative Worlds",
        "short_label": "Alternatives",
        "subtitle": "Pilot waves, many worlds, decoherence, and spontaneous collapse",
        "latin_title": "TERRA REALITATIS",
        "order": 3,
    },
    {
        "id": "experiments",
        "title": "Tests & Cosmos",
        "short_label": "Tests & Cosmos",
        "subtitle": "Experimental Bell tests, quantum information, and cosmology",
        "latin_title": "ARCHIPELAGUS COSMI",
        "order": 4,
    },
]


def unquote(val: str) -> str:
    v = val.strip()
    if len(v) >= 2 and v[0] == '"' and v[-1] == '"':
        try:
            return json.loads(v)
        except Exception:
            return v[1:-1]
    return v


def parse_list_inline(val: str) -> list[str]:
    inner = val.strip().strip("[]").strip()
    if not inner:
        return []
    return [unquote(x) for x in inner.split(",") if x.strip()]


def parse_node_md(path: Path) -> dict:
    raw = path.read_text(encoding="utf-8")
    m = re.match(r"^---\n(.*?)\n---\n?(.*)$", raw, re.DOTALL)
    fm_text, body = (m.group(1), m.group(2).lstrip("\n")) if m else ("", raw)
    data = {"people": [], "primary_quote": None, "links": [], "verified": True}
    lines = fm_text.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
            continue
        if line.startswith("primary_quote:"):
            i += 1
            pq = {"text": "", "attribution": "", "chapter_ref": ""}
            while i < len(lines) and (lines[i].startswith("  ") or not lines[i].strip()):
                s = lines[i].strip()
                if s.startswith("text:"):
                    pq["text"] = unquote(s.split(":", 1)[1])
                elif s.startswith("attribution:"):
                    pq["attribution"] = unquote(s.split(":", 1)[1])
                elif s.startswith("chapter_ref:"):
                    pq["chapter_ref"] = unquote(s.split(":", 1)[1])
                i += 1
            if pq["text"]:
                data["primary_quote"] = pq
            continue
        if line.startswith("links:"):
            if line.strip() == "links: []":
                i += 1
                continue
            i += 1
            cur = None
            while i < len(lines) and (lines[i].startswith("  ") or not lines[i].strip()):
                s = lines[i].strip()
                if s.startswith("- "):
                    if cur:
                        data["links"].append(cur)
                    cur = {"target": "", "weight": 2, "relation": ""}
                    rest = s[2:]
                    if ":" in rest:
                        k, v = rest.split(":", 1)
                        val = unquote(v)
                        cur[k.strip()] = int(val) if k.strip() == "weight" else val
                elif ":" in s and cur is not None:
                    k, v = s.split(":", 1)
                    val = unquote(v)
                    cur[k.strip()] = int(val) if k.strip() == "weight" else val
                i += 1
            if cur:
                data["links"].append(cur)
            continue
        if ":" in line:
            k, v = line.split(":", 1)
            k, v = k.strip(), v.strip()
            if k == "coords":
                nums = [float(x) for x in parse_list_inline(v)]
                data[k] = nums if len(nums) == 2 else [0, 0]
            elif k == "people":
                data[k] = parse_list_inline(v)
            elif k == "order":
                data[k] = int(v)
            elif k == "verified":
                data[k] = v.lower() == "true"
            else:
                data[k] = unquote(v)
        i += 1
    data.setdefault("id", path.stem)
    data["body"] = body.strip()
    return data


def parse_person_md(path: Path) -> dict:
    raw = path.read_text(encoding="utf-8")
    m = re.match(r"^---\n(.*?)\n---\n?(.*)$", raw, re.DOTALL)
    fm_text, body = (m.group(1), m.group(2).lstrip("\n")) if m else ("", raw)
    data = {"portrait": ""}
    for line in fm_text.splitlines():
        if ":" not in line:
            continue
        k, v = line.split(":", 1)
        k, v = k.strip(), v.strip()
        if k == "order":
            data[k] = int(v)
        elif k != "chapters":
            data[k] = unquote(v)
    data.setdefault("id", path.stem)
    data["body"] = body.strip()
    return data


def parse_chapter_md(path: Path) -> dict:
    raw = path.read_text(encoding="utf-8")
    m = re.match(r"^---\n(.*?)\n---\n?(.*)$", raw, re.DOTALL)
    fm_text, body = (m.group(1), m.group(2).lstrip("\n")) if m else ("", raw)
    data = {"core_nodes": [], "callback_nodes": [], "order": 0}
    for line in fm_text.splitlines():
        if ":" not in line:
            continue
        k, v = line.split(":", 1)
        k, v = k.strip(), v.strip()
        if k in ("core_nodes", "callback_nodes"):
            data[k] = parse_list_inline(v)
        elif k == "order":
            data[k] = int(v)
        else:
            data[k] = unquote(v)
    data.setdefault("id", path.stem)
    data["summary"] = body.strip()
    return data


def main():
    parser = argparse.ArgumentParser(description="Migrate legacy Markdown atlas directory to Tabula v1.0 JSON")
    parser.add_argument("--source", type=Path, required=True, help="Path to legacy Markdown atlas root directory")
    args = parser.parse_args()
    proto_root = args.source.resolve()
    if not proto_root.exists():
        print(f"Source directory not found: {proto_root}", file=sys.stderr)
        sys.exit(1)

    raw_nodes = [parse_node_md(p) for p in sorted((proto_root / "content" / "nodes").glob("*.md"))]
    raw_nodes.sort(key=lambda n: (n.get("order", 0), n["id"]))

    raw_people = [parse_person_md(p) for p in sorted((proto_root / "content" / "people").glob("*.md"))]
    raw_people.sort(key=lambda p: (p.get("order", 0), p["name"]))

    raw_chapters = [parse_chapter_md(p) for p in sorted((proto_root / "content" / "chapters").glob("*.md"))]
    raw_chapters.sort(key=lambda c: c.get("order", 0))

    nodes = []
    edges = []
    for n in raw_nodes:
        node_obj = {
            "id": n["id"],
            "order": n["order"],
            "title": n["title"],
            "region_id": n["region"],
            "location_tag": n.get("chapter_tag", ""),
            "figure_ids": n.get("people", []),
            "content_md": n["body"],
            "coords": n["coords"],
        }
        pq = n.get("primary_quote")
        if pq and pq.get("text") and n["id"] not in OMIT_EXCERPT_IDS:
            ex = {
                "text": pq["text"],
                "location": pq.get("chapter_ref") or n.get("chapter_tag", ""),
                "verified": bool(n.get("verified", True)),
            }
            if pq.get("attribution"):
                ex["attribution"] = pq["attribution"]
            node_obj["excerpt"] = ex
        nodes.append(node_obj)

        for l in n.get("links", []):
            edges.append({
                "from": n["id"],
                "to": l["target"],
                "strength": "strong" if int(l.get("weight", 2)) >= 3 else "weak",
                "relation": l["relation"],
            })

    chapters = []
    for c in raw_chapters:
        ch_obj = {
            "id": c["id"],
            "order": c["order"],
            "label": c["label"],
            "title": c["title"],
            "summary": c["summary"],
            "primary_node_ids": c.get("core_nodes", []),
            "referenced_node_ids": c.get("callback_nodes", []),
        }
        part = (c.get("part") or "").strip()
        if part.startswith("Part "):
            ch_obj["group"] = part
        if c.get("subtitle"):
            ch_obj["subtitle"] = c["subtitle"]
        chapters.append(ch_obj)

    figures = []
    for p in raw_people:
        fig_obj = {
            "id": p["id"],
            "order": p["order"],
            "name": p["name"],
            "role": p.get("stance", ""),
            "bio_md": p["body"],
        }
        if p.get("part_role"):
            fig_obj["summary_role"] = p["part_role"]
        if p.get("portrait"):
            fig_obj["portrait"] = p["portrait"]
        figures.append(fig_obj)

    atlas = {
        "schema_version": "1.0",
        "meta": {
            "id": "what-is-real",
            "mode": "source",
            "title": "What Is Real?",
            "author": "Adam Becker",
            "subtitle": "The Unfinished Quest for the Meaning of Quantum Physics",
            "source_type": "book",
            "language": "zh-Hant",
        },
        "regions": REGIONS,
        "nodes": nodes,
        "edges": edges,
        "chapters": chapters,
        "figures": figures,
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(atlas, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    src_portraits = proto_root / "web" / "portraits"
    if src_portraits.exists():
        OUT_PORTRAITS.mkdir(parents=True, exist_ok=True)
        copied = 0
        for img in sorted(src_portraits.glob("*")):
            if img.is_file():
                shutil.copy2(img, OUT_PORTRAITS / img.name)
                copied += 1
        print(f"Migrated {OUT_JSON} ({len(nodes)} nodes, {len(edges)} edges, {len(chapters)} chapters, {len(figures)} figures) + {copied} portraits.")
    else:
        print(f"Migrated {OUT_JSON} (no portraits dir found).")


if __name__ == "__main__":
    main()
