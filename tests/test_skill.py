from __future__ import annotations

import copy
import json
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKILL = ROOT / "plugins" / "tabula" / "skills" / "tabula-atlas"
SKILL_SCRIPTS = SKILL / "scripts"
EXAMPLES = ["what-is-real", "economics", "six-math-essentials"]

sys.path.insert(0, str(SKILL_SCRIPTS))
import validate_atlas as skill_validator  # noqa: E402


def run(script: str, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, str(SKILL_SCRIPTS / script), *args], capture_output=True, text=True)


def build_epub(path: Path) -> None:
    opf = """<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Test Book</dc:title><dc:creator>A. Author</dc:creator><dc:language>en</dc:language>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="part1" href="text/part1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine><itemref idref="part1"/><itemref idref="ch1"/><itemref idref="ch2"/></spine>
</package>"""
    nav = """<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>
<nav epub:type="toc"><ol><li><a href="text/part1.xhtml">1. Origins</a></li><li><a href="text/ch2.xhtml">2. Consequences</a></li></ol></nav>
<nav epub:type="page-list"><ol><li><a href="text/ch1.xhtml#p9">9</a></li></ol></nav></body></html>"""
    ch1 = """<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter. 1</title></head><body>
<p>The axioms carry the whole weight of the system.<sup><a href="#n1">1</a></sup> Every theorem follows&#160;from them.</p>
<p>A second paragraph with a soft­hyphen inside a word.</p></body></html>"""
    ch2 = """<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Consequences</h1>
<p>No fixed set of axioms captures every arithmetical truth about the natural numbers.</p>
<p><img src="fig.png" alt="Figure 2.1: the formula"/></p></body></html>"""
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("mimetype", "application/epub+zip")
        zf.writestr("META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        zf.writestr("OEBPS/content.opf", opf)
        zf.writestr("OEBPS/nav.xhtml", nav)
        zf.writestr("OEBPS/text/part1.xhtml", "<html><body><h1>Part One</h1></body></html>")
        zf.writestr("OEBPS/text/ch1.xhtml", ch1)
        zf.writestr("OEBPS/text/ch2.xhtml", ch2)


class TestSkillPackaging(unittest.TestCase):
    def test_bundled_validator_and_schema_match_repo_copies(self):
        self.assertEqual((SKILL_SCRIPTS / "validate_atlas.py").read_bytes(), (ROOT / "scripts" / "validate_atlas.py").read_bytes())
        self.assertEqual((SKILL / "schema" / "atlas.schema.json").read_bytes(), (ROOT / "schema" / "atlas.schema.json").read_bytes())

    def test_skill_references_exist(self):
        text = (SKILL / "SKILL.md").read_text(encoding="utf-8")
        self.assertTrue(text.startswith("---\nname: tabula-atlas\n"))
        for ref in ("references/source-mode.md", "references/domain-mode.md", "references/atlas-format.md"):
            self.assertIn(ref, text)
            self.assertTrue((SKILL / ref).exists(), ref)

    def test_plugin_manifests_agree(self):
        """The Claude Code and Codex manifests name the same plugin at the app's version."""
        plugin = ROOT / "plugins" / "tabula"
        version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
        for manifest in (plugin / "plugin.json", plugin / ".claude-plugin" / "plugin.json"):
            data = json.loads(manifest.read_text(encoding="utf-8"))
            self.assertEqual((data["name"], data["version"]), ("tabula", version), manifest)
        claude = json.loads((ROOT / ".claude-plugin" / "marketplace.json").read_text(encoding="utf-8"))
        codex = json.loads((ROOT / ".agents" / "plugins" / "marketplace.json").read_text(encoding="utf-8"))
        self.assertEqual(claude["plugins"][0]["source"], "./plugins/tabula")
        self.assertEqual(codex["plugins"][0]["source"]["path"], "./plugins/tabula")


class TestExtractSource(unittest.TestCase):
    def test_epub_sections_titles_and_cleanup(self):
        with tempfile.TemporaryDirectory() as td:
            epub, out = Path(td) / "book.epub", Path(td) / "source"
            build_epub(epub)
            res = run("extract_source.py", str(epub), str(out))
            self.assertEqual(res.returncode, 0, res.stderr)
            index = json.loads((out / "index.json").read_text(encoding="utf-8"))
            self.assertEqual((index["title"], index["author"], index["language"]), ("Test Book", "A. Author", "en"))
            titles = [s["title"] for s in index["sections"]]
            # The short part page is dropped and its TOC label carries to the next document.
            self.assertEqual(titles, ["1. Origins", "2. Consequences"])
            ch1 = (out / index["sections"][0]["file"]).read_text(encoding="utf-8")
            self.assertIn("whole weight of the system. Every theorem follows from them.", ch1)
            self.assertIn("softhyphen", ch1)
            ch2 = (out / index["sections"][1]["file"]).read_text(encoding="utf-8")
            self.assertIn("[Image: Figure 2.1: the formula]", ch2)
            self.assertEqual([s["images"] for s in index["sections"]], [0, 1])

    def test_rejects_unsupported_source(self):
        with tempfile.TemporaryDirectory() as td:
            bad = Path(td) / "notes.txt"
            bad.write_text("x", encoding="utf-8")
            res = run("extract_source.py", str(bad), str(Path(td) / "out"))
            self.assertNotEqual(res.returncode, 0)


class TestValidatorChecks(unittest.TestCase):
    def setUp(self):
        self.base = json.loads((ROOT / "examples" / "six-math-essentials" / "atlas.json").read_text(encoding="utf-8"))

    def _errors(self, data: dict, source_dir: Path | None = None) -> list[str]:
        with tempfile.TemporaryDirectory() as td:
            p = Path(td) / "atlas.json"
            p.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            return skill_validator.validate_atlas(p, source_dir)

    def test_missing_or_empty_source_dir_is_an_error(self):
        with tempfile.TemporaryDirectory() as td:
            for d in (Path(td) / "missing", Path(td)):
                errs = self._errors(self.base, d)
                self.assertTrue(any("no .txt files" in e for e in errs), errs)

    def test_schema_required_and_unknown_keys(self):
        d = copy.deepcopy(self.base)
        d["nodes"][0].pop("content_md")
        d["nodes"][1]["notes"] = "x"
        errs = self._errors(d)
        self.assertTrue(any("missing required key 'content_md'" in e for e in errs), errs)
        self.assertTrue(any("unknown key 'notes'" in e for e in errs), errs)

    def test_layout_and_graph_rules(self):
        d = copy.deepcopy(self.base)
        d["nodes"][0]["coords"] = [300, 950]
        d["nodes"][1]["coords"] = list(d["nodes"][2]["coords"])
        lonely = d["nodes"][3]["id"]
        d["edges"] = [e for e in d["edges"] if lonely not in (e["from"], e["to"])]
        d["edges"].append(dict(d["edges"][0]))
        errs = self._errors(d)
        self.assertTrue(any("title cartouche" in e for e in errs), errs)
        self.assertTrue(any("closer than" in e for e in errs), errs)
        self.assertTrue(any(f"Node {lonely!r} has no edges" in e for e in errs), errs)
        self.assertTrue(any("Duplicate edge" in e for e in errs), errs)

    def test_every_source_node_needs_a_primary_chapter(self):
        d = copy.deepcopy(self.base)
        orphan = next(ch["primary_node_ids"][0] for ch in d["chapters"] if ch["primary_node_ids"])
        for ch in d["chapters"]:
            ch["primary_node_ids"] = [n for n in ch["primary_node_ids"] if n != orphan]
        errs = self._errors(d)
        self.assertTrue(any(f"Node {orphan!r} is not primary in any chapter" in e for e in errs), errs)


class TestLayoutAtlas(unittest.TestCase):
    def test_relayout_of_every_example_validates(self):
        for name in EXAMPLES:
            with self.subTest(atlas=name), tempfile.TemporaryDirectory() as td:
                p = Path(td) / "atlas.json"
                p.write_bytes((ROOT / "examples" / name / "atlas.json").read_bytes())
                res = run("layout_atlas.py", str(p), "--all")
                self.assertEqual(res.returncode, 0, res.stderr)
                self.assertNotIn("warning:", res.stdout)
                self.assertEqual(skill_validator.validate_atlas(p), [])


class TestFetchPortraitsHelpers(unittest.TestCase):
    """Offline checks of fetch_portraits.py; tests/portraits.test.mjs runs the same cases on the harness port."""

    @classmethod
    def setUpClass(cls):
        import fetch_portraits  # noqa: E402  (SKILL_SCRIPTS is on sys.path)

        cls.fp = fetch_portraits
        cls.cases = json.loads((ROOT / "tests" / "fixtures" / "portrait_cases.json").read_text(encoding="utf-8"))

    def test_search_name(self):
        for name, want in self.cases["search_name"]:
            self.assertEqual(self.fp.search_name(name), want)

    def test_years_of(self):
        for role, want in self.cases["years_of"]:
            self.assertEqual(self.fp.years_of(role), tuple(want) if want else None, role)

    def test_is_free_license(self):
        for code, short, want in self.cases["is_free_license"]:
            self.assertEqual(self.fp.is_free_license(code, short), want, f"{code} / {short}")

    def test_plain_text(self):
        for markup, want in self.cases["plain_text"]:
            self.assertEqual(self.fp.plain_text(markup), want)

    def test_match_by_years(self):
        cands = self.cases["match_by_years"]["candidates"]
        for years, want in self.cases["match_by_years"]["cases"]:
            got = [c["qid"] for c in self.fp.match_by_years(cands, tuple(years) if years else None)]
            self.assertEqual(got, want, years)


if __name__ == "__main__":
    unittest.main()
