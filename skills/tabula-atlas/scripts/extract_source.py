#!/usr/bin/env python3
"""
Extract a book or paper into numbered plain-text section files for Tabula atlas authoring.

    python3 extract_source.py <book.epub | paper.pdf> <out_dir>

Writes <out_dir>/NNN-<slug>.txt (one file per EPUB spine document, or per top-level
PDF outline entry) plus <out_dir>/index.json describing every file. The .txt files are
the corpus that validate_atlas.py checks verified excerpts against.

EPUB images become an in-place `[Image: <alt text>]` marker, counted per section in
index.json; their content (diagrams, typeset formulas) is not in the text.

EPUB needs only the standard library. PDF uses pypdf when installed, else the
`pdftotext` binary (poppler); a PDF without a text layer is rejected.
"""
from __future__ import annotations

import json
import posixpath
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote
from xml.etree import ElementTree as ET

BLOCK_TAGS = {
    "address", "article", "aside", "blockquote", "br", "dd", "div", "dl", "dt",
    "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header",
    "hr", "li", "nav", "ol", "p", "pre", "section", "table", "td", "th", "tr", "ul",
}
SKIP_TAGS = {"script", "style", "head", "title"}
HEADING_TAGS = {"h1", "h2", "h3"}
INVISIBLE = dict.fromkeys(map(ord, "­​‌‍⁠﻿"), None)
NOTE_MARK = re.compile(r"^[\s\d*†‡§¶,\-–]{1,6}$")


def clean_text(text: str) -> str:
    text = unicodedata.normalize("NFC", text).translate(INVISIBLE)
    text = text.replace(" ", " ").replace("\r\n", "\n").replace("\r", "\n")
    lines = [re.sub(r"[ \t\f\v]+", " ", ln).strip() for ln in text.split("\n")]
    text = "\n".join(lines)
    return re.sub(r"\n{3,}", "\n\n", text).strip() + "\n"


def slugify(value: str, fallback: str) -> str:
    value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    value = re.sub(r"[^a-zA-Z0-9]+", "-", value).strip("-").lower()[:48].strip("-")
    return value or fallback


# ---------------------------------------------------------------- EPUB

