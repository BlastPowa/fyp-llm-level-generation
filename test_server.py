"""Unit and HTTP tests use fixture replies and temporary study folders."""
import copy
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
from providers import PROVIDERS, request_claude, request_gemini, explain_http_error
from level_testing import (
    RISING_DEMO, TRAP_DEMO, RULES_HASH, PRESETS, STILL, validate_layout, feature_checks, choice_checks
)

# A small valid level that the fixture replies start from: two platforms, one lava pit, no rising lava.
BASELINE = {
    "title": "Practice level",
    "platforms": [{"x": 300, "y": 432, "width": 64, "height": 56, "move": STILL},
                  {"x": 480, "y": 360, "width": 140, "height": 20, "move": STILL}],
    "lava": [{"x": 650, "width": 80}],
    "exit_y": 412, "rising_lava": {"enabled": False, "speed": 0, "delay": 0, "max_height": 0}
}


def fixture_transport(payload, key):
    if "contents" in payload:
        text = payload["contents"][0]["parts"][0]["text"]
    else:
        text = payload["input"] if "input" in payload else payload["messages"][0]["content"]
    request = json.loads(text)
    if "api failure" in request["request"].lower():
        raise HTTPError("https://api.openai.com", 429, "Fixture failure", {}, None)
    layout = copy.deepcopy(BASELINE)
    if request["difficulty"] == "easy":
        layout["lava"] = []
    if request["difficulty"] == "hard":
        layout["platforms"].append({"x": 750, "y": 424, "width": 64, "height": 48, "move": STILL})
        layout["lava"].append({"x": 420, "width": 48})
    if "invalid" in request["request"].lower():
        layout["platforms"][0]["x"] = -50
    # The request form writes "No rising lava." when the box is unticked.
    if "rising lava" in request["request"].lower() and "no rising lava" not in request["request"].lower():
        layout = copy.deepcopy(RISING_DEMO)
    # The request form writes "Make some platforms move on their own." when the box is ticked.
    if "move on their own" in request["request"].lower():
        layout["platforms"][1]["move"] = {"axis": "x", "distance": 32, "speed": 60}
    if "contents" in payload:
        return {"modelVersion": "fixture-only",
                "candidates": [{"finishReason": "STOP", "content": {"role": "model", "parts": [{"text": json.dumps(layout)}]}}],
                "usageMetadata": {"promptTokenCount": 100, "candidatesTokenCount": 200}}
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

    def test_reacting_platforms_and_choice_checks(self):
        self.assertEqual(validate_layout(TRAP_DEMO), [])
        bad = copy.deepcopy(TRAP_DEMO)
        bad["platforms"][1]["move"] = {"axis": "x", "distance": 32, "speed": 60}
        self.assertIn("must not also move", " ".join(validate_layout(bad)))
        bad = copy.deepcopy(TRAP_DEMO)
        bad["platforms"][3]["react"] = "dodge_right"
        bad["platforms"][3]["x"] = 760
        self.assertTrue(validate_layout(bad))
        asked = {"platforms": None, "lava": None, "rising_lava": False, "moving_platforms": False,
                 "reacting_platforms": False, "door": "high", "notes": ""}
        self.assertEqual(choice_checks(TRAP_DEMO, asked), {"rising_lava": True, "moving_platforms": True,
                                                         "reacting_platforms": False, "door": True})
        self.assertEqual(choice_checks(TRAP_DEMO, None), {})

    def test_moving_platforms(self):
        layout = copy.deepcopy(RISING_DEMO)
        layout["platforms"][1]["move"] = {"axis": "x", "distance": 32, "speed": 60}
        self.assertEqual(validate_layout(layout), [])
        # Too far, too fast, or a still platform with a speed: all rejected, never repaired.
        for move in ({"axis": "x", "distance": 200, "speed": 60}, {"axis": "y", "distance": 32, "speed": 500},
                     {"axis": "none", "distance": 0, "speed": 40}):
            bad = copy.deepcopy(RISING_DEMO)
            bad["platforms"][1]["move"] = move
            self.assertTrue(validate_layout(bad), move)
        # A path that runs into another platform is rejected.
        crossing = copy.deepcopy(RISING_DEMO)
        crossing["platforms"] = [{"x": 300, "y": 300, "width": 64, "height": 16, "move": STILL},
                                 {"x": 420, "y": 300, "width": 64, "height": 16, "move": {"axis": "x", "distance": 60, "speed": 60}}]
        self.assertTrue(any("path" in e for e in validate_layout(crossing)))
        five = copy.deepcopy(RISING_DEMO)
        five["platforms"].append({"x": 600, "y": 140, "width": 40, "height": 16, "move": STILL})
        for box in five["platforms"]:
            box["move"] = {"axis": "y", "distance": 24, "speed": 40}
        self.assertTrue(any("At most 4" in e for e in validate_layout(five)))
        # Levels saved under the old rules (trick_platforms, no move) no longer load.
        old = copy.deepcopy(RISING_DEMO)
        old["trick_platforms"] = False
        for box in old["platforms"]:
            del box["move"]
        self.assertTrue(validate_layout(old))

    def test_reject_unknown_fields_and_booleans(self):
        layout = copy.deepcopy(BASELINE)
        layout["physics"] = {}
        self.assertTrue(validate_layout(layout))
        del layout["physics"]
        layout["platforms"][0]["x"] = True
        self.assertTrue(validate_layout(layout))

    def test_rising_lava_limits_and_escape_ledge(self):
        for field, value in (("speed", True), ("speed", 40), ("delay", -1), ("delay", 4), ("max_height", 400)):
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
        layout.update({"title": "Untested route", "platforms": [{"x": 500, "y": 302, "width": 32, "height": 16, "move": STILL}], "lava": []})
        self.assertEqual(validate_layout(layout), [])


