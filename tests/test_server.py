"""The local server: its status, actions and saved runs."""
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parent.parent / "server"))
from fixtures import ServerTestCase
from providers import PROVIDERS
from rules import RULES_HASH

class ServerApiTests(ServerTestCase):
    def test_connection_and_secret_redaction(self):
        self.assertTrue(self.call("/api/status")[1]["configured"])
        self.assertNotIn(self.key, json.dumps(self.call("/api/status")[1]))
        self.assertEqual(self.call("/api/configure", {"key": "", "model": PROVIDERS["openai"]["model"]})[0], 200)

    def test_missing_key_origin_and_request_limits(self):
        self.assertEqual(self.call("/api/configure", {}, origin="https://example.invalid")[0], 403)
        request = {"prompt": "Some platforms", "difficulty": "medium"}
        self.server.api_keys = dict.fromkeys(PROVIDERS, "")
        self.assertEqual(self.call("/api/generate", request)[0], 503)
        self.server.api_keys = dict.fromkeys(PROVIDERS, "fixture")
        self.server.calls = 20
        self.assertEqual(self.call("/api/generate", request)[0], 429)
        self.server.calls = 0
        self.server.inflight = True
        self.assertEqual(self.call("/api/generate", request)[0], 409)

    def test_valid_run_is_persisted_and_replay_does_not_call_model(self):
        run = self.generate()
        self.assertEqual(run["status"], "valid")
        self.assertEqual(run["rules_hash"], RULES_HASH)
        self.assertEqual(self.call("/api/replay/" + run["id"])[1]["run"]["layout"], run["layout"])
        self.assertEqual(self.server.calls, 1)
        self.assertNotIn(self.key, json.dumps(run))

    def test_request_choices_are_kept_with_the_record(self):
        choices = {"platforms": 4, "lava": 1, "rising_lava": False, "moving_platforms": False,
                   "door": "high", "notes": "  Keep it short.  "}
        status, run = self.call("/api/generate", {"prompt": "Create a medium level with 4 platforms.",
                                                  "difficulty": "medium", "choices": choices})
        self.assertEqual(status, 200)
        self.assertEqual(run["choices"], dict(choices, notes="Keep it short."))
        bad = dict(choices, platforms=12)
        request = {"prompt": "Create a level.", "difficulty": "medium", "choices": bad}
        self.assertEqual(self.call("/api/generate", request)[0], 400)
        self.assertNotIn("choices", self.generate())

    def test_invalid_output_and_api_failure_are_recorded(self):
        invalid = self.generate("Return an invalid layout")
        failed = self.generate("Force API failure for testing")
        self.assertEqual(invalid["status"], "invalid_output")
        self.assertEqual(failed["status"], "api_error")
        self.assertIn("original_layout", invalid)
        self.assertEqual(sorted(record["status"] for record in self.records()), ["api_error", "invalid_output"])
        self.assertEqual(self.call("/api/replays")[1]["replays"], [])

    def test_repeated_identical_outputs_remain_separate_generations(self):
        first, second = self.generate(), self.generate()
        self.assertNotEqual(first["id"], second["id"])
        self.assertEqual(first["layout_hash"], second["layout_hash"])
        self.assertEqual(len(self.records()), 2)


class SavedRunTests(ServerTestCase):
    def test_replay_lists_runs_that_pass_todays_checks_without_calling_model(self):
        valid, invalid = self.generate(), self.generate("Return an invalid layout")
        older, outdated = self.generate(), self.generate()
        for run, change in ((older, None), (outdated, "countdown")):
            path = Path(self.temp.name) / "generations" / (run["id"] + ".json")
            saved = self.saved(run["id"])
            saved["rules_hash"] = "older-rules"
            if change:  # A countdown was allowed under older rules but fails today's checks.
                saved["layout"]["rising_lava"] = {"enabled": True, "speed": 6, "delay": 4, "max_height": 220}
                saved["layout"]["exit_y"] = 132
            path.write_text(json.dumps(saved), encoding="utf-8")
        listed = sorted(row["id"] for row in self.call("/api/replays")[1]["replays"])
        self.assertEqual(listed, sorted([valid["id"], older["id"]]))
        status, replay = self.call("/api/replay/" + valid["id"])
        self.assertEqual(status, 200)
        self.assertEqual(replay["check_errors"], [])
        self.assertEqual(replay["run"]["layout"], valid["layout"])
        self.assertEqual(self.call("/api/replay/" + invalid["id"])[0], 409)
        status, replay = self.call("/api/replay/" + outdated["id"])
        self.assertEqual(status, 200)
        self.assertTrue(replay["check_errors"])  # Re-checked and rejected, never repaired.
        self.assertEqual(self.call("/api/replay/not-an-id")[0], 404)
        self.assertEqual(self.server.calls, 4)

    def test_run_list_includes_every_status_without_raw_payloads(self):
        valid, invalid = self.generate(), self.generate("Return an invalid layout")
        failed = self.generate("Force API failure for testing")
        calls = self.server.calls
        status, body = self.call("/api/runs")
        self.assertEqual(status, 200)
        runs = {run["id"]: run for run in body["runs"]}
        self.assertEqual({runs[valid["id"]]["status"], runs[invalid["id"]]["status"], runs[failed["id"]]["status"]},
                         {"valid", "invalid_output", "api_error"})
        self.assertTrue(runs[valid["id"]]["replayable"])
        self.assertEqual(runs[valid["id"]]["layout"], valid["layout"])
        self.assertIsNone(runs[invalid["id"]]["layout"])
        self.assertEqual(runs[invalid["id"]]["rejected_layout"], invalid["original_layout"])
        self.assertIsNone(runs[valid["id"]]["rejected_layout"])
        self.assertFalse(runs[invalid["id"]]["replayable"])
        self.assertTrue(runs[invalid["id"]]["validation_errors"])
        for run in runs.values():
            self.assertNotIn("request", run)
            self.assertNotIn("response", run)
            self.assertEqual(run["rules_hash"], RULES_HASH)
        self.assertEqual(self.server.calls, calls)

    def test_review_and_rating_are_saved_without_calling_model(self):
        run, invalid = self.generate(), self.generate("Return an invalid layout")
        calls = self.server.calls
        review = {"run_id": run["id"], "kind": "review", "decision": "rejected", "reason": "too_easy", "comment": "Flat."}
        self.assertEqual(self.call("/api/feedback", review)[0], 200)
        rating = {"run_id": run["id"], "kind": "rating", "difficulty": 2, "matched": "partly", "fair": "yes",
                  "completed": True, "deaths": 3, "comment": ""}
        self.assertEqual(self.call("/api/feedback", rating)[0], 200)
        saved = self.saved(run["id"])
        self.assertEqual([entry["kind"] for entry in saved["human_feedback"]], ["review", "rating"])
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
        saved = self.saved(run["id"])
        first = saved["human_feedback"][0]
        self.assertEqual(first, dict(first, kind="play", seconds=14.3, deaths=2))
        self.assertIsNone(saved["human_feedback"][1]["seconds"])
        # Only a reached door counts; a level that was loaded but not finished is never recorded as completed.
        self.assertEqual(self.call("/api/feedback", dict(play, completed=False))[0], 400)
        self.assertEqual(self.call("/api/feedback", dict(play, deaths=-1))[0], 400)
        self.assertEqual(self.call("/api/feedback", dict(play, seconds="fast"))[0], 400)
        self.assertEqual(self.server.calls, calls)


if __name__ == "__main__":
    unittest.main()
