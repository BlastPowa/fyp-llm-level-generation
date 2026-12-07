"""Checks on what the page sends (request form choices and feedback) and on whether a reply gave what was asked."""
from rules import PRESETS

REVIEW_REASONS = ("door_unreachable", "too_easy", "too_hard", "missing_requested", "other")
CHOICE_FIELDS = {"platforms", "lava", "rising_lava", "moving_platforms", "door", "notes"}


def clean_choices(choices):
    """The options the user picked in the request form, kept with the record."""
    if choices is None:
        return None
    if not isinstance(choices, dict):
        raise ValueError("Request choices are incomplete.")
    if set(choices) - {"reacting_platforms"} != CHOICE_FIELDS or type(choices.get("reacting_platforms", False)) is not bool:
        raise ValueError("Request choices are incomplete.")
    platforms = choices["platforms"]
    lava = choices["lava"]
    if platforms is not None and (type(platforms) is not int or not 1 <= platforms <= 8):
        raise ValueError("Choose 1–8 platforms, or let the model choose.")
    if lava is not None and (type(lava) is not int or not 0 <= lava <= 4):
        raise ValueError("Choose 0–4 lava pits, or let the model choose.")
    if type(choices["rising_lava"]) is not bool or type(choices["moving_platforms"]) is not bool:
        raise ValueError("Rising lava and moving platforms must be on or off.")
    if choices["door"] not in ("normal", "high") or not isinstance(choices["notes"], str) or len(choices["notes"]) > 600:
        raise ValueError("Check the door height and notes.")
    cleaned = dict(choices)
    cleaned["notes"] = choices["notes"].strip()
    return cleaned


def choice_checks(layout, choices):
    """Whether a valid reply gave what the user picked in the request form."""
    if not choices:
        return {}
    moving = 0
    reacting = 0
    for box in layout["platforms"]:
        if box["move"]["axis"] != "none":
            moving += 1
        if box.get("react", "none") != "none":
            reacting += 1
    checks = {}
    if choices["platforms"] is not None:
        checks["platforms"] = len(layout["platforms"]) == choices["platforms"]
    if choices["lava"] is not None:
        checks["lava_pits"] = len(layout["lava"]) == choices["lava"]
    checks["rising_lava"] = layout["rising_lava"]["enabled"] == choices["rising_lava"]
    checks["moving_platforms"] = (moving > 0) == choices["moving_platforms"]
    checks["reacting_platforms"] = (reacting > 0) == choices.get("reacting_platforms", False)
    checks["door"] = (layout["exit_y"] < 412) == (choices["door"] == "high")
    return checks


def feature_checks(layout, preset_id):
    """Whether a reply to a preset request has the preset's platform and lava counts."""
    if preset_id not in PRESETS:
        return {}
    expected = PRESETS[preset_id]
    return {"platform_count": len(layout["platforms"]) == expected["platforms"],
            "lava_count": len(layout["lava"]) == expected["lava"]}


def is_count(value):
    return type(value) is int and 0 <= value <= 999


def clean_feedback(body):
    """The feedback entry to save, built from the request body."""
    comment = body.get("comment", "")
    if not isinstance(comment, str) or len(comment) > 300:
        raise ValueError("Keep the comment under 300 characters.")
    kind = body.get("kind")
    if kind == "review":
        return clean_review(body, comment.strip())
    if kind == "rating":
        return clean_rating(body, comment.strip())
    if kind == "play":
        return clean_play(body)
    raise ValueError("Unknown feedback type.")


def clean_review(body, comment):
    """Accepted or rejected, before playing."""
    decision = body.get("decision")
    reason = body.get("reason", "")
    if decision not in ("accepted", "rejected"):
        raise ValueError("Accept or reject the level.")
    if decision == "rejected" and reason not in REVIEW_REASONS:
        raise ValueError("Pick a reason for rejecting the level.")
    if decision != "rejected":
        reason = ""
    return {"kind": "review", "decision": decision, "reason": reason, "comment": comment}


def clean_rating(body, comment):
    """The player's ratings after playing."""
    difficulty = body.get("difficulty")
    if type(difficulty) is not int or not 1 <= difficulty <= 5:
        raise ValueError("Rate the difficulty from 1 to 5.")
    if body.get("matched") not in ("yes", "partly", "no") or body.get("fair") not in ("yes", "no"):
        raise ValueError("Answer whether the level matched the request and was fair.")
    if type(body.get("completed")) is not bool or not is_count(body.get("deaths")):
        raise ValueError("Completion and deaths are missing.")
    return {"kind": "rating", "difficulty": difficulty, "matched": body["matched"], "fair": body["fair"],
            "completed": body["completed"], "deaths": body["deaths"], "comment": comment}


def clean_play(body):
    """Sent by the game when the door is reached."""
    if body.get("completed") is not True:
        raise ValueError("Only a reached door is recorded as a completed play.")
    if not is_count(body.get("deaths")) or not is_count(body.get("restarts")):
        raise ValueError("Deaths and restarts are missing.")
    seconds = body.get("seconds")
    if seconds is not None and (type(seconds) not in (int, float) or not 0 <= seconds <= 36000):
        raise ValueError("Play time is out of range.")
    if seconds is not None:
        seconds = round(float(seconds), 1)
    return {"kind": "play", "completed": True, "deaths": body["deaths"], "restarts": body["restarts"],
            "seconds": seconds}
