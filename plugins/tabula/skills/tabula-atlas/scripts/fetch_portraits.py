#!/usr/bin/env python3
"""
Add Wikimedia Commons portraits to an atlas's figures, in place. Standard library only.

For each figure without a portrait:
  1. search Wikidata for the original-language name (the part in parentheses, if any) and keep
     candidates that are humans (P31 = Q5);
  2. choose the candidate whose birth / death years match the years in `summary_role`;
  3. take its image (P18) from Commons only under public domain, CC0, CC BY or CC BY-SA, and embed
     a 250 px thumbnail as a data URI with `portrait_credit` (author, licence, file page).

Figures it cannot match by years are listed as AMBIGUOUS with their candidates. Decide which
candidate is the same person (or none) and rerun with `--pick <figure-id>=<Qid>`; figures that
already have a portrait are left alone. A figure without a match keeps the app's initials badge.

Usage:
  python3 fetch_portraits.py <atlas.json> [--pick figure-id=Q123 ...] [--skip figure-id ...]

The harness port is harness/lib/portraits.mjs; keep the matching and licence rules in step.
"""
from __future__ import annotations

import base64
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

WIKIDATA = "https://www.wikidata.org/w/api.php"
COMMONS = "https://commons.wikimedia.org/w/api.php"
USER_AGENT = "Tabula/0.1 (atlas portrait fetcher)"  # generic client name, no contact details
THUMB_WIDTHS = (250, 120)  # Wikimedia standard thumbnail steps
MAX_BYTES = 60 * 1024  # keeps the data URI under the validator's 96 KB limit
GAP_SECONDS = 0.25  # Wikimedia asks automated clients for one request at a time

_last_request = 0.0


def search_name(name: str) -> str:
    m = re.search(r"[(（]([^()（）]+)[)）]\s*$", name)  # ASCII or full-width parentheses
    return (m.group(1) if m else name).strip()


def years_of(summary_role: str) -> tuple[int, int | None] | None:
    m = re.search(r"(?<!\d)(\d{3,4})\s*[–—-]\s*(\d{3,4})?(?!\d)", summary_role or "")
    if m:
        return int(m.group(1)), int(m.group(2)) if m.group(2) else None
    b = re.search(r"\bb\.\s*(\d{3,4})(?!\d)", summary_role or "")  # "b. 1906"
    return (int(b.group(1)), None) if b else None


def is_free_license(code: str, short: str) -> bool:
    code = (code or "").lower()
    if re.search(r"(^|-)(nc|nd)(-|$)", code) or re.search(r"\b(nc|nd)\b", short or "", re.I):
        return False
    if code:
        return bool(re.match(r"^(pd|cc0|cc-by-(sa-)?\d)", code))
    return bool(re.match(r"^(public domain|cc0|cc by(-sa)? \d)", (short or "").strip(), re.I))


def plain_text(markup: str) -> str:
    text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]*>", " ", markup or ""))).strip()
    return re.sub(r"^(.+?) \1$", r"\1", text)[:160]


def get(url: str, raw: bool = False):
    global _last_request
    for attempt in range(4):
        wait = _last_request + GAP_SECONDS - time.time()
        if wait > 0:
            time.sleep(wait)
        _last_request = time.time()
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Api-User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=30) as res:
                body = res.read()
                ctype = res.headers.get("Content-Type", "").split(";")[0].strip()
        except urllib.error.HTTPError as e:
            if (e.code == 429 or e.code >= 500) and attempt < 3:
                time.sleep(max(float(e.headers.get("Retry-After") or 0), 2 * 2**attempt))
                continue
            raise
        if raw:
            return ctype, body
        data = json.loads(body)
        if "error" in data:
            raise RuntimeError(f"{urllib.parse.urlparse(url).netloc}: {data['error'].get('code')}")
        return data
    raise RuntimeError("unreachable")


def api(base: str, **params: str) -> str:
    return f"{base}?{urllib.parse.urlencode({'format': 'json', 'formatversion': '2', **params})}"


