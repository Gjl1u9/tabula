#!/usr/bin/env python3
"""
Zero-dependency local server for the Tabula v1.0 reference viewer.
Serves app/ static files and exposes the configured Spec-v1 atlas.json at /api/atlas.
"""
import argparse
import os
import urllib.parse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
APP_DIR = ROOT / "app"
DEFAULT_ATLAS = ROOT / "examples" / "what-is-real" / "atlas.json"
DEFAULT_PORT = int(os.environ.get("TABULA_PORT", "8768"))


def make_handler(atlas_path: Path):
    atlas_dir = atlas_path.parent
    portraits_dir = atlas_dir / "portraits"

    class TabulaHandler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(APP_DIR), **kwargs)

        def _send_file(self, path: Path, content_type: str):
            if not path.exists() or not path.is_file():
                self.send_error(404)
                return
            data = path.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/api/atlas":
                return self._send_file(atlas_path, "application/json; charset=utf-8")
            if parsed.path.startswith("/portraits/"):
                rel = Path(urllib.parse.unquote(parsed.path[len("/portraits/"):])).name
                target = portraits_dir / rel
                ext = target.suffix.lower()
                mime = {
                    ".jpg": "image/jpeg",
                    ".jpeg": "image/jpeg",
                    ".png": "image/png",
                    ".webp": "image/webp",
                    ".svg": "image/svg+xml",
                }.get(ext, "application/octet-stream")
                return self._send_file(target, mime)
            return super().do_GET()

        def log_message(self, fmt, *args):
            pass

    return TabulaHandler


def main():
    parser = argparse.ArgumentParser(description="Tabula v1.0 local reference viewer server")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="Port to bind (default: 8768)")
    parser.add_argument("--atlas", type=Path, default=DEFAULT_ATLAS, help="Path to Spec-v1 atlas.json")
    args = parser.parse_args()

    atlas_path = args.atlas.resolve()
    if not atlas_path.exists():
        raise SystemExit(f"Atlas file not found: {atlas_path}")

    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(atlas_path))
    print(f"Tabula v1.0 viewer running at http://localhost:{args.port} (atlas: {atlas_path})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
