"""What is sent to the model: the same instructions, rules and level format for Claude, OpenAI and Gemini."""
import copy
import json
from rules import RULES, SCHEMA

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


def payload_for(provider, model, prompt, difficulty):
    """The request body for one provider."""
    user_input = json.dumps({"request": prompt, "difficulty": difficulty, "rules": RULES})
    if provider == "openai":
        return {"model": model, "store": False, "max_output_tokens": 1400,
                "reasoning": {"effort": "none"}, "instructions": INSTRUCTIONS,
                "input": user_input,
                "text": {"format": {"type": "json_schema", "name": "platform_level",
                                    "strict": True, "schema": SCHEMA}}}
    if provider == "gemini":
        return {"model": model, "systemInstruction": {"parts": [{"text": INSTRUCTIONS}]},
                "contents": [{"role": "user", "parts": [{"text": user_input}]}],
                "generationConfig": {"maxOutputTokens": 8192, "responseMimeType": "application/json",
                                     "responseJsonSchema": described_schema()}}
    return {"model": model, "max_tokens": 1400, "system": INSTRUCTIONS,
            "messages": [{"role": "user", "content": user_input}],
            "output_config": {"format": {"type": "json_schema", "schema": described_schema()}}}


def described_schema():
    """SCHEMA for Claude and Gemini: they do not accept maxItems, so the caps and bounds are given as descriptions."""
    schema = copy.deepcopy(SCHEMA)
    for name, cap in (("platforms", 8), ("lava", 4)):
        del schema["properties"][name]["maxItems"]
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
