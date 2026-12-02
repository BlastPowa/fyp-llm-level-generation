"""Local server: serves the game, calls the model, checks the reply and keeps a record. Standard library only."""
import argparse
import json
import os
from pathlib import Path
import re
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen
from uuid import uuid4
from providers import PROVIDERS, MODEL_CHOICES, payload_for, request_claude, text_for, explain_http_error
from key_store import KeyStore
from level_testing import (
    VERSION, RULES, RULES_HASH, PRESETS, RISING_DEMO, validate_layout, feature_checks
)

ROOT = Path(__file__).parent
RUNS = ROOT.parent / "level-generation-runs"
ID_PATTERN = re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")
REVIEW_REASONS = ("door_unreachable", "too_easy", "too_hard", "missing_requested", "other")


def clean_choices(choices):
    """The options the user picked in the request form, kept with the record. None when the form was not used."""
    if choices is None:
        return None
    if not isinstance(choices, dict) or set(choices) != {"platforms", "lava", "rising_lava", "trick_platforms", "door", "notes"}:
        raise ValueError("Request choices are incomplete.")
    platforms, lava = choices["platforms"], choices["lava"]
    if platforms is not None and (type(platforms) is not int or not 1 <= platforms <= 8):
        raise ValueError("Choose 1–8 platforms, or let the model choose.")
    if lava is not None and (type(lava) is not int or not 0 <= lava <= 4):
        raise ValueError("Choose 0–4 lava pits, or let the model choose.")
    if type(choices["rising_lava"]) is not bool or type(choices["trick_platforms"]) is not bool:
        raise ValueError("Rising lava and trick platforms must be on or off.")
    if choices["door"] not in ("normal", "high") or not isinstance(choices["notes"], str) or len(choices["notes"]) > 600:
        raise ValueError("Check the door height and notes.")
    return dict(choices, notes=choices["notes"].strip())


def clean_feedback(body):
    """A user's review of a returned level, or their rating after playing it."""
    comment = body.get("comment", "")
    if not isinstance(comment, str) or len(comment) > 300:
        raise ValueError("Keep the comment under 300 characters.")
    if body.get("kind") == "review":
        if body.get("decision") not in ("accepted", "rejected"):
            raise ValueError("Accept or reject the level.")
        reason = body.get("reason", "")
        if body["decision"] == "rejected" and reason not in REVIEW_REASONS:
            raise ValueError("Pick a reason for rejecting the level.")
        return {"kind": "review", "decision": body["decision"],
                "reason": reason if body["decision"] == "rejected" else "", "comment": comment.strip()}
    if body.get("kind") == "rating":
        difficulty, deaths = body.get("difficulty"), body.get("deaths")
        if type(difficulty) is not int or not 1 <= difficulty <= 5:
            raise ValueError("Rate the difficulty from 1 to 5.")
        if body.get("matched") not in ("yes", "partly", "no") or body.get("fair") not in ("yes", "no"):
            raise ValueError("Answer whether the level matched the request and was fair.")
        if type(body.get("completed")) is not bool or type(deaths) is not int or not 0 <= deaths <= 999:
            raise ValueError("Completion and deaths are missing.")
        return {"kind": "rating", "difficulty": difficulty, "matched": body["matched"], "fair": body["fair"],
                "completed": body["completed"], "deaths": deaths, "comment": comment.strip(),
                # Blind play: the player did not know which model made the level when they rated it.
                "blind": body.get("blind") is True}
    if body.get("kind") == "play":
        # Sent by the game itself when the door is reached. Time counts from the first move and excludes pauses.
        deaths, restarts, seconds = body.get("deaths"), body.get("restarts"), body.get("seconds")
        if body.get("completed") is not True:
            raise ValueError("Only a reached door is recorded as a completed play.")
        if type(deaths) is not int or not 0 <= deaths <= 999 or type(restarts) is not int or not 0 <= restarts <= 999:
            raise ValueError("Deaths and restarts are missing.")
        if seconds is not None and (type(seconds) not in (int, float) or not 0 <= seconds <= 36000):
            raise ValueError("Play time is out of range.")
        return {"kind": "play", "completed": True, "deaths": deaths, "restarts": restarts,
                "seconds": None if seconds is None else round(float(seconds), 1)}
    raise ValueError("Unknown feedback type.")


