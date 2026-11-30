"""Local level-generation API and replayable study records. Standard library only."""
import argparse
import csv
import io
import json
import os
from pathlib import Path
import re
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse, parse_qs
from urllib.request import Request, urlopen
from uuid import uuid4
from providers import PROVIDERS, MODEL_CHOICES, payload_for, request_claude, text_for, explain_http_error
from key_store import KeyStore
from level_testing import (
    VERSION, RULES, RULES_HASH, PRESETS, BASELINE, RISING_DEMO,
    validate_layout, feature_checks, estimated_cost, dataset_summary
)

ROOT = Path(__file__).parent
RUNS = ROOT.parent / "level-generation-runs"
ID_PATTERN = re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")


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

    def records(self):
        folder = self.log_directory / "generations"
        return sorted((json.loads(p.read_text(encoding="utf-8")) for p in folder.glob("*.json")),
                      key=lambda r: r["created_at"], reverse=True)

    def sessions(self):
        folder = self.log_directory / "sessions"
        return [json.loads(p.read_text(encoding="utf-8")) for p in folder.glob("*.json")]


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
                              "calls": self.server.calls, "call_limit": 20, "version": VERSION,
                              "rules": RULES, "rules_hash": RULES_HASH, "presets": PRESETS,
                              "baseline": RISING_DEMO}
                return self.send_json(200, result)
            if url.path == "/api/runs":
                runs, sessions = self.server.records(), self.server.sessions()
                result = dataset_summary(runs, sessions)
                return self.send_json(200, result)
            if url.path == "/api/replays":
                # Saved valid replies made under the current rules. Listing and replaying never call a model.
                rows = [{"id": r["id"], "created_at": r["created_at"], "model": r.get("returned_model") or r["requested_model"],
                         "title": r["layout"].get("title", ""), "prompt": r.get("prompt", "")}
                        for r in self.server.records()
                        if r.get("status") == "valid" and r.get("rules_hash") == RULES_HASH and isinstance(r.get("layout"), dict)]
                return self.send_json(200, {"replays": rows})
            if url.path.startswith("/api/replay/"):
                identifier = url.path.removeprefix("/api/replay/")
                path = self.server.log_directory / "generations" / (identifier + ".json")
                if not ID_PATTERN.fullmatch(identifier) or not path.exists():
                    return self.send_json(404, {"error": "Unknown saved level."})
                run = json.loads(path.read_text(encoding="utf-8"))
                if run.get("status") != "valid" or run.get("rules_hash") != RULES_HASH:
                    return self.send_json(409, {"error": "This saved level was made under older game rules."})
                # The saved layout is checked again with today's validator. Nothing is repaired.
                return self.send_json(200, {"run": run, "check_errors": validate_layout(run["layout"])})
            if url.path.startswith("/api/runs/"):
                identifier = url.path.removeprefix("/api/runs/")
                if not ID_PATTERN.fullmatch(identifier):
                    return self.send_json(404, {"error": "Unknown generation."})
                path = self.server.log_directory / "generations" / (identifier + ".json")
                if not path.exists():
                    return self.send_json(404, {"error": "Unknown generation."})
                return self.send_json(200, json.loads(path.read_text(encoding="utf-8")))
            if url.path == "/api/export":
                return self.export(parse_qs(url.query).get("format", ["json"])[0])
            public = ("/", "/index.html", "/game.js", "/style.css", "/vendor/phaser.min.js",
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
            if self.path == "/api/sessions":
                return self.save_session(body)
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
        preset_id = difficulty if prompt == PRESETS[difficulty]["prompt"] else "custom"
        with self.server.lock:
            if not self.server.api_key:
                return self.send_json(503, {"error": "Add your " + PROVIDERS[self.server.provider]["name"] + " API key in Setup."})
            if self.server.inflight:
                return self.send_json(409, {"error": "A generation is already running."})
            if self.server.calls >= 20:
                return self.send_json(429, {"error": "The 20-generation server limit is reached."})
            key, model = self.server.api_key, selected_model
            self.server.inflight = True
        record = {"id": str(uuid4()), "version": VERSION, "created_at": timestamp(),
                  "provider": PROVIDERS[self.server.provider]["name"], "requested_model": model, "prompt": prompt,
                  "difficulty": difficulty, "preset_id": preset_id, "rules": RULES,
                  "rules_hash": RULES_HASH, "status": "pending", "validation_errors": []}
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
                record["estimated_cost_usd"] = estimated_cost(response, model) if self.server.provider == "openai" else None
                record["price_note"] = ("USD estimate at 18 Nov 2026 standard GPT-5.4 mini rates, excluding fees/taxes."
                                        if self.server.provider == "openai" else
                                        "No Claude cost estimate. Check Claude Console for credit and charges.")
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

    def save_session(self, body):
        sid, rid = body.get("id"), body.get("run_id")
        if not isinstance(sid, str) or not ID_PATTERN.fullmatch(sid):
            raise ValueError("Invalid session ID.")
        if rid != "baseline":
            if not isinstance(rid, str) or not ID_PATTERN.fullmatch(rid):
                raise ValueError("Invalid generation ID.")
            run_path = self.server.log_directory / "generations" / (rid + ".json")
            if not run_path.exists():
                raise ValueError("This generation cannot be played.")
            saved_run = json.loads(run_path.read_text(encoding="utf-8"))
            if saved_run["status"] != "valid" or saved_run.get("rules_hash") != RULES_HASH:
                raise ValueError("This generation does not match the current game rules.")
        revision, attempts = body.get("revision"), body.get("attempts")
        limit = body.get("time_limit_seconds")
        if type(limit) not in (int, float) or not 0 <= limit <= 300:
            raise ValueError("Attempt limit must be between 0 and 300 seconds.")
        if type(revision) is not int or revision < 1 or not isinstance(attempts, list) or len(attempts) > 100:
            raise ValueError("Invalid session revision or attempt count.")
        for attempt in attempts:
            if not isinstance(attempt, dict) or attempt.get("outcome") not in ("death", "restart", "completed", "unfinished", "timeout"):
                raise ValueError("Invalid attempt outcome.")
            ms = attempt.get("elapsed_ms")
            if type(ms) not in (int, float) or not 0 <= ms <= 3600000:
                raise ValueError("Invalid attempt time.")
        feedback = body.get("feedback", {})
        if not isinstance(feedback, dict) or set(feedback) - {"request_followed", "difficulty", "fairness", "enjoyment", "notes"}:
            raise ValueError("Invalid feedback.")
        if feedback.get("request_followed", "unassessed") not in ("unassessed", "yes", "partly", "no"):
            raise ValueError("Invalid request-adherence rating.")
        for field in ("difficulty", "fairness", "enjoyment"):
            if feedback.get(field) is not None and (type(feedback[field]) is not int or not 1 <= feedback[field] <= 5):
                raise ValueError("Ratings must be from 1 to 5.")
        notes = feedback.get("notes", "")
        tester = body.get("tester_code", "")
        if not isinstance(notes, str) or len(notes) > 500 or not isinstance(tester, str) or len(tester) > 40:
            raise ValueError("Notes or tester code is too long.")
        clean = {"id": sid, "run_id": rid, "revision": revision, "version": VERSION,
                 "rules_hash": RULES_HASH, "tester_code": tester, "time_limit_seconds": limit,
                 "attempts": attempts, "feedback": feedback, "updated_at": timestamp()}
        path = self.server.log_directory / "sessions" / (sid + ".json")
        with self.server.lock:
            if path.exists():
                previous = json.loads(path.read_text(encoding="utf-8"))
                if previous["run_id"] != rid:
                    raise ValueError("A session cannot switch generations.")
                if previous["revision"] >= revision:
                    return self.send_json(200, {"saved": True, "revision": previous["revision"]})
                if previous["attempts"] and (previous["tester_code"] != tester or previous["time_limit_seconds"] != limit):
                    raise ValueError("Start a new session to change the testing conditions.")
                if attempts[:len(previous["attempts"])] != previous["attempts"]:
                    raise ValueError("Saved attempts cannot be replaced.")
            write_json(path, clean)
        self.send_json(200, {"saved": True, "revision": revision})

    def export(self, format):
        runs, sessions = self.server.records(), self.server.sessions()
        summary = dataset_summary(runs, sessions)
        if format == "csv":
            fields = ["run_id", "created_at", "status", "provider", "model", "prompt", "difficulty",
                      "preset_id", "layout_hash", "valid", "feature_checks_passed", "feature_checks_total", "count_feature_match_percent",
                      "request_yes", "request_partly", "request_no", "median_difficulty_rating",
                      "median_fairness_rating", "median_enjoyment_rating",
                      "started_sessions", "attempts", "completed_attempts", "deaths", "restarts",
                      "mean_restarts_per_session", "timeouts", "unfinished_attempts", "confirmed_completion",
                      "mean_success_seconds", "median_success_seconds", "latency_ms",
                      "input_tokens", "output_tokens", "estimated_cost_usd"]
            stream = io.StringIO(newline="")
            writer = csv.DictWriter(stream, fieldnames=fields, extrasaction="ignore")
            writer.writeheader()
            for row in summary["rows"]:
                # Spreadsheet-safe cells for user and model text.
                safe = {k: ("'" + v if isinstance(v, str) and v.startswith(("=", "+", "-", "@")) else v)
                        for k, v in row.items()}
                writer.writerow(safe)
            return self.send_bytes(200, stream.getvalue().encode("utf-8-sig"), "text/csv", "level-test-results.csv")
        if format != "json":
            return self.send_json(400, {"error": "Choose JSON or CSV."})
        data = {"exported_at": timestamp(), "version": VERSION, "rules": RULES,
                "rules_hash": RULES_HASH, "summary": summary, "generations": runs, "sessions": sessions}
        self.send_bytes(200, json.dumps(data, indent=2, ensure_ascii=False).encode(), "application/json", "level-test-records.json")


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