class ServerTests(unittest.TestCase):
    provider = "openai"
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.server = GameServer(("127.0.0.1", 0), transport=fixture_transport, log_directory=self.temp.name,
                                 credential_directory=Path(self.temp.name)/"credentials")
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

    def test_connection_and_secret_redaction(self):
        self.assertTrue(self.call("/api/status")[1]["configured"])
        self.assertNotIn(self.key, json.dumps(self.call("/api/status")[1]))
        self.assertEqual(self.call("/api/configure", {"key": "", "model": PROVIDERS["openai"]["model"]})[0], 200)

    def test_missing_key_origin_and_request_limits(self):
        self.assertEqual(self.call("/api/configure", {}, origin="https://example.invalid")[0], 403)
        self.server.api_keys = dict.fromkeys(PROVIDERS, "")
        self.assertEqual(self.call("/api/generate", {"prompt": "Some platforms", "difficulty": "medium"})[0], 503)
        self.server.api_keys = dict.fromkeys(PROVIDERS, "fixture")
        self.server.calls = 20
        self.assertEqual(self.call("/api/generate", {"prompt": "Some platforms", "difficulty": "medium"})[0], 429)
        self.server.calls = 0
        self.server.inflight = True
        self.assertEqual(self.call("/api/generate", {"prompt": "Some platforms", "difficulty": "medium"})[0], 409)

    def test_valid_run_is_persisted_and_replay_does_not_call_model(self):
        run = self.generate()
        self.assertEqual(run["status"], "valid")
        self.assertEqual(run["rules_hash"], RULES_HASH)
        self.assertEqual(self.call("/api/replay/"+run["id"])[1]["run"]["layout"], run["layout"])
        self.assertEqual(self.server.calls, 1)
        self.assertNotIn(self.key, json.dumps(run))

    def test_replay_lists_runs_that_pass_todays_checks_without_calling_model(self):
        valid, invalid = self.generate(), self.generate("Return an invalid layout")
        older, outdated = self.generate(), self.generate()
        for run, change in ((older, None), (outdated, "countdown")):
            path = Path(self.temp.name)/"generations"/(run["id"]+".json")
            saved = json.loads(path.read_text(encoding="utf-8"))
            saved["rules_hash"] = "older-rules"
            if change:  # A countdown was allowed under older rules but fails today's checks.
                saved["layout"]["rising_lava"] = {"enabled": True, "speed": 6, "delay": 4, "max_height": 220}
                saved["layout"]["exit_y"] = 132
            path.write_text(json.dumps(saved), encoding="utf-8")
        listed = sorted(r["id"] for r in self.call("/api/replays")[1]["replays"])
        self.assertEqual(listed, sorted([valid["id"], older["id"]]))
        status, replay = self.call("/api/replay/"+valid["id"])
        self.assertEqual(status, 200)
        self.assertEqual(replay["check_errors"], [])
        self.assertEqual(replay["run"]["layout"], valid["layout"])
        self.assertEqual(self.call("/api/replay/"+invalid["id"])[0], 409)
        status, replay = self.call("/api/replay/"+outdated["id"])
        self.assertEqual(status, 200)
        self.assertTrue(replay["check_errors"])  # Re-checked and rejected, never repaired.
        self.assertEqual(self.call("/api/replay/not-an-id")[0], 404)
        self.assertEqual(self.server.calls, 4)

    def test_request_choices_are_kept_with_the_record(self):
        choices = {"platforms": 4, "lava": 1, "rising_lava": False, "moving_platforms": False,
                   "door": "high", "notes": "  Keep it short.  "}
        status, run = self.call("/api/generate", {"prompt": "Create a medium level with 4 platforms.",
                                                  "difficulty": "medium", "choices": choices})
        self.assertEqual(status, 200)
        self.assertEqual(run["choices"], dict(choices, notes="Keep it short."))
        bad = dict(choices, platforms=12)
        self.assertEqual(self.call("/api/generate", {"prompt": "Create a level.", "difficulty": "medium", "choices": bad})[0], 400)
        self.assertNotIn("choices", self.generate())

    def test_review_and_rating_are_saved_without_calling_model(self):
        run, invalid = self.generate(), self.generate("Return an invalid layout")
        calls = self.server.calls
        review = {"run_id": run["id"], "kind": "review", "decision": "rejected", "reason": "too_easy", "comment": "Flat."}
        self.assertEqual(self.call("/api/feedback", review)[0], 200)
        rating = {"run_id": run["id"], "kind": "rating", "difficulty": 2, "matched": "partly", "fair": "yes",
                  "completed": True, "deaths": 3, "comment": ""}
        self.assertEqual(self.call("/api/feedback", rating)[0], 200)
        saved = json.loads((Path(self.temp.name)/"generations"/(run["id"]+".json")).read_text(encoding="utf-8"))
        self.assertEqual([f["kind"] for f in saved["human_feedback"]], ["review", "rating"])
        self.assertEqual(saved["human_feedback"][1]["difficulty"], 2)
        self.assertEqual(self.call("/api/feedback", dict(review, reason="boring"))[0], 400)
        self.assertEqual(self.call("/api/feedback", dict(rating, difficulty=6))[0], 400)
        self.assertEqual(self.call("/api/feedback", dict(rating, run_id=invalid["id"]))[0], 409)
        self.assertEqual(self.call("/api/feedback", dict(rating, run_id="not-an-id"))[0], 404)
        self.assertEqual(self.server.calls, calls)

    def test_completed_play_is_saved_without_calling_model(self):
        run = self.generate()
        calls = self.server.calls
        play = {"run_id": run["id"], "kind": "play", "completed": True, "deaths": 2, "restarts": 1, "seconds": 14.27}
        self.assertEqual(self.call("/api/feedback", play)[0], 200)
        self.assertEqual(self.call("/api/feedback", dict(play, seconds=None))[0], 200)
        saved = json.loads((Path(self.temp.name)/"generations"/(run["id"]+".json")).read_text(encoding="utf-8"))
        self.assertEqual(saved["human_feedback"][0], dict(saved["human_feedback"][0], kind="play", seconds=14.3, deaths=2))
        self.assertIsNone(saved["human_feedback"][1]["seconds"])
        # Only a reached door counts; a level that was loaded but not finished is never recorded as completed.
        self.assertEqual(self.call("/api/feedback", dict(play, completed=False))[0], 400)
        self.assertEqual(self.call("/api/feedback", dict(play, deaths=-1))[0], 400)
        self.assertEqual(self.call("/api/feedback", dict(play, seconds="fast"))[0], 400)
        self.assertEqual(self.server.calls, calls)

    def test_run_list_includes_every_status_without_raw_payloads(self):
        valid, invalid = self.generate(), self.generate("Return an invalid layout")
        failed = self.generate("Force API failure for testing")
        calls = self.server.calls
        status, body = self.call("/api/runs")
        self.assertEqual(status, 200)
        runs = {r["id"]: r for r in body["runs"]}
        self.assertEqual({runs[valid["id"]]["status"], runs[invalid["id"]]["status"], runs[failed["id"]]["status"]},
                         {"valid", "invalid_output", "api_error"})
        self.assertTrue(runs[valid["id"]]["replayable"])
        self.assertEqual(runs[valid["id"]]["layout"], valid["layout"])
        self.assertIsNone(runs[invalid["id"]]["layout"])
        self.assertFalse(runs[invalid["id"]]["replayable"])
        self.assertTrue(runs[invalid["id"]]["validation_errors"])
        for run in runs.values():
            self.assertNotIn("request", run)
            self.assertNotIn("response", run)
            self.assertEqual(run["rules_hash"], RULES_HASH)
        self.assertEqual(self.server.calls, calls)

    def records(self):
        return [json.loads(p.read_text(encoding="utf-8")) for p in (Path(self.temp.name)/"generations").glob("*.json")]

    def test_invalid_output_and_api_failure_are_recorded(self):
        invalid = self.generate("Return an invalid layout")
        failed = self.generate("Force API failure for testing")
        self.assertEqual(invalid["status"], "invalid_output")
        self.assertEqual(failed["status"], "api_error")
        self.assertIn("original_layout", invalid)
        self.assertEqual(sorted(r["status"] for r in self.records()), ["api_error", "invalid_output"])
        self.assertEqual(self.call("/api/replays")[1]["replays"], [])

    def test_repeated_identical_outputs_remain_separate_generations(self):
        a, b = self.generate(), self.generate()
        self.assertNotEqual(a["id"], b["id"])
        self.assertEqual(a["layout_hash"], b["layout_hash"])
        self.assertEqual(len(self.records()), 2)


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
        store = self.server.key_stores["claude"]
        self.assertNotIn(key.encode(), store.path.read_bytes())
        restored = GameServer(("127.0.0.1", 0), log_directory=self.temp.name,
                              credential_directory=store.path.parent)
        try:
            self.assertEqual(restored.api_keys["claude"], key)
            self.assertEqual(restored.model, model)
            self.assertTrue(restored.key_saved["claude"])
        finally:
            restored.server_close()
        self.assertNotIn(key, json.dumps(self.call("/api/status")[1]))
        self.assertEqual(self.call("/api/forget-key", {})[0], 400)
        self.assertEqual(self.call("/api/forget-key", {"provider": "claude"})[0], 200)
        self.assertFalse(self.call("/api/status")[1]["configured"])
        self.assertFalse(store.path.exists())

    def test_native_claude_generation_and_configuration(self):
        status = self.call("/api/status")[1]
        self.assertEqual(status["provider"], "claude")
        self.assertEqual(self.call("/api/configure", {"key": "", "model": "llama-3-unknown"})[0], 400)
        self.assertEqual(self.call("/api/configure", {"key": "sk-openai-example-not-for-claude", "model": status["model"]})[0], 400)
        # A Claude key pasted in the OpenAI box is refused.
        self.assertEqual(self.call("/api/configure", {"provider": "openai", "key": "sk-ant-fixture-private-test-value",
                                                      "model": status["model"]})[0], 400)
        self.assertEqual(self.call("/api/configure", {"key": "sk-ant-fixture-private-test-value", "model": status["model"]})[0], 200)
        run = self.generate()
        self.assertEqual(run["provider"], "Claude")
        self.assertEqual(run["status"], "valid")
        self.assertEqual(run["layout"], BASELINE)
        self.assertEqual(run["response"]["stop_reason"], "end_turn")
        self.assertEqual(run["request"]["output_config"]["format"]["type"], "json_schema")
        self.assertNotIn("store", run["request"])
        self.assertNotIn(self.key, json.dumps(run))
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
        self.assertNotIn(self.key, json.dumps(run))
        self.assertNotIn("layout", run)
        self.server.transport = lambda payload, key: {
            "stop_reason": "max_tokens", "content": [{"type": "text", "text": json.dumps(BASELINE)}]}
        self.assertEqual(self.generate()["status"], "invalid_output")

    def test_model_switch_preserves_key_and_uses_selected_model(self):
        status = self.call("/api/status")[1]
        keys = dict(self.server.api_keys)
        self.assertEqual({m["provider"] for m in status["models"]}, {"claude", "openai", "gemini"})
        for choice in status["models"]:
            saved = self.call("/api/configure", {"key": "", "model": choice["id"]})[1]
            self.assertTrue(saved["configured"])
            self.assertEqual(self.server.api_keys, keys)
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


