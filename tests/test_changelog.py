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
        res = subprocess.run([sys.executable, str(SCRIPT), "Unreleased"], capture_output=True, text=True, check=True)
        self.assertIn("Electron desktop shell", res.stdout)

    def test_missing_version_returns_nonzero(self):
        res = subprocess.run([sys.executable, str(SCRIPT), "99.99.99"], capture_output=True, text=True)
        self.assertNotEqual(res.returncode, 0)


if __name__ == "__main__":
    unittest.main()
