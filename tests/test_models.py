"""Claude and Gemini: keys, request formats, the three data sets and error redaction."""
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).parent.parent / "server"))
from app import GameServer
from fixtures import BASELINE, ServerTestCase
from providers import PROVIDERS, request_claude, request_gemini
from replies import explain_http_error
from rules import PRESETS

class ClaudeTests(ServerTestCase):
    provider = "claude"

    def test_key_is_encrypted_restored_and_forgotten(self):
        key = "sk-ant-fixture-persistence-value"
        model = "claude-sonnet-4-6"
        saved = self.call("/api/configure", {"key": key, "model": model})[1]
        self.assertTrue(saved["key_saved"])
        store = self.server.key_stores["claude"]
        self.assertNotIn(key.encode(), store.path.read_bytes())
        restored = GameServer(("127.0.0.1", 0), log_directory=self.temp.name, credential_directory=store.path.parent)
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
        self.assertEqual(self.call("/api/configure", {"key": "sk-openai-example-not-for-claude",
                                                      "model": status["model"]})[0], 400)
        # A Claude key pasted in the OpenAI box is refused.
        self.assertEqual(self.call("/api/configure", {"provider": "openai", "key": "sk-ant-fixture-private-test-value",
                                                      "model": status["model"]})[0], 400)
        self.assertEqual(self.call("/api/configure", {"key": "sk-ant-fixture-private-test-value",
                                                      "model": status["model"]})[0], 200)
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
        self.assertEqual({model["provider"] for model in status["models"]}, {"claude", "openai", "gemini"})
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
        run = self.call("/api/generate", {"prompt": "Create two platforms", "difficulty": "easy", "model": submitted})[1]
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


class GeminiTests(ServerTestCase):
    provider = "gemini"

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
            request = {"prompt": PRESETS["medium"]["prompt"], "difficulty": "medium", "model": model}
            run = self.call("/api/generate", request)[1]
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
        request = {"provider": "gemini", "key": newer, "model": "gemini-3.8-flash"}
        self.assertEqual(self.call("/api/configure", request)[0], 200)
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
        error = HTTPError("https://generativelanguage.googleapis.com", 429, "Quota", {},
                          io.BytesIO(json.dumps(body).encode()))
        detail = explain_http_error("gemini", error, key)
        self.assertEqual(detail["code"], "RESOURCE_EXHAUSTED")
        self.assertNotIn(key, json.dumps(detail))
        self.assertNotIn("AQ.Other", json.dumps(detail))


if __name__ == "__main__":
    unittest.main()
