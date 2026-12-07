"""Answers each browser request: the game files, the saved runs, and the actions the page can ask for."""
import json
from pathlib import Path
import re
from http.server import SimpleHTTPRequestHandler
from urllib.parse import urlparse
from actions import configure, forget_key, generate, save_feedback
from records import read_json, record_path, replay_rows, run_rows
from rules import VERSION, RULES, RULES_HASH, PRESETS, RISING_DEMO, TRAP_DEMO
from validate import validate_layout

# The repository folder, which holds index.html.
ROOT = Path(__file__).parent.parent
PUBLIC_FILES = ("/", "/index.html", "/css/style.css", "/vendor/phaser.min.js",
                "/assets/player.png", "/assets/brick.png", "/assets/door.png")
# The actions the page can POST.
ACTIONS = {"/api/configure": configure, "/api/forget-key": forget_key,
           "/api/generate": generate, "/api/feedback": save_feedback}


class GameHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, format, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def send_json(self, status, value):
        data = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def host_allowed(self):
        """Only answer requests addressed to this computer, so other web pages cannot use the server."""
        port = self.server.server_port
        return self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}")

    def do_GET(self):
        if not self.host_allowed():
            return self.send_json(403, {"error": "Use the local server address."})
        path = urlparse(self.path).path
        try:
            if path == "/api/status":
                return self.send_json(200, self.status())
            if path == "/api/replays":
                return self.send_json(200, {"replays": replay_rows(self.server.log_directory)})
            if path == "/api/runs":
                return self.send_json(200, {"runs": run_rows(self.server.log_directory)})
            if path.startswith("/api/replay/"):
                return self.replay(path.removeprefix("/api/replay/"))
            if path not in PUBLIC_FILES and not re.fullmatch(r"/js/(core|game|levels|screens)/[a-z-]+\.js", path):
                return self.send_error(404)
            super().do_GET()
        except (OSError, ValueError, TypeError, KeyError):
            self.send_json(500, {"error": "A saved study record could not be read."})

    def status(self):
        """Everything the page needs at start: keys ready, call count, rules, presets and practice levels."""
        with self.server.lock:
            result = self.server.connection()
            result["calls"] = self.server.calls
            result["call_limit"] = self.server.call_limit
        result["version"] = VERSION
        result["rules"] = RULES
        result["rules_hash"] = RULES_HASH
        result["presets"] = PRESETS
        result["baseline"] = RISING_DEMO
        result["trap_practice"] = TRAP_DEMO
        return result

    def replay(self, run_id):
        """One saved level, checked again with today's validator."""
        saved = record_path(self.server.log_directory, run_id)
        if not saved or not saved.exists():
            return self.send_json(404, {"error": "Unknown saved level."})
        run = read_json(saved)
        if run.get("status") != "valid":
            return self.send_json(409, {"error": "This saved reply was not a valid level."})
        return self.send_json(200, {"run": run, "check_errors": validate_layout(run["layout"])})

    def do_POST(self):
        port = self.server.server_port
        allowed_origins = (f"http://127.0.0.1:{port}", f"http://localhost:{port}")
        if not self.host_allowed() or self.headers.get("Origin") not in allowed_origins:
            return self.send_json(403, {"error": "Use this page on the local server."})
        if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
            return self.send_json(415, {"error": "Expected JSON."})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 65536:
                raise ValueError("Request size is invalid.")
            body = json.loads(self.rfile.read(size))
            if not isinstance(body, dict):
                raise ValueError("Expected a JSON object.")
            if self.path not in ACTIONS:
                return self.send_json(404, {"error": "Unknown endpoint."})
            status, result = ACTIONS[self.path](self.server, body)
            self.send_json(status, result)
        except (ValueError, TypeError, KeyError) as error:
            self.send_json(400, {"error": str(error)[:180] or "Invalid request."})
        except OSError:
            self.send_json(500, {"error": "The study record could not be saved."})
