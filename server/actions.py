"""The four things the page can ask the server to do: save a key, forget a key, generate a level, save feedback."""
import time
from uuid import uuid4
from checks import clean_choices, clean_feedback
from prompt import payload_for
from providers import PROVIDERS, TRANSPORTS, provider_for, key_problem
from records import read_json, record_path, timestamp, write_json
from replies import ask_model
from rules import VERSION, RULES, RULES_HASH, PRESETS

# The three data sets, run in this order: Gemini as the baseline, then GPT, then Claude.
DATA_SETS = {"gemini": "gemini", "gpt": "openai", "claude": "claude"}


def configure(server, body):
    """Save a key for one provider and/or remember the chosen model."""
    key = body.get("key", "")
    model = body.get("model", "")
    if not isinstance(key, str) or not isinstance(model, str) or not provider_for(model):
        raise ValueError("Choose a supported model.")
    provider = body.get("provider") or provider_for(model)
    if provider not in PROVIDERS:
        raise ValueError("Choose Claude, OpenAI or Gemini.")
    key = key.strip()
    if key and key_problem(provider, key):
        raise ValueError(key_problem(provider, key))
    with server.lock:
        if server.inflight:
            return 409, {"error": "Wait for the current generation."}
        if key:
            server.api_keys[provider] = key
        server.model = model
        if server.api_keys[provider]:
            saved_model = model if provider_for(model) == provider else PROVIDERS[provider]["model"]
            try:
                server.key_stores[provider].save(server.api_keys[provider], saved_model)
                server.key_saved[provider] = True
                server.storage_errors[provider] = ""
            except OSError:
                server.key_saved[provider] = False
                server.storage_errors[provider] = "Key works for this session, but the encrypted copy could not be saved."
        return 200, server.connection()


def forget_key(server, body):
    """Delete one provider's saved key and stop using it."""
    provider = body.get("provider")
    if provider not in PROVIDERS:
        raise ValueError("Choose Claude, OpenAI or Gemini.")
    with server.lock:
        if server.inflight:
            return 409, {"error": "Wait for the current generation."}
        server.key_stores[provider].clear()
        server.api_keys[provider] = ""
        server.key_saved[provider] = False
        server.storage_errors[provider] = ""
        return 200, server.connection()


def generate(server, body):
    """Ask the chosen model for a level."""
    prompt = body.get("prompt")
    difficulty = body.get("difficulty")
    model = body.get("model", server.model)
    provider = provider_for(model)
    if not provider:
        raise ValueError("Choose a supported model.")
    if not isinstance(prompt, str) or not 5 <= len(prompt.strip()) <= 1500:
        raise ValueError("Enter a level request of 5–1500 characters.")
    if difficulty not in PRESETS:
        raise ValueError("Select easy, medium or hard.")
    prompt = prompt.strip()
    choices = clean_choices(body.get("choices"))
    data_set = body.get("data_set")
    if data_set is not None and DATA_SETS.get(data_set) != provider:
        raise ValueError("The data set does not match the model's company.")
    with server.lock:
        if not server.api_keys.get(provider):
            return 503, {"error": "Add your " + PROVIDERS[provider]["name"] + " API key in Settings."}
        if server.inflight:
            return 409, {"error": "A generation is already running."}
        if server.calls >= server.call_limit:
            return 429, {"error": f"The {server.call_limit}-generation server limit is reached."}
        key = server.api_keys[provider]
        server.inflight = True
    preset_id = difficulty if prompt == PRESETS[difficulty]["prompt"] else "custom"
    record = {"id": str(uuid4()), "version": VERSION, "created_at": timestamp(),
              "provider": PROVIDERS[provider]["name"], "requested_model": model, "prompt": prompt,
              "difficulty": difficulty, "preset_id": preset_id,
              "rules": RULES, "rules_hash": RULES_HASH, "status": "pending", "validation_errors": []}
    if choices is not None:
        record["choices"] = choices
    if data_set is not None:
        record["data_set"] = data_set
    record["request"] = payload_for(provider, model, prompt, difficulty)
    path = record_path(server.log_directory, record["id"])
    transport = server.transport or TRANSPORTS[provider]
    started = time.monotonic()
    try:
        write_json(path, record)
        with server.lock:
            server.calls += 1
        ask_model(record, provider, transport, key, choices)
        record["latency_ms"] = round((time.monotonic()-started)*1000)
        write_json(path, record)
    finally:
        with server.lock:
            server.inflight = False
    return 200, record


def save_feedback(server, body):
    """Store a review, rating or completed play with the generation record it is about."""
    entry = clean_feedback(body)
    path = record_path(server.log_directory, body.get("run_id"))
    with server.lock:
        if not path or not path.exists():
            return 404, {"error": "Unknown level."}
        record = read_json(path)
        if record.get("status") != "valid":
            return 409, {"error": "Only built levels can be reviewed, rated or completed."}
        entry["at"] = timestamp()
        record.setdefault("human_feedback", []).append(entry)
        write_json(path, record)
    return 200, {"saved": entry}
