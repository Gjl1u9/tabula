from __future__ import annotations

import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "extract_changelog.py"


class TestChangelogExtractor(unittest.TestCase):
    def test_extracts_released_version_with_and_without_v_prefix(self):
        r1 = subprocess.run([sys.executable, str(SCRIPT), "0.1.0"], capture_output=True, text=True, check=True)
        r2 = subprocess.run([sys.executable, str(SCRIPT), "v0.1.0"], capture_output=True, text=True, check=True)
        self.assertEqual(r1.stdout, r2.stdout)
        self.assertIn("Five Curated Print Editions", r1.stdout)
        self.assertIn("Six Math Essentials", r1.stdout)

    def test_extracts_unreleased_section(self):
        # A fixture, not the live CHANGELOG: right after a release its Unreleased section is empty.
        sys.path.insert(0, str(SCRIPT.parent))
        from extract_changelog import extract_version
        text = "# Changelog\n\n## [Unreleased]\n\n### Added\n- Next thing\n\n## [0.2.0] - 2026-11-29\n\n### Added\n- Shipped thing\n"
        self.assertEqual(extract_version("Unreleased", text), "### Added\n- Next thing")
        self.assertEqual(extract_version("v0.2.0", text), "### Added\n- Shipped thing")
        # An empty section yields nothing, so the release job stops instead of publishing blank notes.
        self.assertFalse(extract_version("Unreleased", "## [Unreleased]\n\n## [0.2.0] - 2026-11-29\n- x\n"))

    def test_missing_version_returns_nonzero(self):
        res = subprocess.run([sys.executable, str(SCRIPT), "99.99.99"], capture_output=True, text=True)
        self.assertNotEqual(res.returncode, 0)


if __name__ == "__main__":
    unittest.main()
