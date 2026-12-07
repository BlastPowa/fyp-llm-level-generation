"""The fixed game rules, the JSON level format the models must return, the presets and the practice levels."""
import hashlib
import json

VERSION = "level-generation-v6-reacting-platforms"

# The rules sent to every model with every request.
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

# A fingerprint of RULES, saved with each run, so runs made under the same rules can be compared.
RULES_HASH = hashlib.sha256(json.dumps(RULES, sort_keys=True).encode()).hexdigest()

# The JSON format a reply must follow (a JSON schema).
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
            "properties": {
                "x": {"type": "integer"},
                "y": {"type": "integer"},
                "width": {"type": "integer"},
                "height": {"type": "integer"},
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
            "properties": {"x": {"type": "integer"}, "width": {"type": "integer"}},
            "required": ["x", "width"]}}
    },
    "required": ["title", "platforms", "lava", "exit_y", "rising_lava"]
}

# Fixed requests per difficulty.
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

# The move value of a platform that does not move.
STILL = {"axis": "none", "distance": 0, "speed": 0}

# Hand-written practice level for reacting platforms (?practice=react): no rising lava, pools under the traps.
TRAP_DEMO = {
    "title": "Reacting platforms practice",
    "platforms": [{"x": 240, "y": 410, "width": 96, "height": 16, "move": STILL, "react": "none"},
                  {"x": 380, "y": 360, "width": 64, "height": 16, "move": STILL, "react": "dodge_right"},
                  {"x": 560, "y": 300, "width": 64, "height": 16, "move": STILL, "react": "fall"},
                  {"x": 700, "y": 240, "width": 64, "height": 16, "move": STILL, "react": "none"}],
    "lava": [{"x": 410, "width": 110}, {"x": 580, "width": 100}], "exit_y": 172,
    "rising_lava": {"enabled": False, "speed": 0, "delay": 0, "max_height": 0}
}

# The hand-written practice level the game opens on: a staircase up to a raised door, with rising lava.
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
