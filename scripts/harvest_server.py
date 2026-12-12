"""Local helper used while harvesting catalog pages through a real browser session.

GET  /ids?file=X    -> JSON list of record IDs from data/raw/X.json (default ids)
POST /save?name=X  -> stores the JSON body in data/raw/X.json
"""
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
import re

RAW = Path(__file__).resolve().parent.parent / "data" / "raw"


class Handler(BaseHTTPRequestHandler):
    def _headers(self, status=200):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()

    def do_OPTIONS(self):
        self._headers(204)

    def do_GET(self):
        url = urlparse(self.path)
        name = parse_qs(url.query).get("file", ["ids"])[0]
        if url.path != "/ids" or not re.fullmatch(r"[a-z0-9_-]+", name):
            self._headers(404)
            return
        self._headers()
        self.wfile.write((RAW / f"{name}.json").read_bytes())

    def do_POST(self):
        url = urlparse(self.path)
        name = parse_qs(url.query).get("name", [""])[0]
        if url.path != "/save" or not re.fullmatch(r"[a-z0-9_-]+", name):
            self._headers(400)
            return
        body = self.rfile.read(int(self.headers["Content-Length"]))
        json.loads(body)
        (RAW / f"{name}.json").write_bytes(body)
        self._headers()
        self.wfile.write(b'{"ok":true}')

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8765), Handler).serve_forever()
