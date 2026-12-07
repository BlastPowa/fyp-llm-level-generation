"""Asking the model and reading its reply: the layout text, its checks, or a safe explanation of an HTTP error."""
import hashlib
import json
import re
from urllib.error import HTTPError, URLError
from checks import choice_checks, feature_checks
from providers import PROVIDERS
from validate import validate_layout

# Anything that looks like a Claude, OpenAI or Gemini key.
SECRET = r"(?:sk-|AIza|AQ\.)[a-zA-Z0-9._-]+"


def openai_text(response):
    if response.get("status") != "completed":
        raise ValueError("The response did not complete.")
    output = response.get("output")
    if not isinstance(output, list):
        raise ValueError("The provider response has no output list.")
    text = ""
    for item in output:
        if not isinstance(item, dict) or item.get("type") != "message":
            continue
        for part in item.get("content", []):
            if isinstance(part, dict) and part.get("type") == "output_text" and isinstance(part.get("text"), str):
                text += part["text"]
    return text


def gemini_text(response):
    candidates = response.get("candidates")
    if not isinstance(candidates, list) or not candidates or not isinstance(candidates[0], dict):
        raise ValueError("Gemini returned no content.")
    if candidates[0].get("finishReason") != "STOP":
        raise ValueError("Gemini did not finish the layout.")
    parts = (candidates[0].get("content") or {}).get("parts")
    if not isinstance(parts, list):
        raise ValueError("Gemini returned no content.")
    text = ""
    for part in parts:
        if isinstance(part, dict) and isinstance(part.get("text"), str) and not part.get("thought"):
            text += part["text"]
    return text


def claude_text(response):
    if response.get("stop_reason") != "end_turn":
        raise ValueError("Claude did not finish the layout.")
    content = response.get("content")
    if not isinstance(content, list):
        raise ValueError("Claude returned no content.")
    text = ""
    for part in content:
        if isinstance(part, dict) and part.get("type") == "text" and isinstance(part.get("text"), str):
            text += part["text"]
    return text


def text_for(provider, response):
    """The layout text in a finished reply."""
    if provider == "openai":
        return openai_text(response)
    if provider == "gemini":
        return gemini_text(response)
    return claude_text(response)


def explain_http_error(provider, error, key):
    """The provider's error code and message, with keys removed, plus advice on what to check."""
    code, message = "", ""
    try:
        detail = json.loads(error.read(8192)).get("error", {})
        if isinstance(detail, dict):
            code = str(detail.get("type") or detail.get("status") or detail.get("code") or "")[:100]
            message = str(detail.get("message") or "")[:500]
    except (ValueError, TypeError, AttributeError, OSError):
        pass
    message = re.sub(SECRET, "[redacted]", message.replace(key, "[redacted]"))
    code = re.sub(SECRET, "[redacted]", code.replace(key, "[redacted]"))
    words = (code + " " + message).lower()
    out_of_credit = False
    for term in ("credit", "billing", "insufficient_quota", "spend limit"):
        if term in words:
            out_of_credit = True
    if error.code == 402 or out_of_credit:
        advice = "Check or claim API credit in the provider console."
    elif error.code == 401:
        advice = "Check that the API key belongs to this provider."
    elif error.code == 429:
        advice = "Check rate and usage limits before retrying."
    elif error.code == 404:
        advice = "Check that your account has access to this model."
    else:
        advice = "Check the provider message and setup."
    summary = PROVIDERS[provider]["name"] + " HTTP " + str(error.code) + ". "
    if message:
        summary += message + " " + advice
    else:
        summary += advice
    return {"http_status": error.code, "code": code, "message": message, "error": summary}


def ask_model(record, provider, transport, key, choices):
    """Send the request and record the reply, its checks and its status."""
    try:
        response = transport(record["request"], key)
        record["response"] = response
        if not isinstance(response, dict):
            raise ValueError("The API returned an unsupported response.")
        record["returned_model"] = response.get("model") or response.get("modelVersion") or record["requested_model"]
        record["usage"] = response.get("usage") or response.get("usageMetadata")
        record["raw_text"] = text_for(provider, response)
        layout = json.loads(record["raw_text"])
        record["validation_errors"] = validate_layout(layout)
        record["original_layout"] = layout
        if record["validation_errors"]:
            record["status"] = "invalid_output"
        else:
            record["status"] = "valid"
            record["layout"] = layout
            record["layout_hash"] = hashlib.sha256(json.dumps(layout, sort_keys=True).encode()).hexdigest()
            record["feature_checks"] = feature_checks(layout, record["preset_id"])
            record["choice_checks"] = choice_checks(layout, choices)
    except HTTPError as error:
        record["status"] = "api_error"
        detail = explain_http_error(provider, error, key)
        record["error"] = detail.pop("error")
        record["provider_error"] = detail
    except (URLError, TimeoutError, OSError):
        record["status"] = "api_error"
        record["error"] = "The API request timed out or could not connect."
    except (ValueError, TypeError, KeyError):
        record["status"] = "invalid_output"
        record["validation_errors"] = ["The response was incomplete or did not match the level contract."]
