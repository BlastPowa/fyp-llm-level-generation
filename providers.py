"""Request adapters for Claude, OpenAI and Gemini. Keys are sent in headers and never enter generation records."""
import copy
import json
import re
from urllib.parse import quote
from urllib.request import Request, urlopen
from level_testing import RULES, SCHEMA, INSTRUCTIONS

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
    """The provider of a listed model id, or None. Only listed models can be used."""
    for provider, config in PROVIDERS.items():
        if any(choice["id"] == model for choice in config["models"]):
            return provider
    return None


def key_problem(provider, key):
    """Why a pasted key cannot belong to this provider, or an empty string."""
    config = PROVIDERS[provider]
    if not key.startswith(config["key_prefix"]) or len(key) < 20 or any(c.isspace() for c in key):
        return "Check the " + config["name"] + " API key format."
    if provider == "openai" and key.startswith("sk-ant-"):
        return "That is a Claude key. Paste it in the Claude box."
    return ""


def payload_for(provider, model, prompt, difficulty):
    """The request body: the same instructions, rules and schema for every provider."""
    user_input = json.dumps({"request": prompt, "difficulty": difficulty, "rules": RULES})
    if provider == "openai":
        return {"model": model, "store": False, "max_output_tokens": 1400,
                "reasoning": {"effort": "none"}, "instructions": INSTRUCTIONS,
                "input": user_input,
                "text": {"format": {"type": "json_schema", "name": "platform_level",
                                    "strict": True, "schema": SCHEMA}}}
    schema = described_schema()
    if provider == "gemini":
        # The model id goes in the URL; request_gemini takes it out of the body.
        # Thinking is left at the model's default, so the token cap is higher than Claude's.
        return {"model": model, "systemInstruction": {"parts": [{"text": INSTRUCTIONS}]},
                "contents": [{"role": "user", "parts": [{"text": user_input}]}],
                "generationConfig": {"maxOutputTokens": 8192, "responseMimeType": "application/json",
                                     "responseJsonSchema": schema}}
    return {"model": model, "max_tokens": 1400, "system": INSTRUCTIONS,
            "messages": [{"role": "user", "content": user_input}],
            "output_config": {"format": {"type": "json_schema", "schema": schema}}}


def described_schema():
    """SCHEMA for Claude and Gemini: they do not accept maxItems, so the caps and bounds are given as descriptions."""
    schema = copy.deepcopy(SCHEMA)
    for name, cap in (("platforms", 8), ("lava", 4)):
        schema["properties"][name].pop("maxItems", None)
        schema["properties"][name]["description"] = f"At most {cap} objects."
    fields = schema["properties"]["platforms"]["items"]["properties"]
    fields["x"]["description"] = "Centre x. Both edges must fit: 160 + width/2 <= x <= 800 - width/2."
    fields["y"]["description"] = "Centre y, NOT top edge. 110 + height/2 <= y <= 460 - height/2. Allow space to jump between steps."
    fields["width"]["description"] = "Integer width in pixels, 32 to 160."
    fields["height"]["description"] = "Integer thickness in pixels, 16 to 64."
    lava_fields = schema["properties"]["lava"]["items"]["properties"]
    lava_fields["x"]["description"] = "Centre x: 160 + width/2 <= x <= 800 - width/2."
    lava_fields["width"]["description"] = "Integer width in pixels, 24 to 110."
    return schema


def post_json(url, body, headers, timeout):
    request = Request(url, data=json.dumps(body).encode(), method="POST",
                      headers=headers | {"Content-Type": "application/json"})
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
    # The key goes in a header, never in the URL.
    return post_json("https://generativelanguage.googleapis.com/v1beta/models/" + quote(model) + ":generateContent",
                     body, {"x-goog-api-key": key}, 60)


TRANSPORTS = {"claude": request_claude, "openai": request_openai, "gemini": request_gemini}


def openai_text(response):
    if response.get("status") != "completed":
        raise ValueError("The response did not complete.")
    output = response.get("output")
    if not isinstance(output, list):
        raise ValueError("The provider response has no output list.")
    return "".join(part["text"] for item in output
                   if isinstance(item, dict) and item.get("type") == "message"
                   for part in item.get("content", [])
                   if isinstance(part, dict) and part.get("type") == "output_text" and isinstance(part.get("text"), str))


def gemini_text(response):
    candidates = response.get("candidates")
    if not isinstance(candidates, list) or not candidates or not isinstance(candidates[0], dict):
        raise ValueError("Gemini returned no content.")
    if candidates[0].get("finishReason") != "STOP":
        raise ValueError("Gemini did not finish the layout.")
    parts = (candidates[0].get("content") or {}).get("parts")
    if not isinstance(parts, list):
        raise ValueError("Gemini returned no content.")
    # Thought summaries are not part of the layout.
    return "".join(part["text"] for part in parts
                   if isinstance(part, dict) and isinstance(part.get("text"), str) and not part.get("thought"))


def claude_text(response):
    if response.get("stop_reason") != "end_turn":
        raise ValueError("Claude did not finish the layout.")
    content = response.get("content")
    if not isinstance(content, list):
        raise ValueError("Claude returned no content.")
    return "".join(part["text"] for part in content
                   if isinstance(part, dict) and part.get("type") == "text" and isinstance(part.get("text"), str))


def text_for(provider, response):
    """The layout text in a finished reply. An unfinished or empty reply raises ValueError."""
    return {"openai": openai_text, "gemini": gemini_text, "claude": claude_text}[provider](response)


def explain_http_error(provider, error, key):
    code, message = "", ""
    try:
        detail = json.loads(error.read(8192)).get("error", {})
        if isinstance(detail, dict):
            # Gemini sends a number in "code" and the name (e.g. RESOURCE_EXHAUSTED) in "status".
            code = str(detail.get("type") or detail.get("status") or detail.get("code") or "")[:100]
            message = str(detail.get("message") or "")[:500]
    except (ValueError, TypeError, AttributeError, OSError):
        pass
    # A provider can echo request text. Strip credentials before recording it.
    secret = r"(?:sk-|AIza|AQ\.)[a-zA-Z0-9._-]+"
    message = re.sub(secret, "[redacted]", message.replace(key, "[redacted]"))
    code = re.sub(secret, "[redacted]", code.replace(key, "[redacted]"))
    if error.code == 402 or any(term in (code + " " + message).lower()
                               for term in ("credit", "billing", "insufficient_quota", "spend limit")):
        advice = "Check or claim API credit in the provider console."
    elif error.code == 401:
        advice = "Check that the API key belongs to this provider."
    elif error.code == 429:
        advice = "Check rate and usage limits before retrying."
    elif error.code == 404:
        advice = "Check that your account has access to this model."
    else:
        advice = "Check the provider message and setup."
    return {"http_status": error.code, "code": code, "message": message,
            "error": f"{PROVIDERS[provider]['name']} HTTP {error.code}. {message or advice}" +
                     (f" {advice}" if message else "")}
