from __future__ import annotations

import json
import sys
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import server as tabula_server  # noqa: E402


class TestTabulaServer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        handler = tabula_server.make_handler(tabula_server.DEFAULT_ATLAS)
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def _get(self, path: str):
        url = f"http://127.0.0.1:{self.port}{path}"
        with urllib.request.urlopen(url, timeout=5) as resp:
            return resp.status, resp.headers.get("Content-Type", ""), resp.read()

    def test_serves_static_assets(self):
        for route, expected_mime in [
            ("/", "text/html"),
            ("/library.html", "text/html"),
            ("/library.css", "text/css"),
            ("/library.js", "javascript"),
            ("/storage.js", "javascript"),
            ("/graph.js", "javascript"),
            ("/app.js", "javascript"),
            ("/styles.css", "text/css"),
        ]:
            status, ctype, body = self._get(route)
            self.assertEqual(status, 200)
            self.assertIn(expected_mime, ctype)
            self.assertGreater(len(body), 100)

    def test_serves_canonical_atlas_json(self):
        status, ctype, body = self._get("/api/atlas")
        self.assertEqual(status, 200)
        self.assertIn("application/json", ctype)
        data = json.loads(body.decode("utf-8"))
        self.assertEqual(data["schema_version"], "1.0")
        self.assertEqual(len(data["nodes"]), 30)

    def test_serves_domain_economics_atlas_and_index(self):
        status, _, list_body = self._get("/api/atlases")
        self.assertEqual(status, 200)
        ids = {a["id"] for a in json.loads(list_body.decode("utf-8"))["atlases"]}
        self.assertIn("what-is-real", ids)
        self.assertIn("economics", ids)

        status, _, eco_body = self._get("/api/atlas?id=economics")
        self.assertEqual(status, 200)
        eco = json.loads(eco_body.decode("utf-8"))
        self.assertEqual(eco["meta"]["mode"], "domain")
        self.assertEqual(len(eco["nodes"]), 25)
        self.assertEqual(len(eco["readings"]), 14)

    def test_serves_portraits_and_returns_404_for_missing(self):
        status, ctype, body = self._get("/portraits/john-bell.jpg")
        self.assertEqual(status, 200)
        self.assertEqual(ctype, "image/jpeg")
        self.assertGreater(len(body), 1000)

        with self.assertRaises(urllib.error.HTTPError) as ctx:
            self._get("/portraits/does-not-exist.jpg")
        self.assertEqual(ctx.exception.code, 404)


if __name__ == "__main__":
    unittest.main()
