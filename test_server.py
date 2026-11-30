"""Unit and HTTP tests use fixture replies and temporary study folders."""
import copy
import csv
import io
import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from uuid import uuid4
from server import GameServer
from providers import request_claude
from level_testing import (
    BASELINE, RISING_DEMO, RULES_HASH, PRESETS, validate_layout, feature_checks,
    estimated_cost, dataset_summary
)


def fixture_transport(payload, key):
    request = json.loads(payload["input"] if "input" in payload else payload["messages"][0]["content"])
    if "api failure" in request["request"].lower():
        raise HTTPError("https://api.openai.com", 429, "Fixture failure", {}, None)
    layout = copy.deepcopy(BASELINE)
    if request["difficulty"] == "easy":
        layout["lava"] = []
    if request["difficulty"] == "hard":
        layout["platforms"].append({"x": 750, "y": 424, "width": 64, "height": 48})
        layout["lava"].append({"x": 420, "width": 48})
    if "invalid" in request["request"].lower():
        layout["platforms"][0]["x"] = -50
    if "rising lava" in request["request"].lower():
        layout = copy.deepcopy(RISING_DEMO)
        layout["trick_platforms"] = "dodge" in request["request"].lower()
    if "messages" in payload:
        return {"type": "message", "model": "fixture-only", "stop_reason": "end_turn",
                "content": [{"type": "text", "text": json.dumps(layout)}],
                "usage": {"input_tokens": 100, "output_tokens": 200}}
    return {"status": "completed", "model": "fixture-only",
            "output": [{"type": "message", "content": [{"type": "output_text", "text": json.dumps(layout)}]}],
            "usage": {"input_tokens": 100, "output_tokens": 200, "input_tokens_details": {"cached_tokens": 20}}}


class LayoutTests(unittest.TestCase):
    def test_baseline_and_counts(self):
        self.assertEqual(validate_layout(BASELINE), [])
        self.assertEqual(validate_layout(RISING_DEMO), [])
        self.assertEqual(feature_checks(BASELINE, "medium"), {"platform_count": True, "lava_count": True})
        self.assertEqual(feature_checks(BASELINE, "custom"), {})

    def test_reject_unknown_fields_and_booleans(self):
        layout = copy.deepcopy(BASELINE)
        layout["physics"] = {}
        self.assertTrue(validate_layout(layout))
        del layout["physics"]
        layout["platforms"][0]["x"] = True
        self.assertTrue(validate_layout(layout))

    def test_rising_lava_limits_and_escape_ledge(self):
        for field, value in (("speed", True), ("speed", 40), ("delay", -1), ("max_height", 400)):
            layout = copy.deepcopy(RISING_DEMO)
            layout["rising_lava"][field] = value
            self.assertTrue(validate_layout(layout))
        flooded_exit = copy.deepcopy(RISING_DEMO)
        flooded_exit["exit_y"] = 412
        self.assertIn("The exit ledge must stay above the final lava surface.", validate_layout(flooded_exit))
        disabled = copy.deepcopy(BASELINE)
        disabled["rising_lava"]["speed"] = 6
        self.assertTrue(validate_layout(disabled))

    def test_protected_areas_and_lava_width(self):
        layout = copy.deepcopy(BASELINE)
        layout["lava"] = [{"x": 80, "width": 70}]
        self.assertTrue(validate_layout(layout))
        layout["lava"] = [{"x": 500, "width": 300}]
        self.assertTrue(validate_layout(layout))

    def test_overlap_and_limits(self):
        layout = copy.deepcopy(BASELINE)
        layout["platforms"].append(copy.deepcopy(layout["platforms"][0]))
        self.assertTrue(validate_layout(layout))
        layout["platforms"] = [layout["platforms"][0]] * 9
        self.assertTrue(validate_layout(layout))

    def test_no_automatic_completion_claim(self):
        # High floating platforms can pass the contract without establishing a route.
        layout = copy.deepcopy(BASELINE)
        layout.update({"title": "Untested route", "platforms": [{"x": 500, "y": 302, "width": 32, "height": 16}], "lava": []})
        self.assertEqual(validate_layout(layout), [])

    def test_cost_is_labelled_estimate_and_uses_cached_rate(self):
        self.assertEqual(estimated_cost(fixture_transport({"input": json.dumps({"request": "sample", "difficulty": "medium"})}, ""),
                                        "gpt-5.4-mini"), 0.0009615)
        self.assertIsNone(estimated_cost({"usage": {}}, "other-model"))

    def test_metrics_use_unique_generations_and_started_sessions(self):
        run = {"id": "a", "created_at": "", "status": "valid", "feature_checks": {}}
        sessions = [
            {"run_id": "a", "attempts": [{"outcome": "completed", "elapsed_ms": 10000},
                                        {"outcome": "restart", "elapsed_ms": 2000}]},
            {"run_id": "a", "attempts": [{"outcome": "completed", "elapsed_ms": 20000}]},
            {"run_id": "a", "attempts": []}
        ]
        summary = dataset_summary([run], sessions)
        self.assertEqual(summary["confirmed_completed_generations"], 1)
        self.assertEqual(summary["confirmed_completion_rate_percent"], 100)
        self.assertEqual(summary["rows"][0]["mean_restarts_per_session"], .5)
        self.assertEqual(summary["rows"][0]["mean_success_seconds"], 15)


