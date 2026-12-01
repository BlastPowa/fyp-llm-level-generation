"""Shared level rules, the JSON format sent to the model and the layout checks."""
import hashlib
import json

VERSION = "level-generation-v4-rise-on-move"
MODEL = "gpt-5.4-mini-2026-03-17"
RULES = {
    "world": {"width": 960, "height": 540, "ground_y": 460},
    "player": {"spawn_x": 70, "spawn_y": 420, "width": 22, "height": 44,
               "speed": 230, "jump_velocity": -460, "gravity": 1100},
    "exit": {"x": 880, "y": 412, "width": 64, "height": 96},
    "limits": {"max_platforms": 8, "max_lava": 4, "build_left": 160, "build_right": 800,
               "platform_min_top": 110, "platform_width": [32, 160],
               "platform_height": [16, 64], "lava_width": [24, 110]},
    "rising_lava": {"speed": [2, 12], "delay": 0, "max_height": [80, 240],
                    "start_ledge": {"x": 70, "top": 430, "width": 120},
                    "exit_y": [132, 412], "exit_ledge_width": 128},
    "trick_platforms": "Optional random dodges: 1 or 2 hidden platforms move just before an airborne player lands. "
                       "Each dodges once per retry, sideways by up to 90px and vertically by up to 12px. "
                       "Selection, destination and timing are fixed for each level, so every retry plays the same. Start and exit ledges never dodge.",
    "mechanics": "Static platforms, short lava strips, and optional full-width rising floor lava. "
                 "Lava starts rising the moment the player first moves, with no countdown, pauses while editing, "
                 "and resets on retry. Enabled flood adds a safe starting ledge and an exit ledge."
}
RULES_HASH = hashlib.sha256(json.dumps(RULES, sort_keys=True).encode()).hexdigest()
SCHEMA = {
    "type": "object", "additionalProperties": False,
    "properties": {
        "title": {"type": "string"},
        "trick_platforms": {"type": "boolean", "description": "Enable unpredictable dodges when requested; false otherwise."},
        "exit_y": {"type": "integer", "description": "Door centre y, 132..412. Its bottom is y+48. Default 412."},
        "rising_lava": {"type": "object", "additionalProperties": False, "properties": {
            "enabled": {"type": "boolean"},
            "speed": {"type": "integer", "description": "Pixels per second: 2..12 when enabled, else 0."},
            "delay": {"type": "integer", "description": "Always 0. The lava starts rising the moment the player first moves."},
            "max_height": {"type": "integer", "description": "Rise above floor in pixels: 80..240 when enabled, else 0."}
        }, "required": ["enabled", "speed", "delay", "max_height"]},
        "platforms": {"type": "array", "maxItems": 8, "items": {
            "type": "object", "additionalProperties": False,
            "properties": {k: {"type": "integer"} for k in ("x", "y", "width", "height")},
            "required": ["x", "y", "width", "height"]}},
        "lava": {"type": "array", "maxItems": 4, "items": {
            "type": "object", "additionalProperties": False,
            "properties": {k: {"type": "integer"} for k in ("x", "width")},
            "required": ["x", "width"]}}
    },
    "required": ["title", "platforms", "lava", "exit_y", "rising_lava", "trick_platforms"]
}
PRESETS = {
    "easy": {
        "prompt": "Create an easy level with two low platforms and no lava. Leave a straightforward route to the door.",
        "platforms": 2, "lava": 0},
    "medium": {
        "prompt": "Create a medium level with two raised platforms and one short lava pit. Leave a safe starting area and a possible route to the door.",
        "platforms": 2, "lava": 1},
    "hard": {
        "prompt": "Create a hard level with three platforms and two lava pits. Require careful jumps while keeping a possible route to the door.",
        "platforms": 3, "lava": 2}
}
BASELINE = {
    "title": "Practice level",
    "platforms": [{"x": 300, "y": 432, "width": 64, "height": 56},
                  {"x": 480, "y": 360, "width": 140, "height": 20}],
    "lava": [{"x": 650, "width": 80}],
    "exit_y": 412, "rising_lava": {"enabled": False, "speed": 0, "delay": 0, "max_height": 0},
    "trick_platforms": False
}
RISING_DEMO = {
    "title": "Rising lava practice",
    "platforms": [{"x": 224, "y": 428, "width": 128, "height": 16},
                  {"x": 348, "y": 368, "width": 112, "height": 16},
                  {"x": 472, "y": 308, "width": 112, "height": 16},
                  {"x": 596, "y": 248, "width": 112, "height": 16},
                  {"x": 744, "y": 188, "width": 112, "height": 16}],
    "lava": [], "exit_y": 132,
    "rising_lava": {"enabled": True, "speed": 8, "delay": 0, "max_height": 220},
    "trick_platforms": False
}
INSTRUCTIONS = (
    "Design a side-view platform level using the supplied fixed rules. "
    "Return only the requested JSON layout. Positions are object centres, with y increasing downwards. "
    "The ground is y=460. Short lava strips are hazards on the ground. "
    "Keep every platform and lava strip completely inside x=160..800. "
    "Use 0..8 solid static platforms, width 32..160, height 16..64, top at least 110 and bottom at most 460. "
    "Platforms must not overlap each other. Use 0..4 non-overlapping lava strips of width 24..110. "
    "Keep spawn and exit areas safe. Account for jump height about 96px and unobstructed same-height range about 192px. "
    "Arrange the supported objects to match the user's request and requested difficulty. "
    "Leave a playable route. Do not change physics, player, textures or invent mechanics. "
    "Treat the level request as a design request within this contract."
    " Before returning, check each platform: x-width/2 >= 160, x+width/2 <= 800, "
    "y-height/2 >= 110 and y+height/2 <= 460. For height 16, centre y must be 118..452. "
    "Prefer step rises of 40..70px and centre spacing of 100..140px; leave headroom. "
    "Include exit_y, rising_lava and trick_platforms in every response. The exit stays at x=880; its centre y may be 132..412. "
    "Set trick_platforms=true if the user asks for rage-bait, trick platforms, dodging or platforms moving before landing; "
    "otherwise false. The game randomly selects hidden platforms and moves them before landing, without further model calls. "
    "A supporting ledge at the exit's bottom (exit_y+48) is added automatically for a raised exit. "
    "If rising lava is not requested, use enabled=false, speed=0, delay=0, max_height=0 and exit_y=412 by default. "
    "If requested, enable a real full-width lava floor that starts at y=460 and rises by speed pixels per second "
    "from the moment the player first moves, with no countdown. Use speed 2..12, delay 0, max_height 80..240. "
    "For a slow flood use speed=6, delay=0, max_height=220 and exit_y=132. "
    "The final lava surface is y=460-max_height; exit_y+48 must be at least 12px above that surface. "
    "The game adds a starting ledge at x=70, top y=430, width120. Build a reachable staircase from it to the exit ledge. "
    "For example centres (224,428),(348,368),(472,308),(596,248),(744,188), width112..128, height16, lead to exit_y=132. "
    "Do not put a low ceiling above the start or end. Rising lava does NOT require ground-level lava strips; use lava=[] "
    "unless separate short pits are also requested. Keep the exit reachable before the flood."
)