class XhtmlText(HTMLParser):
    """Collect readable text; drop footnote-reference superscripts and script/style."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skip_depth = 0
        self.sup_stack: list[list[str]] = []
        self.heading: str | None = None
        self.doc_title: str | None = None
        self.images = 0
        self._heading_buf: list[str] | None = None
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        if tag == "title":
            self._in_title = True
        if tag in ("img", "image") and not self.skip_depth:
            self._image(attrs)
        if tag in SKIP_TAGS:
            self.skip_depth += 1
        elif tag == "sup":
            self.sup_stack.append([])
        elif tag in BLOCK_TAGS:
            self.parts.append("\n")
        if tag in HEADING_TAGS and self.heading is None and self._heading_buf is None:
            self._heading_buf = []

    def handle_startendtag(self, tag, attrs):
        if tag in ("br", "hr"):
            self.parts.append("\n")
        elif tag in ("img", "image") and not self.skip_depth:
            self._image(attrs)

    def _image(self, attrs):
        self.images += 1
        alt = re.sub(r"\s+", " ", dict(attrs).get("alt") or "").strip().replace("]", ")")
        self.parts.append(f"\n[Image: {alt}]\n" if alt else "\n[Image]\n")

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        if tag in SKIP_TAGS:
            self.skip_depth = max(0, self.skip_depth - 1)
        elif tag == "sup" and self.sup_stack:
            content = "".join(self.sup_stack.pop())
            if not NOTE_MARK.match(content):
                self._emit(content)
        elif tag in BLOCK_TAGS:
            self.parts.append("\n")
        if tag in HEADING_TAGS and self._heading_buf is not None:
            heading = re.sub(r"\s+", " ", "".join(self._heading_buf)).strip()
            self.heading = heading or None
            self._heading_buf = None

    def handle_data(self, data):
        if self._in_title and data.strip() and not self.doc_title:
            self.doc_title = re.sub(r"\s+", " ", data).strip()
        if self.skip_depth:
            return
        if self.sup_stack:
            self.sup_stack[-1].append(data)
            return
        self._emit(data)

    def _emit(self, data):
        self.parts.append(data)
        if self._heading_buf is not None:
            self._heading_buf.append(data)

    def text(self) -> str:
        return clean_text("".join(self.parts))


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _zip_read(zf: zipfile.ZipFile, name: str) -> bytes:
    try:
        return zf.read(name)
    except KeyError:
        return zf.read(unquote(name))


def _epub_toc(zf: zipfile.ZipFile, opf_dir: str, manifest: dict, nav_href: str | None, ncx_href: str | None) -> dict:
    """Map document path -> first TOC label pointing at it."""
    labels: dict[str, str] = {}

    def add(base_dir: str, href: str, label: str):
        path = posixpath.normpath(posixpath.join(base_dir, unquote(href.split("#", 1)[0])))
        label = re.sub(r"\s+", " ", label).strip()
        if label and path not in labels:
            labels[path] = label

    if nav_href:
        nav_path = posixpath.normpath(posixpath.join(opf_dir, nav_href))
        try:
            root = ET.fromstring(_zip_read(zf, nav_path))
            navs = [el for el in root.iter() if _local(el.tag) == "nav"]
            toc_navs = [el for el in navs if "toc" in (el.get("{http://www.idpf.org/2007/ops}type") or "").split()]
            for el in (el for nav in (toc_navs or [root]) for el in nav.iter()):
                if _local(el.tag) == "a" and el.get("href"):
                    add(posixpath.dirname(nav_path), el.get("href"), "".join(el.itertext()))
        except (KeyError, ET.ParseError):
            pass
    if not labels and ncx_href:
        ncx_path = posixpath.normpath(posixpath.join(opf_dir, ncx_href))
        try:
            root = ET.fromstring(_zip_read(zf, ncx_path))
            for point in root.iter():
                if _local(point.tag) != "navPoint":
                    continue
                text = content = None
                for child in point:
                    if _local(child.tag) == "navLabel":
                        text = "".join(child.itertext())
                    elif _local(child.tag) == "content":
                        content = child.get("src")
                if text and content:
                    add(posixpath.dirname(ncx_path), content, text)
        except (KeyError, ET.ParseError):
            pass
    return labels


def extract_epub(src: Path) -> tuple[dict, list[dict]]:
    with zipfile.ZipFile(src) as zf:
        container = ET.fromstring(zf.read("META-INF/container.xml"))
        opf_path = next(el.get("full-path") for el in container.iter() if _local(el.tag) == "rootfile")
        opf_dir = posixpath.dirname(opf_path)
        opf = ET.fromstring(zf.read(opf_path))

        meta = {}
        manifest: dict[str, dict] = {}
        spine: list[str] = []
        ncx_id = None
        for el in opf.iter():
            name = _local(el.tag)
            if name in ("title", "creator", "language") and el.text and name not in meta:
                meta[name] = el.text.strip()
            elif name == "item":
                manifest[el.get("id")] = {"href": el.get("href"), "type": el.get("media-type", ""), "props": el.get("properties", "")}
            elif name == "spine":
                ncx_id = el.get("toc")
            elif name == "itemref" and el.get("linear", "yes") != "no":
                spine.append(el.get("idref"))

        nav_href = next((m["href"] for m in manifest.values() if "nav" in m["props"].split()), None)
        ncx_href = manifest.get(ncx_id, {}).get("href") if ncx_id else None
        toc = _epub_toc(zf, opf_dir, manifest, nav_href, ncx_href)

        sections = []
        carried_label = None  # TOC label of a dropped part-title page, inherited by the next document
        for idref in spine:
            item = manifest.get(idref)
            if not item or "html" not in item["type"]:
                continue
            path = posixpath.normpath(posixpath.join(opf_dir, unquote(item["href"])))
            parser = XhtmlText()
            parser.feed(_zip_read(zf, path).decode("utf-8", errors="replace"))
            parser.close()
            text = parser.text()
            if len(text.strip()) < 40:
                carried_label = toc.get(path) or carried_label
                continue
            title = toc.get(path) or carried_label or parser.heading or parser.doc_title or Path(path).stem
            carried_label = None
            sections.append({"title": title, "source_ref": path, "text": text, "images": parser.images})
    return {"title": meta.get("title"), "author": meta.get("creator"), "language": meta.get("language")}, sections


# ---------------------------------------------------------------- PDF

DEHYPHEN = re.compile(r"(\w)-\n(\w)")


def _pdf_pages_pypdf(src: Path):
    import pypdf  # noqa: WPS433 (optional dependency)

    reader = pypdf.PdfReader(str(src))
    pages = [page.extract_text() or "" for page in reader.pages]
    outline = []
    try:
        for entry in reader.outline:
            if isinstance(entry, list):
                continue
            outline.append((reader.get_destination_page_number(entry), str(entry.title)))
    except Exception:  # malformed outlines are common; fall back to page chunks
        outline = []
    info = reader.metadata or {}
    meta = {"title": info.get("/Title"), "author": info.get("/Author"), "language": None}
    return meta, pages, outline


def _pdf_pages_pdftotext(src: Path):
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "out.txt"
        subprocess.run(["pdftotext", "-enc", "UTF-8", str(src), str(out)], check=True)
        pages = out.read_text(encoding="utf-8", errors="replace").split("\f")
    if pages and not pages[-1].strip():
        pages.pop()
    return {"title": None, "author": None, "language": None}, pages, []


def extract_pdf(src: Path) -> tuple[dict, list[dict]]:
    try:
        meta, pages, outline = _pdf_pages_pypdf(src)
    except ImportError:
        if not shutil.which("pdftotext"):
            sys.exit(
                "PDF extraction needs pypdf or pdftotext. Install one of:\n"
                "  python3 -m pip install --user pypdf\n"
                "  brew install poppler   (macOS)  /  apt install poppler-utils   (Linux)"
            )
        meta, pages, outline = _pdf_pages_pdftotext(src)

    pages = [DEHYPHEN.sub(r"\1\2", p) for p in pages]
    if sum(len(p.strip()) for p in pages) < 200 * max(1, len(pages)) * 0.1:
        sys.exit("This PDF has no usable text layer (scanned images). Run OCR first, then extract again.")

    starts = sorted({(p, t) for p, t in outline if 0 <= p < len(pages)})
    if len(starts) < 2:
        starts = [(i, f"Pages {i + 1}-{min(i + 20, len(pages))}") for i in range(0, len(pages), 20)]
    elif starts[0][0] > 0:
        starts.insert(0, (0, "Front matter"))

    sections = []
    for idx, (first, title) in enumerate(starts):
        last = starts[idx + 1][0] if idx + 1 < len(starts) else len(pages)
        if last <= first:
            continue
        text = clean_text("\n".join(pages[first:last]))
        if len(text.strip()) < 40:
            continue
        sections.append({"title": title, "source_ref": f"pages {first + 1}-{last}", "text": text})
    return meta, sections


# ---------------------------------------------------------------- main

def write_corpus(meta: dict, sections: list[dict], src: Path, out_dir: Path) -> list[dict]:
    out_dir.mkdir(parents=True, exist_ok=True)
    for stale in out_dir.glob("*.txt"):
        stale.unlink()
    entries = []
    for i, sec in enumerate(sections, start=1):
        name = f"{i:03d}-{slugify(sec['title'], 'section')}.txt"
        (out_dir / name).write_text(sec["text"], encoding="utf-8")
        words = len(sec["text"].split())
        entries.append({"file": name, "title": sec["title"], "source_ref": sec["source_ref"], "chars": len(sec["text"]), "words": words, "images": sec.get("images", 0)})
    index = {"source_file": src.name, **meta, "sections": entries}
    (out_dir / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return entries


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print(__doc__.strip())
        return 2
    src, out_dir = Path(argv[1]).expanduser(), Path(argv[2]).expanduser()
    if not src.is_file():
        sys.exit(f"Source not found: {src}")
    suffix = src.suffix.lower()
    if suffix == ".epub":
        meta, sections = extract_epub(src)
    elif suffix == ".pdf":
        meta, sections = extract_pdf(src)
    else:
        sys.exit(f"Unsupported source type {suffix!r}; expected .epub or .pdf")
    if not sections:
        sys.exit("No readable text sections found.")

    entries = write_corpus(meta, sections, src, out_dir)
    print(f"Extracted {len(entries)} sections from {src.name} -> {out_dir}")
    print(f"  title={meta.get('title')!r} author={meta.get('author')!r} language={meta.get('language')!r}")
    for e in entries:
        pics = f"  ({e['images']} image{'s' if e['images'] > 1 else ''})" if e["images"] else ""
        print(f"  {e['file']:<52} {e['words']:>7} words  {e['title']}{pics}")
    images = sum(e["images"] for e in entries)
    if images:
        print(f"Note: {images} images were replaced by [Image: …] markers; their content is not in the text.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
