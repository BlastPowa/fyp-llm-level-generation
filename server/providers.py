"""The three model providers (Claude, OpenAI, Gemini): their models, key formats and how to send them a request."""
import json
import re
from urllib.parse import quote
from urllib.request import Request, urlopen

PROVIDERS = {
    "claude": {"name": "Claude", "model": "claude-haiku-4-5-20251001",
               "key_env": "ANTHROPIC_API_KEY", "model_env": "ANTHROPIC_MODEL",
               "key_prefix": "sk-ant-", "key_hint": "sk-ant-…",
               "models": [{"id": "claude-haiku-4-5-20251001", "label": "Claude Haiku 4.5"},
                          {"id": "claude-sonnet-4-6", "label": "Claude Sonnet 4.6"},
                          {"id": "claude-opus-4-6", "label": "Claude Opus 4.6"}]},
    "openai": {"name": "OpenAI", "model": "gpt-5.4-mini-2026-03-17",
               "key_env": "OPENAI_API_KEY", "model_env": "OPENAI_MODEL",
               "key_prefix": "sk-", "key_hint": "sk-…",
               "models": [{"id": "gpt-5.4-mini-2026-03-17", "label": "GPT-5.4 mini"}]},
    "gemini": {"name": "Gemini", "model": "gemini-3.8-flash",
               "key_env": "GEMINI_API_KEY", "model_env": "GEMINI_MODEL",
               "key_prefix": ("AIza", "AQ."), "key_hint": "AIza… or AQ.…",
               "models": [{"id": "gemini-3.8-flash", "label": "Gemini 3.8 Flash"},
                          {"id": "gemini-3.5-flash-lite", "label": "Gemini 3.5 Flash-Lite"}]},
}


def provider_for(model):
    """The provider of a listed model id, or None."""
    for provider, config in PROVIDERS.items():
        for choice in config["models"]:
            if choice["id"] == model:
                return provider
    return None


def key_problem(provider, key):
    """Why a pasted key cannot belong to this provider, or an empty string."""
    config = PROVIDERS[provider]
    has_space = any(character.isspace() for character in key)
    if not key.startswith(config["key_prefix"]) or len(key) < 20 or has_space:
        return "Check the " + config["name"] + " API key format."
    if provider == "openai" and key.startswith("sk-ant-"):
        return "That is a Claude key. Paste it in the Claude box."
    return ""


def post_json(url, body, headers, timeout):
    """POST a JSON body and return the JSON reply."""
    headers = dict(headers)
    headers["Content-Type"] = "application/json"
    request = Request(url, data=json.dumps(body).encode(), method="POST", headers=headers)
    with urlopen(request, timeout=timeout) as response:
        return json.load(response)


def request_claude(payload, key):
    return post_json("https://api.anthropic.com/v1/messages", payload,
                     {"x-api-key": key, "anthropic-version": "2023-06-01"}, 35)


def request_openai(payload, key):
    return post_json("https://api.openai.com/v1/responses", payload, {"Authorization": "Bearer " + key}, 35)


def request_gemini(payload, key):
    body = dict(payload)
    model = body.pop("model")
    if not re.fullmatch(r"gemini-[a-zA-Z0-9._-]{1,90}", model):
        raise ValueError("Unsupported Gemini model.")
    url = "https://generativelanguage.googleapis.com/v1beta/models/" + quote(model) + ":generateContent"
    return post_json(url, body, {"x-goog-api-key": key}, 60)


# Which function sends a request to each provider.
TRANSPORTS = {"claude": request_claude, "openai": request_openai, "gemini": request_gemini}