class GeminiTests(unittest.TestCase):
    provider = "gemini"
    setUp = ServerTests.setUp
    tearDown = ServerTests.tearDown
    call = ServerTests.call

    def test_gemini_key_is_separate_and_generation_uses_gemini_format(self):
        self.server.api_keys = dict.fromkeys(PROVIDERS, "")
        self.server.api_keys["claude"] = "sk-ant-fixture-private-test-value"
        before = self.server.calls
        missing = self.call("/api/generate", {"prompt": "Create two platforms", "difficulty": "easy",
                                              "model": "gemini-3.8-flash"})
        self.assertEqual(missing[0], 503)
        self.assertIn("Gemini", missing[1]["error"])
        self.assertEqual(self.server.calls, before)
        self.assertEqual(self.call("/api/configure", {"provider": "gemini", "key": "sk-ant-not-a-gemini-key-000",
                                                      "model": "gemini-3.8-flash"})[0], 400)
        key = "AIza" + "FixtureOnly" * 3
        saved = self.call("/api/configure", {"provider": "gemini", "key": key, "model": "gemini-3.8-flash"})[1]
        ready = {row["id"]: row["configured"] for row in saved["providers"]}
        self.assertEqual(ready, {"claude": True, "openai": False, "gemini": True})
        self.assertNotIn(key, json.dumps(saved))
        self.assertNotIn(key.encode(), self.server.key_stores["gemini"].path.read_bytes())
        self.assertFalse(self.server.key_stores["claude"].path.exists())
        for model in ("gemini-3.8-flash", "gemini-3.5-flash-lite"):
            run = self.call("/api/generate", {"prompt": PRESETS["medium"]["prompt"], "difficulty": "medium", "model": model})[1]
            self.assertEqual(run["status"], "valid")
            self.assertEqual(run["provider"], "Gemini")
            self.assertEqual(run["requested_model"], model)
            self.assertEqual(run["returned_model"], "fixture-only")
            self.assertEqual(run["usage"]["candidatesTokenCount"], 200)
            self.assertEqual(run["request"]["generationConfig"]["responseMimeType"], "application/json")
            self.assertIn("responseJsonSchema", run["request"]["generationConfig"])
            self.assertNotIn(key, json.dumps(run))
        # Newer Google keys start with "AQ." and are accepted too.
        newer = "AQ." + "FixtureOnly" * 3
        self.assertEqual(self.call("/api/configure", {"provider": "gemini", "key": newer, "model": "gemini-3.8-flash"})[0], 200)
        self.assertEqual(self.server.api_keys["gemini"], newer)
        # Forgetting the Gemini key leaves the Claude key alone.
        self.assertEqual(self.call("/api/forget-key", {"provider": "gemini"})[0], 200)
        self.assertEqual(self.server.api_keys["claude"], "sk-ant-fixture-private-test-value")
        self.assertEqual(self.server.api_keys["gemini"], "")

    def test_three_data_sets_are_labelled_and_checked(self):
        prompt = PRESETS["medium"]["prompt"]
        for data_set, model in (("gemini", "gemini-3.5-flash-lite"), ("gpt", "gpt-5.4-mini-2026-03-17"),
                                ("claude", "claude-haiku-4-5-20251001")):
            status, run = self.call("/api/generate", {"prompt": prompt, "difficulty": "medium", "model": model,
                                                      "data_set": data_set})
            self.assertEqual(status, 200)
            self.assertEqual(run["status"], "valid")
            self.assertEqual(run["data_set"], data_set)
        runs = self.call("/api/runs")[1]["runs"]
        self.assertEqual(sorted(run["data_set"] for run in runs), ["claude", "gemini", "gpt"])
        # A model from another company cannot be saved under a data set.
        before = self.server.calls
        wrong = self.call("/api/generate", {"prompt": prompt, "difficulty": "medium", "model": "claude-haiku-4-5-20251001",
                                            "data_set": "gemini"})
        self.assertEqual(wrong[0], 400)
        self.assertEqual(self.server.calls, before)

    def test_unfinished_gemini_reply_is_rejected(self):
        self.server.transport = lambda payload, key: {
            "candidates": [{"finishReason": "MAX_TOKENS", "content": {"parts": [{"text": json.dumps(BASELINE)}]}}]}
        run = self.call("/api/generate", {"prompt": "Create two platforms", "difficulty": "easy",
                                          "model": "gemini-3.8-flash"})[1]
        self.assertEqual(run["status"], "invalid_output")
        self.assertNotIn("layout", run)

    def test_native_transport_uses_header_key_and_redacts_errors(self):
        key = "AIza" + "FixtureOnly" * 3
        reply = {"candidates": []}
        with patch("providers.urlopen") as mocked:
            mocked.return_value.__enter__.return_value = io.StringIO(json.dumps(reply))
            self.assertEqual(request_gemini({"model": "gemini-3.8-flash", "contents": []}, key), reply)
            request = mocked.call_args.args[0]
            self.assertEqual(request.full_url,
                             "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent")
            self.assertEqual(request.get_header("X-goog-api-key"), key)
            self.assertNotIn(key, request.full_url)
            self.assertNotIn("model", json.loads(request.data))
        body = {"error": {"code": 429, "status": "RESOURCE_EXHAUSTED",
                          "message": "Quota exceeded for " + key + " and AQ.Other-Key_123"}}
        error = HTTPError("https://generativelanguage.googleapis.com", 429, "Quota", {}, io.BytesIO(json.dumps(body).encode()))
        detail = explain_http_error("gemini", error, key)
        self.assertEqual(detail["code"], "RESOURCE_EXHAUSTED")
        self.assertNotIn(key, json.dumps(detail))
        self.assertNotIn("AQ.Other", json.dumps(detail))


def serve_fixture():
    with tempfile.TemporaryDirectory(prefix="level-test-fixture-") as folder:
        server = GameServer(("127.0.0.1", 8872), transport=fixture_transport, log_directory=folder,
                            credential_directory=Path(folder)/"credentials")
        server.api_keys = dict.fromkeys(PROVIDERS, "sk-fixture-only-no-live-access")
        server.call_limit = 500  # Fixture calls are free; the browser checks make many of them.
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