def timestamp():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + "." + str(uuid4()) + ".tmp")
    try:
        temporary.write_text(json.dumps(value, indent=2, ensure_ascii=False), encoding="utf-8")
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def request_openai(payload, key):
    request = Request("https://api.openai.com/v1/responses", data=json.dumps(payload).encode(),
                      method="POST", headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    with urlopen(request, timeout=35) as response:
        return json.load(response)


class GameServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, transport=None, log_directory=RUNS, provider="claude", credential_directory=None):
        if provider not in PROVIDERS:
            raise ValueError("Choose claude or openai.")
        super().__init__(address, GameHandler)
        self.provider = provider
        config = PROVIDERS[provider]
        self.key_store = KeyStore(provider, credential_directory)
        self.storage_error = ""
        try:
            saved = self.key_store.load()
        except (OSError, ValueError):
            saved = {}
            self.storage_error = "The encrypted key could not be read. Save it again in Setup."
        self.api_key = os.environ.get(config["key_env"], "").strip() or saved.get("key", "")
        self.model = os.environ.get(config["model_env"], saved.get("model", config["model"]))
        self.key_saved = bool(saved.get("key")) and self.api_key == saved.get("key")
        self.transport = transport or (request_claude if provider == "claude" else request_openai)
        self.log_directory = Path(log_directory)
        self.lock = threading.Lock()
        self.inflight = False
        self.calls = 0
        self.call_limit = 20

    def records(self):
        folder = self.log_directory / "generations"
        return sorted((json.loads(p.read_text(encoding="utf-8")) for p in folder.glob("*.json")),
                      key=lambda r: r["created_at"], reverse=True)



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
        self.send_bytes(status, json.dumps(value, ensure_ascii=False).encode(), "application/json")

    def send_bytes(self, status, data, content_type, filename=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        if filename:
            self.send_header("Content-Disposition", 'attachment; filename="' + filename + '"')
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def host_allowed(self):
        port = self.server.server_port
        return self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}")

    def do_GET(self):
        if not self.host_allowed():
            return self.send_json(403, {"error": "Use the local server address."})
        url = urlparse(self.path)
        try:
            if url.path == "/api/status":
                with self.server.lock:
                    result = {"configured": bool(self.server.api_key), "model": self.server.model,
                              "provider": self.server.provider, "provider_name": PROVIDERS[self.server.provider]["name"],
                              "models": MODEL_CHOICES[self.server.provider],
                              "key_saved": self.server.key_saved, "storage_error": self.server.storage_error,
                              "calls": self.server.calls, "call_limit": self.server.call_limit, "version": VERSION,
                              "rules": RULES, "rules_hash": RULES_HASH, "presets": PRESETS,
                              "baseline": RISING_DEMO}
                return self.send_json(200, result)
            if url.path == "/api/replays":
                # Saved valid replies whose layout still passes today's checks. Listing and replaying never call a model.
                rows = [{"id": r["id"], "created_at": r["created_at"], "model": r.get("returned_model") or r["requested_model"],
                         "title": r["layout"].get("title", ""), "prompt": r.get("prompt", "")}
                        for r in self.server.records()
                        if r.get("status") == "valid" and isinstance(r.get("layout"), dict) and not validate_layout(r["layout"])]
                return self.send_json(200, {"replays": rows})
            if url.path == "/api/runs":
                # Every saved generation, including rejected replies and API errors, for the comparison screen.
                # Prompts, settings and results only: the raw request and response payloads are left out.
                rows = []
                for r in self.server.records():
                    layout = r.get("layout") if r.get("status") == "valid" and isinstance(r.get("layout"), dict) else None
                    rows.append({key: r.get(key) for key in (
                        "id", "created_at", "provider", "requested_model", "returned_model", "status", "prompt",
                        "difficulty", "version", "rules_hash", "latency_ms", "usage", "validation_errors",
                        "choices", "human_feedback")} | {
                        "layout": layout, "replayable": layout is not None and not validate_layout(layout)})
                return self.send_json(200, {"runs": rows})
            if url.path.startswith("/api/replay/"):
                identifier = url.path.removeprefix("/api/replay/")
                path = self.server.log_directory / "generations" / (identifier + ".json")
                if not ID_PATTERN.fullmatch(identifier) or not path.exists():
                    return self.send_json(404, {"error": "Unknown saved level."})
                run = json.loads(path.read_text(encoding="utf-8"))
                if run.get("status") != "valid":
                    return self.send_json(409, {"error": "This saved reply was not a valid level."})
                # The saved layout is checked again with today's validator. Nothing is repaired.
                return self.send_json(200, {"run": run, "check_errors": validate_layout(run["layout"])})
            public = ("/", "/index.html", "/game.js", "/screens.js", "/style.css", "/vendor/phaser.min.js",
                      "/assets/player.png", "/assets/brick.png", "/assets/door.png")
            if url.path not in public:
                return self.send_error(404)
            super().do_GET()
        except (OSError, ValueError, TypeError, KeyError):
            self.send_json(500, {"error": "A saved study record could not be read."})

    def do_POST(self):
        origin = self.headers.get("Origin")
        allowed = (f"http://127.0.0.1:{self.server.server_port}", f"http://localhost:{self.server.server_port}")
        if not self.host_allowed() or origin not in allowed:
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
            if self.path == "/api/configure":
                return self.configure(body)
            if self.path == "/api/forget-key":
                return self.forget_key()
            if self.path == "/api/generate":
                return self.generate(body)
            if self.path == "/api/feedback":
                return self.feedback(body)
            self.send_json(404, {"error": "Unknown endpoint."})
        except (ValueError, TypeError, KeyError) as error:
            self.send_json(400, {"error": str(error)[:180] or "Invalid request."})
        except OSError:
            self.send_json(500, {"error": "The study record could not be saved."})

    def configure(self, body):
        key, model = body.get("key", ""), body.get("model", "")
        config = PROVIDERS[self.server.provider]
        if not isinstance(key, str) or not isinstance(model, str) or not re.fullmatch(config["model_pattern"], model):
            raise ValueError("Enter a supported " + config["name"] + " model identifier.")
        key = key.strip()
        if key and (not key.startswith(config["key_prefix"]) or len(key) < 20 or any(c.isspace() for c in key)):
            raise ValueError("Check the " + config["name"] + " API key format.")
        with self.server.lock:
            if self.server.inflight:
                return self.send_json(409, {"error": "Wait for the current generation."})
            if key:
                self.server.api_key = key
            self.server.model = model
            configured = bool(self.server.api_key)
            if configured:
                try:
                    self.server.key_store.save(self.server.api_key, model)
                    self.server.key_saved = True
                    self.server.storage_error = ""
                except OSError:
                    self.server.key_saved = False
                    self.server.storage_error = "Key works for this session, but the encrypted copy could not be saved."
        self.send_json(200, {"configured": configured, "model": model,
                             "key_saved": self.server.key_saved, "storage_error": self.server.storage_error,
                             "provider": self.server.provider, "provider_name": config["name"]})

    def forget_key(self):
        with self.server.lock:
            if self.server.inflight:
                return self.send_json(409, {"error": "Wait for the current generation."})
            self.server.key_store.clear()
            self.server.api_key = ""
            self.server.key_saved = False
            self.server.storage_error = ""
        self.send_json(200, {"configured": False, "key_saved": False})

    def generate(self, body):
        prompt, difficulty = body.get("prompt"), body.get("difficulty")
        selected_model = body.get("model", self.server.model)
        if not isinstance(selected_model, str) or not re.fullmatch(PROVIDERS[self.server.provider]["model_pattern"], selected_model):
            raise ValueError("Choose a supported model.")
        if not isinstance(prompt, str) or not 5 <= len(prompt.strip()) <= 1500:
            raise ValueError("Enter a level request of 5–1500 characters.")
        if difficulty not in PRESETS:
            raise ValueError("Select easy, medium or hard.")
        prompt = prompt.strip()
        choices = clean_choices(body.get("choices"))
        preset_id = difficulty if prompt == PRESETS[difficulty]["prompt"] else "custom"
        with self.server.lock:
            if not self.server.api_key:
                return self.send_json(503, {"error": "Add your " + PROVIDERS[self.server.provider]["name"] + " API key in Setup."})
            if self.server.inflight:
                return self.send_json(409, {"error": "A generation is already running."})
            if self.server.calls >= self.server.call_limit:
                return self.send_json(429, {"error": f"The {self.server.call_limit}-generation server limit is reached."})
            key, model = self.server.api_key, selected_model
            self.server.inflight = True
        record = {"id": str(uuid4()), "version": VERSION, "created_at": timestamp(),
                  "provider": PROVIDERS[self.server.provider]["name"], "requested_model": model, "prompt": prompt,
                  "difficulty": difficulty, "preset_id": preset_id, "rules": RULES,
                  "rules_hash": RULES_HASH, "status": "pending", "validation_errors": []}
        if choices is not None:
            record["choices"] = choices
        path = self.server.log_directory / "generations" / (record["id"] + ".json")
        payload = payload_for(self.server.provider, model, prompt, difficulty)
        record["request"] = payload
        started = time.monotonic()
        try:
            write_json(path, record)
            with self.server.lock:
                self.server.calls += 1
            try:
                response = self.server.transport(payload, key)
                record["response"] = response
                if not isinstance(response, dict):
                    raise ValueError("The API returned an unsupported response.")
                record["returned_model"] = response.get("model", model)
                record["usage"] = response.get("usage")
                record["raw_text"] = text_for(self.server.provider, response)
                layout = json.loads(record["raw_text"])
                record["validation_errors"] = validate_layout(layout)
                record["original_layout"] = layout
                record["status"] = "invalid_output" if record["validation_errors"] else "valid"
                if record["status"] == "valid":
                    record["layout"] = layout
                    import hashlib
                    record["layout_hash"] = hashlib.sha256(json.dumps(layout, sort_keys=True).encode()).hexdigest()
                    record["feature_checks"] = feature_checks(layout, preset_id)
            except HTTPError as error:
                record["status"] = "api_error"
                detail = explain_http_error(self.server.provider, error, key)
                record["error"] = detail.pop("error")
                record["provider_error"] = detail
            except (URLError, TimeoutError, OSError):
                record["status"] = "api_error"
                record["error"] = "The API request timed out or could not connect."
            except (ValueError, TypeError, KeyError):
                record["status"] = "invalid_output"
                record["validation_errors"] = ["The response was incomplete or did not match the level contract."]
            record["latency_ms"] = round((time.monotonic()-started)*1000)
            write_json(path, record)
        finally:
            with self.server.lock:
                self.server.inflight = False
        self.send_json(200, record)


    def feedback(self, body):
        """Store a human review or rating with the generation record. Never calls a model."""
        run_id = body.get("run_id")
        entry = clean_feedback(body)
        if not isinstance(run_id, str) or not ID_PATTERN.fullmatch(run_id):
            return self.send_json(404, {"error": "Unknown level."})
        path = self.server.log_directory / "generations" / (run_id + ".json")
        with self.server.lock:
            if not path.exists():
                return self.send_json(404, {"error": "Unknown level."})
            record = json.loads(path.read_text(encoding="utf-8"))
            if record.get("status") != "valid":
                return self.send_json(409, {"error": "Only built levels can be reviewed, rated or completed."})
            entry["at"] = timestamp()
            record.setdefault("human_feedback", []).append(entry)
            write_json(path, record)
        self.send_json(200, {"saved": entry})

def serve(port=8871, provider="claude"):
    server = GameServer(("127.0.0.1", port), provider=provider)
    print(f"Play at http://127.0.0.1:{server.server_port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8871)
    parser.add_argument("--provider", choices=tuple(PROVIDERS), default="claude")
    args = parser.parse_args()
    serve(args.port, args.provider)