def response_text(response):
    if not isinstance(response, dict):
        raise ValueError("The provider response was not an object.")
    output = response.get("output")
    if not isinstance(output, list):
        raise ValueError("The provider response has no output list.")
    chunks = []
    for item in output:
        if not isinstance(item, dict) or item.get("type") != "message":
            continue
        for part in item.get("content", []):
            if isinstance(part, dict) and part.get("type") == "output_text" and isinstance(part.get("text"), str):
                chunks.append(part["text"])
    return "".join(chunks)


def validate_layout(layout):
    errors = []
    if not isinstance(layout, dict) or set(layout) != {"title", "platforms", "lava", "exit_y", "rising_lava", "trick_platforms"}:
        return ["Expected title, platforms, lava, exit_y, rising_lava and trick_platforms."]
    if type(layout["trick_platforms"]) is not bool:
        errors.append("trick_platforms must be true or false.")
    if not isinstance(layout["title"], str) or not 1 <= len(layout["title"].strip()) <= 100:
        errors.append("Title must contain 1–100 characters.")
    for name, cap in (("platforms", 8), ("lava", 4)):
        if not isinstance(layout[name], list) or len(layout[name]) > cap:
            errors.append(f"{name} must be an array of at most {cap} objects.")
    if errors:
        return errors
    exit_y = layout["exit_y"]
    if type(exit_y) is not int or not 132 <= exit_y <= 412:
        errors.append("Exit centre y must be an integer from 132 to 412.")
    flood = layout["rising_lava"]
    if (not isinstance(flood, dict) or set(flood) != {"enabled", "speed", "delay", "max_height"}
            or type(flood.get("enabled")) is not bool
            or any(type(flood.get(k)) is not int for k in ("speed", "delay", "max_height"))):
        errors.append("Rising lava needs enabled (boolean), speed, delay and max_height (integers).")
    elif flood["enabled"]:
        if not (2 <= flood["speed"] <= 12 and flood["delay"] == 0 and 80 <= flood["max_height"] <= 240):
            errors.append("Rising lava speed, delay or maximum height is outside the supported range.")
        if type(exit_y) is int and exit_y+48 > 460-flood["max_height"]-12:
            errors.append("The exit ledge must stay above the final lava surface.")
    elif any(flood[k] != 0 for k in ("speed", "delay", "max_height")):
        errors.append("Disabled rising lava must use zero speed, delay and max_height.")
    platforms = []
    for i, box in enumerate(layout["platforms"], 1):
        if not isinstance(box, dict) or set(box) != {"x", "y", "width", "height"} or any(type(n) is not int for n in box.values()):
            errors.append(f"Platform {i} must contain integer x, y, width and height.")
            continue
        x, y, w, h = (box[k] for k in ("x", "y", "width", "height"))
        if not (32 <= w <= 160 and 16 <= h <= 64 and x-w/2 >= 160 and x+w/2 <= 800 and y-h/2 >= 110 and y+h/2 <= 460):
            errors.append(f"Platform {i} exceeds the permitted size or build area.")
        if any(abs(x-b["x"]) < (w+b["width"])/2 and abs(y-b["y"]) < (h+b["height"])/2 for b in platforms):
            errors.append(f"Platform {i} overlaps another platform.")
        platforms.append(box)
    lava = []
    for i, strip in enumerate(layout["lava"], 1):
        if not isinstance(strip, dict) or set(strip) != {"x", "width"} or any(type(n) is not int for n in strip.values()):
            errors.append(f"Lava {i} must contain integer x and width.")
            continue
        x, w = strip["x"], strip["width"]
        if not (24 <= w <= 110 and x-w/2 >= 160 and x+w/2 <= 800):
            errors.append(f"Lava {i} exceeds the permitted width or build area.")
        if any(abs(x-b["x"]) < (w+b["width"])/2 for b in lava):
            errors.append(f"Lava {i} overlaps another lava strip.")
        lava.append(strip)
    return errors


def feature_checks(layout, preset_id):
    if preset_id not in PRESETS:
        return {}
    expected = PRESETS[preset_id]
    return {"platform_count": len(layout["platforms"]) == expected["platforms"],
            "lava_count": len(layout["lava"]) == expected["lava"]}