class ServerTests(unittest.TestCase):
    provider = "openai"
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.server = GameServer(("127.0.0.1", 0), transport=fixture_transport, log_directory=self.temp.name,
                                 provider=self.provider, credential_directory=Path(self.temp.name)/"credentials")
        self.server.api_key = "sk-fixture-private-test-value"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = "http://127.0.0.1:" + str(self.server.server_port)

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.temp.cleanup()

    def call(self, path, body=None, origin=None):
        headers = {}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers = {"Content-Type": "application/json", "Origin": origin or self.url}
        try:
            with urlopen(Request(self.url+path, data=data, headers=headers)) as response:
                raw = response.read().decode("utf-8-sig")
                return response.status, json.loads(raw) if "json" in response.headers.get("Content-Type", "") else raw
        except HTTPError as error:
            return error.code, json.loads(error.read())

    def generate(self, prompt=None):
        return self.call("/api/generate", {"prompt": prompt or PRESETS["medium"]["prompt"], "difficulty": "medium"})[1]

    def session(self, run):
        return {"id": str(uuid4()), "run_id": run["id"], "revision": 1, "time_limit_seconds": 60,
                "tester_code": "P01", "attempts": [{"outcome": "death", "elapsed_ms": 1000}], "feedback": {}}

    def test_connection_and_secret_redaction(self):
        self.assertTrue(self.call("/api/status")[1]["configured"])
        self.assertNotIn(self.server.api_key, json.dumps(self.call("/api/status")[1]))
        self.assertEqual(self.call("/api/configure", {"key": "", "model": "gpt-5.4-mini"})[0], 200)

    def test_missing_key_origin_and_request_limits(self):
        self.assertEqual(self.call("/api/configure", {}, origin="https://example.invalid")[0], 403)
        self.server.api_key = ""
        self.assertEqual(self.call("/api/generate", {"prompt": "Some platforms", "difficulty": "medium"})[0], 503)
        self.server.api_key = "fixture"
        self.server.calls = 20
        self.assertEqual(self.call("/api/generate", {"prompt": "Some platforms", "difficulty": "medium"})[0], 429)
        self.server.calls = 0
        self.server.inflight = True
        self.assertEqual(self.call("/api/generate", {"prompt": "Some platforms", "difficulty": "medium"})[0], 409)

    def test_valid_run_is_persisted_and_replay_does_not_call_model(self):
        run = self.generate()
        self.assertEqual(run["status"], "valid")
        self.assertEqual(run["rules_hash"], RULES_HASH)
        self.assertEqual(self.call("/api/runs/"+run["id"])[1]["layout"], run["layout"])
        self.assertEqual(self.server.calls, 1)
        self.assertNotIn(self.server.api_key, json.dumps(run))

    def test_replay_lists_current_valid_runs_and_rechecks_without_calling_model(self):
        valid, invalid = self.generate(), self.generate("Return an invalid layout")
        old = self.generate()
        old_path = Path(self.temp.name)/"generations"/(old["id"]+".json")
        saved = json.loads(old_path.read_text(encoding="utf-8"))
        saved["rules_hash"] = "older-rules"
        old_path.write_text(json.dumps(saved), encoding="utf-8")
        listed = [r["id"] for r in self.call("/api/replays")[1]["replays"]]
        self.assertEqual(listed, [valid["id"]])
        status, replay = self.call("/api/replay/"+valid["id"])
        self.assertEqual(status, 200)
        self.assertEqual(replay["check_errors"], [])
        self.assertEqual(replay["run"]["layout"], valid["layout"])
        self.assertEqual(self.call("/api/replay/"+invalid["id"])[0], 409)
        self.assertEqual(self.call("/api/replay/"+old["id"])[0], 409)
        self.assertEqual(self.call("/api/replay/not-an-id")[0], 404)
        self.assertEqual(self.server.calls, 3)

    def test_invalid_output_and_api_failure_are_exported(self):
        invalid = self.generate("Return an invalid layout")
        failed = self.generate("Force API failure for testing")
        self.assertEqual(invalid["status"], "invalid_output")
        self.assertEqual(failed["status"], "api_error")
        self.assertIn("original_layout", invalid)
        export = self.call("/api/export")[1]
        self.assertEqual(len(export["generations"]), 2)
        self.assertEqual(export["summary"]["valid_outputs"], 0)

    def test_repeated_identical_outputs_remain_separate_generations(self):
        a, b = self.generate(), self.generate()
        self.assertNotEqual(a["id"], b["id"])
        self.assertEqual(a["layout_hash"], b["layout_hash"])
        self.assertEqual(self.call("/api/runs")[1]["generations"], 2)

    def test_session_revision_is_idempotent_and_append_only(self):
        run = self.generate()
        session = self.session(run)
        self.assertEqual(self.call("/api/sessions", session)[0], 200)
        newer = copy.deepcopy(session)
        newer["revision"] = 2
        newer["attempts"].append({"outcome": "completed", "elapsed_ms": 3000})
        self.assertEqual(self.call("/api/sessions", newer)[0], 200)
        self.assertEqual(self.call("/api/sessions", session)[1]["revision"], 2)
        newer["revision"] = 3
        newer["attempts"] = []
        self.assertEqual(self.call("/api/sessions", newer)[0], 400)
        self.assertEqual(self.call("/api/runs")[1]["rows"][0]["attempts"], 2)

    def test_conditions_and_invalid_run_cannot_be_changed(self):
        run = self.generate()
        session = self.session(run)
        self.call("/api/sessions", session)
        session["revision"] = 2
        session["time_limit_seconds"] = 120
        self.assertEqual(self.call("/api/sessions", session)[0], 400)
        invalid = self.generate("Create an invalid layout")
        self.assertEqual(self.call("/api/sessions", self.session(invalid))[0], 400)

    def test_csv_and_full_export_include_results_and_feedback(self):
        run = self.generate()
        session = self.session(run)
        session["feedback"] = {"request_followed": "partly", "difficulty": 4, "fairness": 3, "enjoyment": 4, "notes": "sample"}
        self.call("/api/sessions", session)
        rows = list(csv.DictReader(io.StringIO(self.call("/api/export?format=csv")[1])))
        self.assertEqual(rows[0]["request_partly"], "1")
        self.assertEqual(rows[0]["deaths"], "1")
        self.assertEqual(rows[0]["input_tokens"], "100")
        self.assertEqual(self.call("/api/export")[1]["sessions"][0]["feedback"]["difficulty"], 4)


