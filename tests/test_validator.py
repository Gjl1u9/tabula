from __future__ import annotations

import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import validate_atlas  # noqa: E402

EXAMPLE_ATLAS = ROOT / "examples" / "what-is-real" / "atlas.json"
ECONOMICS_ATLAS = ROOT / "examples" / "economics" / "atlas.json"


class TestValidateAtlas(unittest.TestCase):
    def setUp(self):
        self.base = json.loads(EXAMPLE_ATLAS.read_text(encoding="utf-8"))

    def _run(self, data: dict, source_dir: Path | None = None) -> list[str]:
        with tempfile.TemporaryDirectory() as td:
            p = Path(td) / "atlas.json"
            p.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            return validate_atlas.validate_atlas(p, source_dir)

    def test_example_atlas_is_valid(self):
        errs = validate_atlas.validate_atlas(EXAMPLE_ATLAS)
        self.assertEqual(errs, [])

    def test_economics_domain_atlas_is_valid(self):
        errs = validate_atlas.validate_atlas(ECONOMICS_ATLAS)
        self.assertEqual(errs, [])

    def test_domain_timeline_requires_eras_and_node_years(self):
        d = json.loads(ECONOMICS_ATLAS.read_text(encoding="utf-8"))
        d["timeline"]["eras"] = d["timeline"]["eras"][:1]
        d["nodes"][0].pop("year", None)
        errs = self._run(d)
        self.assertTrue(any("timeline.eras" in e for e in errs))
        self.assertTrue(any("missing integer year" in e for e in errs))

    def test_domain_concepts_map_needs_no_timeline_or_years(self):
        d = json.loads(ECONOMICS_ATLAS.read_text(encoding="utf-8"))
        d.pop("timeline")
        for n in d["nodes"]:
            n.pop("year", None)
            n.pop("year_end", None)
        self.assertEqual(self._run(d), [])

    def test_rejects_invalid_reading_kind_and_url(self):
        d = json.loads(ECONOMICS_ATLAS.read_text(encoding="utf-8"))
        d["readings"][0]["kind"] = "tweet"
        d["readings"][0]["url"] = "ftp://invalid.example.com"
        errs = self._run(d)
        self.assertTrue(any("invalid kind=" in e for e in errs))
        self.assertTrue(any("invalid url=" in e for e in errs))

    def test_rejects_wrong_schema_version(self):
        d = copy.deepcopy(self.base)
        d["schema_version"] = "2.0"
        errs = self._run(d)
        self.assertTrue(any("schema_version" in e for e in errs))

    def test_rejects_region_count_outside_2_to_6(self):
        d1 = copy.deepcopy(self.base)
        d1["regions"] = d1["regions"][:1]
        errs1 = self._run(d1)
        self.assertTrue(any("regions count must be 2..6" in e for e in errs1))

        d7 = copy.deepcopy(self.base)
        for i in range(5, 8):
            d7["regions"].append({"id": f"extra-{i}", "title": f"Extra {i}", "order": i})
        errs7 = self._run(d7)
        self.assertTrue(any("regions count must be 2..6" in e for e in errs7))

    def test_rejects_invalid_edge_strength_and_dangling_nodes(self):
        d = copy.deepcopy(self.base)
        d["edges"].append({"from": "missing-node", "to": "bells-theorem", "strength": "medium", "relation": "bad"})
        errs = self._run(d)
        self.assertTrue(any("unknown from=" in e for e in errs))
        self.assertTrue(any("invalid strength=" in e for e in errs))

    def test_rejects_primary_referenced_overlap(self):
        d = copy.deepcopy(self.base)
        ch = d["chapters"][0]
        nid = ch["primary_node_ids"][0]
        ch["referenced_node_ids"].append(nid)
        errs = self._run(d)
        self.assertTrue(any("both primary and referenced" in e for e in errs))

    def test_excerpt_verbatim_verification_passes_and_catches_fabrication(self):
        with tempfile.TemporaryDirectory() as td:
            src_dir = Path(td) / "src"
            src_dir.mkdir()
            (src_dir / "ch1.txt").write_text(
                "Einstein proved that quantum physics must choose between locality and completeness.",
                encoding="utf-8",
            )
            d = copy.deepcopy(self.base)
            for n in d["nodes"]:
                n.pop("excerpt", None)
            d["nodes"][0]["excerpt"] = {
                "text": "Einstein proved that quantum physics must choose between locality and completeness.",
                "location": "Ch. 1",
                "verified": True,
            }
            self.assertEqual(self._run(d, src_dir), [])

            d["nodes"][0]["excerpt"]["text"] = "This quote was completely fabricated and does not exist in source."
            errs = self._run(d, src_dir)
            self.assertTrue(any("failed verbatim verification" in e for e in errs))

    def test_embedded_portrait_rules(self):
        d = copy.deepcopy(self.base)
        fig = d["figures"][0]
        fig["portrait"] = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=="
        fig["portrait_credit"] = {"license": "Public domain", "source_url": "https://commons.wikimedia.org/wiki/File:X.jpg"}
        self.assertEqual(self._run(d), [])

        del fig["portrait_credit"]
        self.assertTrue(any("needs portrait_credit" in e for e in self._run(d)))

        fig["portrait_credit"] = {"license": "CC0"}
        self.assertTrue(any("missing required key 'source_url'" in e for e in self._run(d)))

        fig["portrait_credit"] = {"license": "CC0", "source_url": "https://x"}
        fig["portrait"] = "data:image/gif;base64,R0lGOD=="
        self.assertTrue(any("base64 JPEG, PNG or WebP" in e for e in self._run(d)))

        fig["portrait"] = "data:image/png;base64," + "A" * (100 * 1024)
        self.assertTrue(any("limit 96 KB" in e for e in self._run(d)))

        fig.pop("portrait")
        self.assertTrue(any("portrait_credit without a portrait" in e for e in self._run(d)))


if __name__ == "__main__":
    unittest.main()