def _year(claims: dict, prop: str) -> int | None:
    try:
        t = claims[prop][0]["mainsnak"]["datavalue"]["value"]["time"]
    except (KeyError, IndexError, TypeError):
        return None
    m = re.match(r"^([+-])(\d+)-", t)
    return (int(m.group(2)) * (-1 if m.group(1) == "-" else 1)) if m else None


def _chunks(xs: list, n: int) -> list[list]:
    return [xs[i:i + n] for i in range(0, len(xs), n)]


def _file_title(name: str) -> str:
    return "File:" + name.replace("_", " ")


def search_ids(name: str) -> list[str]:
    found = get(api(WIKIDATA, action="wbsearchentities", search=name, language="en", uselang="en", type="item", limit="7"))
    return [s["id"] for s in found.get("search", [])]


def human_candidates(ids: list[str], ents: dict) -> list[dict]:
    out = []
    for qid in ids:
        e = ents.get(qid) or {}
        claims = e.get("claims", {})
        if not any(c.get("mainsnak", {}).get("datavalue", {}).get("value", {}).get("id") == "Q5" for c in claims.get("P31", [])):
            continue
        image = ""
        try:
            image = claims["P18"][0]["mainsnak"]["datavalue"]["value"]
        except (KeyError, IndexError, TypeError):
            pass
        out.append({
            "qid": qid,
            "label": e.get("labels", {}).get("en", {}).get("value", ""),
            "description": e.get("descriptions", {}).get("en", {}).get("value", ""),
            "birth": _year(claims, "P569"),
            "death": _year(claims, "P570"),
            "image": image,
        })
    return out


def entities(ids: list[str]) -> dict:
    out: dict = {}
    for part in _chunks(sorted(set(ids)), 50):
        out.update(get(api(WIKIDATA, action="wbgetentities", ids="|".join(part), props="claims|labels|descriptions", languages="en")).get("entities", {}))
    return out


def match_by_years(cands: list[dict], years) -> list[dict]:
    if not years:
        return []
    birth, death = years

    def fits(slack: int) -> list[dict]:
        return [c for c in cands if c["birth"] is not None and abs(c["birth"] - birth) <= slack
                and (death is None or (c["death"] is not None and abs(c["death"] - death) <= slack))]

    return fits(0) or fits(1)


def image_infos(file_names: list[str], width: int) -> dict[str, dict | None]:
    out: dict[str, dict | None] = {}
    for part in _chunks(sorted(set(file_names)), 50):
        q = get(api(COMMONS, action="query", titles="|".join(_file_title(n) for n in part), prop="imageinfo", iiprop="url|mime|extmetadata", iiurlwidth=str(width)))
        normalized = {n["from"]: n["to"] for n in q.get("query", {}).get("normalized", [])}
        by_title = {pg["title"]: (pg.get("imageinfo") or [None])[0] for pg in q.get("query", {}).get("pages", [])}
        for name in part:
            t = _file_title(name)
            out[name] = by_title.get(normalized.get(t, t))
    return out


def portrait_from(info: dict | None) -> tuple[str, str | None, dict | None]:
    if not info:
        return "image_missing", None, None
    meta = {k: str(v.get("value", "")) for k, v in (info.get("extmetadata") or {}).items()}
    if not is_free_license(meta.get("License", ""), meta.get("LicenseShortName", "")):
        return f"license_rejected ({meta.get('LicenseShortName') or 'unknown'})", None, None
    ctype, body = get(info["thumburl"], raw=True)
    if ctype not in ("image/jpeg", "image/png", "image/webp"):
        return f"format_rejected ({ctype})", None, None
    if len(body) > MAX_BYTES:
        return "too_large", None, None
    credit = {"license": meta.get("LicenseShortName") or meta.get("License"), "source_url": info["descriptionurl"]}
    author = plain_text(meta.get("Artist", ""))
    if author:
        credit["author"] = author
    if meta.get("LicenseUrl"):
        credit["license_url"] = meta["LicenseUrl"]
    return "ok", f"data:{ctype};base64,{base64.b64encode(body).decode('ascii')}", credit


