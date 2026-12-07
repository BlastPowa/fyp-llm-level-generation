"""Shared test helpers: fixture replies instead of real model calls, and a server in a temporary folder."""
import copy
import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).parent.parent / "server"))
from app import GameServer
from providers import PROVIDERS
from rules import PRESETS, RISING_DEMO, STILL

# A small valid level that the fixture replies start from: two platforms, one lava pit, no rising lava.
BASELINE = {
    "title": "Practice level",
    "platforms": [{"x": 300, "y": 432, "width": 64, "height": 56, "move": STILL},
                  {"x": 480, "y": 360, "width": 140, "height": 20, "move": STILL}],
    "lava": [{"x": 650, "width": 80}],
    "exit_y": 412, "rising_lava": {"enabled": False, "speed": 0, "delay": 0, "max_height": 0}
}


def fixture_transport(payload, key):
    """Stands in for every provider. The reply depends on words in the request, and uses that provider's format."""
    if "contents" in payload:
        text = payload["contents"][0]["parts"][0]["text"]
    elif "input" in payload:
        text = payload["input"]
    else:
        text = payload["messages"][0]["content"]
    request = json.loads(text)
    wording = request["request"].lower()
    if "api failure" in wording:
        raise HTTPError("https://api.openai.com", 429, "Fixture failure", {}, None)
    layout = copy.deepcopy(BASELINE)
    if request["difficulty"] == "easy":
        layout["lava"] = []
    if request["difficulty"] == "hard":
        layout["platforms"].append({"x": 750, "y": 424, "width": 64, "height": 48, "move": STILL})
        layout["lava"].append({"x": 420, "width": 48})
    if "invalid" in wording:
        layout["platforms"][0]["x"] = -50
    # The request form writes "No rising lava." when the box is unticked.
    if "rising lava" in wording and "no rising lava" not in wording:
        layout = copy.deepcopy(RISING_DEMO)
    # The request form writes "Make some platforms move on their own." when the box is ticked.
    if "move on their own" in wording:
        layout["platforms"][1]["move"] = {"axis": "x", "distance": 32, "speed": 60}
    text = json.dumps(layout)
    if "contents" in payload:
        return {"modelVersion": "fixture-only",
                "candidates": [{"finishReason": "STOP", "content": {"role": "model", "parts": [{"text": text}]}}],
                "usageMetadata": {"promptTokenCount": 100, "candidatesTokenCount": 200}}
    if "messages" in payload:
        return {"type": "message", "model": "fixture-only", "stop_reason": "end_turn",
                "content": [{"type": "text", "text": text}],
                "usage": {"input_tokens": 100, "output_tokens": 200}}
    return {"status": "completed", "model": "fixture-only",
            "output": [{"type": "message", "content": [{"type": "output_text", "text": text}]}],
            "usage": {"input_tokens": 100, "output_tokens": 200, "input_tokens_details": {"cached_tokens": 20}}}


class ServerTestCase(unittest.TestCase):
    """Runs a server with fixture replies, a fake key for every provider and a temporary runs folder."""
    provider = "openai"

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.server = GameServer(("127.0.0.1", 0), transport=fixture_transport, log_directory=self.temp.name,
                                 credential_directory=Path(self.temp.name) / "credentials")
        self.server.model = PROVIDERS[self.provider]["model"]
        self.key = "sk-fixture-private-test-value"
        self.server.api_keys = dict.fromkeys(PROVIDERS, self.key)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = "http://127.0.0.1:" + str(self.server.server_port)

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.temp.cleanup()

    def call(self, path, body=None, origin=None):
        """GET path, or POST body to it as the page would. Returns the status and the reply."""
        headers = {}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers = {"Content-Type": "application/json", "Origin": origin or self.url}
        try:
            with urlopen(Request(self.url + path, data=data, headers=headers)) as response:
                raw = response.read().decode("utf-8-sig")
                if "json" in response.headers.get("Content-Type", ""):
                    return response.status, json.loads(raw)
                return response.status, raw
        except HTTPError as error:
            return error.code, json.loads(error.read())

    def generate(self, prompt=None):
        return self.call("/api/generate", {"prompt": prompt or PRESETS["medium"]["prompt"], "difficulty": "medium"})[1]

    def saved(self, run_id):
        """The saved record of one run, read straight from the runs folder."""
        path = Path(self.temp.name) / "generations" / (run_id + ".json")
        return json.loads(path.read_text(encoding="utf-8"))

    def records(self):
        folder = Path(self.temp.name) / "generations"
        return [json.loads(path.read_text(encoding="utf-8")) for path in folder.glob("*.json")]