class ClaudeTests(unittest.TestCase):
    provider = "claude"
    setUp = ServerTests.setUp
    tearDown = ServerTests.tearDown
    call = ServerTests.call
    generate = ServerTests.generate

    def test_key_is_encrypted_restored_and_forgotten(self):
        key = "sk-ant-fixture-persistence-value"
        model = "claude-sonnet-4-6"
        saved = self.call("/api/configure", {"key": key, "model": model})[1]
        self.assertTrue(saved["key_saved"])
        self.assertNotIn(key.encode(), self.server.key_store.path.read_bytes())
        restored = GameServer(("127.0.0.1", 0), provider="claude", log_directory=self.temp.name,
                              credential_directory=self.server.key_store.path.parent)
        try:
            self.assertEqual(restored.api_key, key)
            self.assertEqual(restored.model, model)
            self.assertTrue(restored.key_saved)
        finally:
            restored.server_close()
        self.assertNotIn(key, json.dumps(self.call("/api/status")[1]))
        self.assertEqual(self.call("/api/forget-key", {})[0], 200)
        self.assertFalse(self.call("/api/status")[1]["configured"])
        self.assertFalse(self.server.key_store.path.exists())

    def test_native_claude_generation_and_configuration(self):
        status = self.call("/api/status")[1]
        self.assertEqual(status["provider"], "claude")
        self.assertEqual(self.call("/api/configure", {"key": "", "model": "gpt-5.4-mini"})[0], 400)
        self.assertEqual(self.call("/api/configure", {"key": "sk-openai-example-not-for-claude", "model": status["model"]})[0], 400)
        self.assertEqual(self.call("/api/configure", {"key": "sk-ant-fixture-private-test-value", "model": status["model"]})[0], 200)
        run = self.generate()
        self.assertEqual(run["provider"], "Claude")
        self.assertEqual(run["status"], "valid")
        self.assertEqual(run["layout"], BASELINE)
        self.assertEqual(run["response"]["stop_reason"], "end_turn")
        self.assertEqual(run["request"]["output_config"]["format"]["type"], "json_schema")
        self.assertNotIn("store", run["request"])
        self.assertNotIn(self.server.api_key, json.dumps(run))
        self.assertIsNone(run["estimated_cost_usd"])
        invalid = self.generate("Create an invalid layout")
        self.assertEqual(invalid["status"], "invalid_output")
        self.assertNotIn("layout", invalid)

    def test_credit_error_detail_is_redacted_and_truncation_is_rejected(self):
        def billing_failure(payload, key):
            error = {"error": {"type": "billing_error", "message": "Credit balance too low; " + key}}
            raise HTTPError("https://api.anthropic.com/v1/messages", 402, "Billing", {},
                            io.BytesIO(json.dumps(error).encode()))
        self.server.transport = billing_failure
        run = self.generate()
        self.assertEqual(run["status"], "api_error")
        self.assertEqual(run["provider_error"]["code"], "billing_error")
        self.assertIn("credit", run["error"].lower())
        self.assertNotIn(self.server.api_key, json.dumps(run))
        self.assertNotIn("layout", run)
        self.server.transport = lambda payload, key: {
            "stop_reason": "max_tokens", "content": [{"type": "text", "text": json.dumps(BASELINE)}]}
        self.assertEqual(self.generate()["status"], "invalid_output")

    def test_model_switch_preserves_key_and_uses_selected_model(self):
        status = self.call("/api/status")[1]
        key = self.server.api_key
        for choice in status["models"]:
            saved = self.call("/api/configure", {"key": "", "model": choice["id"]})[1]
            self.assertTrue(saved["configured"])
            self.assertEqual(self.server.api_key, key)
            run = self.generate()
            self.assertEqual(run["status"], "valid")
            self.assertEqual(run["requested_model"], choice["id"])
            self.assertEqual(run["request"]["model"], choice["id"])
        # The submitted choice also wins if a previous setup save is stale.
        submitted = status["models"][0]["id"]
        run = self.call("/api/generate", {
            "prompt": "Create two platforms", "difficulty": "easy", "model": submitted})[1]
        self.assertEqual(run["requested_model"], submitted)
        before = self.server.calls
        self.assertEqual(self.call("/api/generate", {
            "prompt": "Create two platforms", "difficulty": "easy", "model": "gpt-invalid"})[0], 400)
        self.assertEqual(self.server.calls, before)

    def test_native_transport_uses_anthropic_authentication(self):
        reply = {"stop_reason": "end_turn", "content": []}
        with patch("providers.urlopen") as mocked:
            mocked.return_value.__enter__.return_value = io.StringIO(json.dumps(reply))
            self.assertEqual(request_claude({"model": "fixture"}, "sk-ant-fixture"), reply)
            request = mocked.call_args.args[0]
            self.assertEqual(request.full_url, "https://api.anthropic.com/v1/messages")
            self.assertEqual(request.get_header("X-api-key"), "sk-ant-fixture")
            self.assertEqual(request.get_header("Anthropic-version"), "2023-06-01")
            self.assertIsNone(request.get_header("Authorization"))


def serve_fixture():
    with tempfile.TemporaryDirectory(prefix="level-test-fixture-") as folder:
        server = GameServer(("127.0.0.1", 8872), transport=fixture_transport, log_directory=folder,
                            credential_directory=Path(folder)/"credentials")
        server.api_key = "sk-fixture-only-no-live-access"
        print("OFFLINE FIXTURE SERVER http://127.0.0.1:8872 — no provider calls", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()


if __name__ == "__main__":
    if "--serve-fixture" in sys.argv:
        serve_fixture()
    else:
        unittest.main()