def main() -> int:
    args = sys.argv[1:]
    if not args or args[0].startswith("-"):
        print(__doc__.strip().split("Usage:")[1].strip(), file=sys.stderr)
        return 2
    path = Path(args[0])
    picks: dict[str, str] = {}
    skips: set[str] = set()
    i = 1
    while i < len(args):
        if args[i] == "--pick" and i + 1 < len(args) and "=" in args[i + 1]:
            fid, qid = args[i + 1].split("=", 1)
            picks[fid] = qid
            i += 2
        elif args[i] == "--skip" and i + 1 < len(args):
            skips.add(args[i + 1])
            i += 2
        else:
            print(f"Unknown argument {args[i]}", file=sys.stderr)
            return 2

    data = json.loads(path.read_text(encoding="utf-8"))
    figures = [f for f in data.get("figures", []) if not f.get("portrait") and f["id"] not in skips]
    net_errors = (urllib.error.URLError, RuntimeError, KeyError, ValueError)

    # 1. one search per figure, then one batched entity lookup (Wikimedia throttles bursts)
    hits: dict[str, list[str]] = {}
    for f in figures:
        try:
            hits[f["id"]] = search_ids(search_name(f["name"]))
        except net_errors as e:
            print(f"{f['id']}: error ({e})")
    try:
        ents = entities([q for ids in hits.values() for q in ids])
    except net_errors as e:
        print(f"entity lookup failed ({e})")
        hits, ents = {}, {}

    # 2. choose by --pick, else by life years
    chosen: dict[str, dict] = {}
    ambiguous = []
    for f in figures:
        if f["id"] not in hits:
            continue
        cands = human_candidates(hits[f["id"]], ents)
        if f["id"] in picks:
            c = next((c for c in cands if c["qid"] == picks[f["id"]]), None)
            if c:
                chosen[f["id"]] = c
            else:
                print(f"{f['id']}: {picks[f['id']]} is not among the candidates")
            continue
        if not cands:
            print(f"{f['id']}: not_found")
            continue
        matched = match_by_years(cands, years_of(f.get("summary_role", "")))
        if len(matched) == 1:
            chosen[f["id"]] = matched[0]
        else:
            ambiguous.append((f, matched or cands))

    # 3. batched Commons metadata; an oversized thumbnail retries at the next width
    by_id = {f["id"]: f for f in figures}
    pending = []
    for fid, c in chosen.items():
        if c["image"]:
            pending.append(fid)
        else:
            print(f"{fid}: no_image ({c['qid']})")
    added = 0
    for width in THUMB_WIDTHS:
        if not pending:
            break
        try:
            infos = image_infos([chosen[fid]["image"] for fid in pending], width)
        except net_errors as e:
            print(f"Commons lookup failed ({e})")
            break
        retry = []
        for fid in pending:
            c = chosen[fid]
            try:
                status, portrait, credit = portrait_from(infos.get(c["image"]))
            except net_errors as e:
                print(f"{fid}: error ({e})")
                continue
            if status == "too_large" and width != THUMB_WIDTHS[-1]:
                retry.append(fid)
                continue
            print(f"{fid}: {status} ({c['qid']}{', ' + credit['license'] if credit else ''})")
            if portrait:
                by_id[fid]["portrait"], by_id[fid]["portrait_credit"] = portrait, credit
                added += 1
        pending = retry

    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)
    print(f"{added} portrait(s) added; {len(data.get('figures', [])) - sum(1 for f in data.get('figures', []) if f.get('portrait'))} figure(s) without one")
    for f, cands in ambiguous:
        print(f"AMBIGUOUS {f['id']} ({f['name']}, {f.get('summary_role', '')}):")
        for c in cands:
            print(f"  {c['qid']}  {c['label']} ({c['birth']}–{c['death'] or ''})  {c['description']}{'' if c['image'] else '  [no image]'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
