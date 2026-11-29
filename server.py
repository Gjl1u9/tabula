#!/usr/bin/env python3
"""
Zero-dependency local server for the Tabula reference viewer.
Serves app/ static files and exposes Spec-v1 atlas JSON files at /api/atlas[?id=<example>].
"""
from __future__ import annotations

import argparse
import json
import os
import urllib.parse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
APP_DIR = ROOT / "app"
EXAMPLES_DIR = ROOT / "examples"
DEFAULT_ATLAS = EXAMPLES_DIR / "what-is-real" / "atlas.json"
DEFAULT_PORT = int(os.environ.get("TABULA_PORT", "8768"))


def list_example_atlases() -> list[dict]:
    items = []
    if not EXAMPLES_DIR.exists():
        return items
    for atlas_file in sorted(EXAMPLES_DIR.glob("*/atlas.json")):
        try:
            data = json.loads(atlas_file.read_text(encoding="utf-8"))
            meta = data.get("meta", {})
            items.append({
                "id": atlas_file.parent.name,
                "title": meta.get("title", atlas_file.parent.name),
                "mode": meta.get("mode", "source"),
            })
        except Exception:
            continue
    return items


def make_handler(default_atlas_path: Path):
    default_atlas_dir = default_atlas_path.parent

    class TabulaHandler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(APP_DIR), **kwargs)

        def end_headers(self):
            # Local preview server: never let the browser reuse a stale app.js / styles.css.
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def _send_bytes(self, data: bytes, content_type: str, status: int = 200):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _send_file(self, path: Path, content_type: str):
            if not path.exists() or not path.is_file():
                self.send_error(404)
                return
            self._send_bytes(path.read_bytes(), content_type)

        def _resolve_atlas(self, atlas_id: str | None) -> Path | None:
            if not atlas_id:
                return default_atlas_path
            safe_id = Path(atlas_id).name
            candidate = EXAMPLES_DIR / safe_id / "atlas.json"
            return candidate if candidate.exists() else None

        def do_GET(self):
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/api/atlases":
                payload = json.dumps({"atlases": list_example_atlases()}, ensure_ascii=False).encode("utf-8")
                return self._send_bytes(payload, "application/json; charset=utf-8")
            if parsed.path == "/api/atlas":
                qs = urllib.parse.parse_qs(parsed.query)
                atlas_id = qs.get("id", [None])[0]
                target = self._resolve_atlas(atlas_id)
                if not target:
                    self.send_error(404)
                    return
                return self._send_file(target, "application/json; charset=utf-8")
            if parsed.path.startswith("/portraits/"):
                rel_parts = [p for p in urllib.parse.unquote(parsed.path[len("/portraits/"):]).split("/") if p]
                if len(rel_parts) == 2:
                    atlas_id, fname = Path(rel_parts[0]).name, Path(rel_parts[1]).name
                    target = EXAMPLES_DIR / atlas_id / "portraits" / fname
                elif len(rel_parts) == 1:
                    target = default_atlas_dir / "portraits" / Path(rel_parts[0]).name
                else:
                    self.send_error(404)
                    return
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
    parser = argparse.ArgumentParser(description="Tabula local reference viewer server")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="Port to bind (default: 8768)")
    parser.add_argument("--atlas", type=Path, default=DEFAULT_ATLAS, help="Path to default Spec-v1 atlas.json")
    args = parser.parse_args()

    atlas_path = args.atlas.resolve()
    if not atlas_path.exists():
        raise SystemExit(f"Atlas file not found: {atlas_path}")

    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(atlas_path))
    print(f"Tabula viewer running at http://localhost:{args.port} (default atlas: {atlas_path})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
