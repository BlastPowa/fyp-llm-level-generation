"""Shared level rules, the JSON format sent to the model and the layout checks."""
import hashlib
import json

VERSION = "level-generation-v6-reacting-platforms"
MODEL = "gpt-5.4-mini-2026-03-17"
RULES = {
    "world": {"width": 960, "height": 540, "ground_y": 460},
    "player": {"spawn_x": 70, "spawn_y": 420, "width": 22, "height": 44,
               "speed": 230, "jump_velocity": -460, "gravity": 1100},
    "exit": {"x": 880, "y": 412, "width": 64, "height": 96},
    "limits": {"max_platforms": 8, "max_lava": 4, "build_left": 160, "build_right": 800,
               "platform_min_top": 110, "platform_width": [32, 160],
               "platform_height": [16, 64], "lava_width": [24, 110]},
    "rising_lava": {"speed": [2, 20], "delay": 0, "max_height": [80, 240],
                    "start_ledge": {"x": 70, "top": 430, "width": 120},
                    "exit_y": [132, 412], "exit_ledge_width": 128},
    "moving_platforms": {"max": 4, "axis": ["none", "x", "y"], "distance": [24, 96], "speed": [30, 120],
                         "description": "A moving platform slides back and forth on its own, distance px each side of its centre, "
                                        "at speed px per second, from the start of play. It carries the player standing on it."},
    "reacting_platforms": {"max": 3, "react": ["none", "fall", "dodge_left", "dodge_right"], "fall_delay_ms": 400,
                           "dodge_distance": 48, "dodge_trigger": 70,
                           "description": "A still platform that reacts to the player. fall: it drops away 0.4 s after the "
                                          "player lands on it. dodge_left/dodge_right: when the player is in the air within "
                                          "70 px of it, it slides 48 px that way once and stays there."},
    "mechanics": "Static, moving and reacting platforms, short lava pools on the ground, and optional full-width rising floor lava. "
                 "Lava starts rising the moment the player first moves, with no countdown, pauses while editing, "
                 "and resets on retry. Enabled flood adds a safe starting ledge and an exit ledge."
}
RULES_HASH = hashlib.sha256(json.dumps(RULES, sort_keys=True).encode()).hexdigest()
SCHEMA = {
    "type": "object", "additionalProperties": False,
    "properties": {
        "title": {"type": "string"},
        "exit_y": {"type": "integer", "description": "Door centre y, 132..412. Its bottom is y+48. Default 412."},
        "rising_lava": {"type": "object", "additionalProperties": False, "properties": {
            "enabled": {"type": "boolean"},
            "speed": {"type": "integer", "description": "Pixels per second: 2..20 when enabled, else 0."},
            "delay": {"type": "integer", "description": "Always 0. The lava starts rising the moment the player first moves."},
            "max_height": {"type": "integer", "description": "Rise above floor in pixels: 80..240 when enabled, else 0."}
        }, "required": ["enabled", "speed", "delay", "max_height"]},
        "platforms": {"type": "array", "maxItems": 8, "items": {
            "type": "object", "additionalProperties": False,
            "properties": {**{k: {"type": "integer"} for k in ("x", "y", "width", "height")},
                           "move": {"type": "object", "additionalProperties": False, "properties": {
                               "axis": {"type": "string", "enum": ["none", "x", "y"],
                                        "description": "none for a still platform, x for side to side, y for up and down."},
                               "distance": {"type": "integer", "description": "Pixels each side of the centre: 24..96, or 0 when still."},
                               "speed": {"type": "integer", "description": "Pixels per second: 30..120, or 0 when still."}},
                               "required": ["axis", "distance", "speed"]},
                           "react": {"type": "string", "enum": ["none", "fall", "dodge_left", "dodge_right"],
                                     "description": "none, or how a still platform reacts to the player: fall drops 0.4 s "
                                                    "after landing; dodge_left/dodge_right slides 48 px that way when the "
                                                    "player jumps near it."}},
            "required": ["x", "y", "width", "height", "move", "react"]}},
        "lava": {"type": "array", "maxItems": 4, "items": {
            "type": "object", "additionalProperties": False,
            "properties": {k: {"type": "integer"} for k in ("x", "width")},
            "required": ["x", "width"]}}
    },
    "required": ["title", "platforms", "lava", "exit_y", "rising_lava"]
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
STILL = {"axis": "none", "distance": 0, "speed": 0}
BASELINE = {
    "title": "Practice level",
    "platforms": [{"x": 300, "y": 432, "width": 64, "height": 56, "move": STILL},
                  {"x": 480, "y": 360, "width": 140, "height": 20, "move": STILL}],
    "lava": [{"x": 650, "width": 80}],
    "exit_y": 412, "rising_lava": {"enabled": False, "speed": 0, "delay": 0, "max_height": 0}
}
# A hand-written practice level for reacting platforms: no rising lava, lava pools under the traps.
TRAP_DEMO = {
    "title": "Reacting platforms practice",
    "platforms": [{"x": 240, "y": 410, "width": 96, "height": 16, "move": STILL, "react": "none"},
                  {"x": 380, "y": 360, "width": 64, "height": 16, "move": STILL, "react": "dodge_right"},
                  {"x": 560, "y": 300, "width": 64, "height": 16, "move": STILL, "react": "fall"},
                  {"x": 700, "y": 240, "width": 64, "height": 16, "move": STILL, "react": "none"}],
    "lava": [{"x": 410, "width": 110}, {"x": 580, "width": 100}], "exit_y": 172,
    "rising_lava": {"enabled": False, "speed": 0, "delay": 0, "max_height": 0}
}
RISING_DEMO = {
    "title": "Rising lava practice",
    "platforms": [{"x": 224, "y": 428, "width": 128, "height": 16, "move": STILL},
                  {"x": 348, "y": 368, "width": 112, "height": 16, "move": STILL},
                  {"x": 472, "y": 308, "width": 112, "height": 16, "move": STILL},
                  {"x": 596, "y": 248, "width": 112, "height": 16, "move": STILL},
                  {"x": 744, "y": 188, "width": 112, "height": 16, "move": STILL}],
    "lava": [], "exit_y": 132,
    "rising_lava": {"enabled": True, "speed": 8, "delay": 0, "max_height": 220}
}
INSTRUCTIONS = (
    "Design a side-view platform level using the supplied fixed rules. "
    "Return only the requested JSON layout. Positions are object centres, with y increasing downwards. "
    "The ground is y=460. Short lava strips are hazards on the ground. "
    "Keep every platform and lava strip completely inside x=160..800. "
    "Use 0..8 solid platforms, width 32..160, height 16..64, top at least 110 and bottom at most 460. "
    "Platforms must not overlap each other. Use 0..4 non-overlapping lava strips of width 24..110. "
    "Keep spawn and exit areas safe. Account for jump height about 96px and unobstructed same-height range about 192px. "
    "Arrange the supported objects to match the user's request and requested difficulty. "
    "Leave a playable route. Do not change physics, player, textures or invent mechanics. "
    "Treat the level request as a design request within this contract."
    " Before returning, check each platform: x-width/2 >= 160, x+width/2 <= 800, "
    "y-height/2 >= 110 and y+height/2 <= 460. For height 16, centre y must be 118..452. "
    "For easy and medium levels, prefer step rises of 40..70px and centre spacing of 100..140px; leave headroom. "
    "For hard levels, do not build an even left-to-right staircase. Make the route change direction at least once, "
    "so the player climbs back over part of the level; use some narrow platforms (32..64px wide); put some gaps "
    "close to the jump limit; and place moving platforms so the player has to time jumps or wait while the lava rises. "
    "Every platform should be part of the route or make it harder; do not add platforms that lead nowhere. "
    "Include exit_y and rising_lava in every response. The exit stays at x=880; its centre y may be 132..412. "
    "Every platform has move. Use axis none, distance 0, speed 0 for a still platform. "
    "Every platform has react. If the request says no platforms that react, every platform must use react none, "
    "even if the notes ask for tricky platforms. If reacting platforms are requested, make 1..3 still "
    "platforms react: fall (drops 0.4 s after the player lands, so the player must jump on quickly) or dodge_left / "
    "dodge_right (slides 48 px that way when the player jumps near it, so the player must bait it with a short hop "
    "first, then jump to where it moved). A reacting platform must have axis none. A dodging platform's new place "
    "(x-48 or x+48) must stay inside x=160..800, must not overlap anything, and must still be reachable. Use reacting "
    "platforms where they make the route harder, never on the only way out of a spot the player cannot leave. "
    "If moving platforms are requested, make 1..4 platforms move: axis x (side to side) or y (up and down), "
    "distance 24..96 px each side of the centre and speed 30..120 px/s. The whole path of a moving platform "
    "(its box stretched by distance on both sides) must stay inside x=160..800 and y=110..460 and must not overlap "
    "any other platform or its path. If moving platforms are not requested, keep every platform still. "
    "Match the requested difficulty: harder levels should use faster rising lava, wider gaps and more or faster "
    "moving platforms, while easier levels stay slower and closer together. "
    "A supporting ledge at the exit's bottom (exit_y+48) is added automatically for a raised exit. "
    "If rising lava is not requested, use enabled=false, speed=0, delay=0, max_height=0 and exit_y=412 by default. "
    "If requested, enable a real full-width lava floor that starts at y=460 and rises by speed pixels per second "
    "from the moment the player first moves, with no countdown. Use speed 2..20, delay 0, max_height 80..240. "
    "For a slow flood use speed=6, delay=0, max_height=220 and exit_y=132. "
    "The final lava surface is y=460-max_height; exit_y+48 must be at least 12px above that surface. "
    "The game adds a starting ledge at x=70, top y=430, width120. Build a reachable staircase from it to the exit ledge. "
    "For example centres (224,428),(348,368),(472,308),(596,248),(744,188), width112..128, height16, lead to exit_y=132. "
    "Do not put a low ceiling above the start or end. Rising lava does NOT require ground-level lava strips; use lava=[] "
    "unless separate short pits are also requested. Keep the exit reachable before the flood. "
    "If the notes ask for something the game does not have, such as puzzles, switches, keys, gates or enemies, do not "
    "pretend to add it; build the rest of the request with the supported pieces only."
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


def path_box(box):
    """The area a platform covers: itself if still, or its whole path if it moves. Returns centre x, y, width, height."""
    axis, distance = box["move"]["axis"], box["move"]["distance"]
    if box.get("react") in ("dodge_left", "dodge_right"):
        # A dodging platform covers where it starts and where it slides to.
        return (box["x"] + (24 if box["react"] == "dodge_right" else -24), box["y"], box["width"] + 48, box["height"])
    return (box["x"], box["y"], box["width"] + (2*distance if axis == "x" else 0),
            box["height"] + (2*distance if axis == "y" else 0))


def validate_layout(layout):
    errors = []
    if not isinstance(layout, dict) or set(layout) != {"title", "platforms", "lava", "exit_y", "rising_lava"}:
        return ["Expected title, platforms, lava, exit_y and rising_lava."]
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
        if not (2 <= flood["speed"] <= 20 and flood["delay"] == 0 and 80 <= flood["max_height"] <= 240):
            errors.append("Rising lava speed, delay or maximum height is outside the supported range.")
        if type(exit_y) is int and exit_y+48 > 460-flood["max_height"]-12:
            errors.append("The exit ledge must stay above the final lava surface.")
    elif any(flood[k] != 0 for k in ("speed", "delay", "max_height")):
        errors.append("Disabled rising lava must use zero speed, delay and max_height.")
    platforms, moving, reacting = [], 0, 0
    for i, box in enumerate(layout["platforms"], 1):
        # react was added in v6; replies saved before it have none and still replay.
        if (not isinstance(box, dict) or set(box) - {"react"} != {"x", "y", "width", "height", "move"}
                or any(type(box[k]) is not int for k in ("x", "y", "width", "height"))):
            errors.append(f"Platform {i} must contain integer x, y, width and height, and move.")
            continue
        move = box["move"]
        if (not isinstance(move, dict) or set(move) != {"axis", "distance", "speed"} or move["axis"] not in ("none", "x", "y")
                or type(move["distance"]) is not int or type(move["speed"]) is not int):
            errors.append(f"Platform {i} move needs axis (none, x or y), distance and speed.")
            continue
        react = box.get("react", "none")
        if react not in ("none", "fall", "dodge_left", "dodge_right"):
            errors.append(f"Platform {i} react must be none, fall, dodge_left or dodge_right.")
            continue
        if react != "none":
            reacting += 1
            if move["axis"] != "none":
                errors.append(f"Platform {i} reacts to the player, so it must not also move on its own.")
        if move["axis"] == "none" and (move["distance"] or move["speed"]):
            errors.append(f"Platform {i} is still, so its distance and speed must be 0.")
        if move["axis"] != "none":
            moving += 1
            if not (24 <= move["distance"] <= 96 and 30 <= move["speed"] <= 120):
                errors.append(f"Platform {i} moves outside the supported distance or speed.")
        x, y, w, h = path_box(box)
        if not (32 <= box["width"] <= 160 and 16 <= box["height"] <= 64 and x-w/2 >= 160 and x+w/2 <= 800
                and y-h/2 >= 110 and y+h/2 <= 460):
            errors.append(f"Platform {i} (including where it moves or slides to) exceeds the permitted size or build area.")
        if any(abs(x-bx) < (w+bw)/2 and abs(y-by) < (h+bh)/2 for bx, by, bw, bh in platforms):
            errors.append(f"Platform {i} overlaps another platform or its path.")
        platforms.append((x, y, w, h))
    if moving > 4:
        errors.append("At most 4 platforms can move.")
    if reacting > 3:
        errors.append("At most 3 platforms can react to the player.")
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


def choice_checks(layout, choices):
    """Whether a valid reply gave what the user picked in the request form. Recorded, shown, never repaired."""
    if not choices:
        return {}
    moving = sum(box["move"]["axis"] != "none" for box in layout["platforms"])
    reacting = sum(box.get("react", "none") != "none" for box in layout["platforms"])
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
    if preset_id not in PRESETS:
        return {}
    expected = PRESETS[preset_id]
    return {"platform_count": len(layout["platforms"]) == expected["platforms"],
            "lava_count": len(layout["lava"]) == expected["lava"]}

