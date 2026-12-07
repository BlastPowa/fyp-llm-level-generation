"""Saved generation records: one JSON file per model call, in the generations folder of the runs folder."""
import json
import os
import re
import time
from uuid import uuid4
from validate import validate_layout

ID_PATTERN = re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")
# What the comparison screen gets from each record.
RUN_FIELDS = ("id", "created_at", "provider", "requested_model", "returned_model", "status", "prompt", "difficulty",
              "version", "rules_hash", "latency_ms", "usage", "validation_errors", "choices", "human_feedback", "data_set")


def timestamp():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + "." + str(uuid4()) + ".tmp")
    try:
        temporary.write_text(json.dumps(value, indent=2, ensure_ascii=False), encoding="utf-8")
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def record_path(folder, run_id):
    """The file of a saved generation, or None if run_id is not a generation id."""
    if isinstance(run_id, str) and ID_PATTERN.fullmatch(run_id):
        return folder / "generations" / (run_id + ".json")
    return None


def all_records(folder):
    """Every saved generation, newest first."""
    records = []
    for path in (folder / "generations").glob("*.json"):
        records.append(read_json(path))
    records.sort(key=lambda record: record["created_at"], reverse=True)
    return records


def built_layout(record):
    """The layout of a valid reply, or None."""
    if record.get("status") == "valid" and isinstance(record.get("layout"), dict):
        return record["layout"]
    return None


def replay_rows(folder):
    """Saved valid replies whose layout still passes today's checks."""
    rows = []
    for record in all_records(folder):
        layout = built_layout(record)
        if layout is None or validate_layout(layout):
            continue
        rows.append({"id": record["id"], "created_at": record["created_at"],
                     "model": record.get("returned_model") or record["requested_model"],
                     "title": layout.get("title", ""), "prompt": record.get("prompt", "")})
    return rows


def run_rows(folder):
    """Every saved generation, including rejected replies and API errors, for the comparison screen."""
    rows = []
    for record in all_records(folder):
        row = {}
        for field in RUN_FIELDS:
            row[field] = record.get(field)
        layout = built_layout(record)
        rejected = None
        if record.get("status") == "invalid_output" and isinstance(record.get("original_layout"), dict):
            rejected = record["original_layout"]
        row["layout"] = layout
        row["rejected_layout"] = rejected
        row["replayable"] = layout is not None and not validate_layout(layout)
        rows.append(row)
    return rows
