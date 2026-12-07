"""Checks a level layout against the rules."""

LAYOUT_FIELDS = {"title", "platforms", "lava", "exit_y", "rising_lava"}
RISING_LAVA_FIELDS = {"enabled", "speed", "delay", "max_height"}
PLATFORM_FIELDS = {"x", "y", "width", "height", "move"}
MOVE_FIELDS = {"axis", "distance", "speed"}
REACTIONS = ("none", "fall", "dodge_left", "dodge_right")


def path_box(box):
    """The area a platform covers: itself if still, or its whole path if it moves."""
    x, y, width, height = box["x"], box["y"], box["width"], box["height"]
    if box.get("react") == "dodge_right":
        return (x + 24, y, width + 48, height)
    if box.get("react") == "dodge_left":
        return (x - 24, y, width + 48, height)
    distance = box["move"]["distance"]
    if box["move"]["axis"] == "x":
        width = width + 2*distance
    if box["move"]["axis"] == "y":
        height = height + 2*distance
    return (x, y, width, height)


def overlaps(a, b):
    """Whether two boxes, each given as centre x, y, width, height, overlap."""
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    return abs(ax-bx) < (aw+bw)/2 and abs(ay-by) < (ah+bh)/2


def all_integers(value, names):
    """Whether every named field of value is a whole number (True and False do not count)."""
    for name in names:
        if type(value[name]) is not int:
            return False
    return True


def validate_layout(layout):
    """Every way the layout breaks the rules."""
    if not isinstance(layout, dict) or set(layout) != LAYOUT_FIELDS:
        return ["Expected title, platforms, lava, exit_y and rising_lava."]
    errors = []
    if not isinstance(layout["title"], str) or not 1 <= len(layout["title"].strip()) <= 100:
        errors.append("Title must contain 1–100 characters.")
    for name, cap in (("platforms", 8), ("lava", 4)):
        if not isinstance(layout[name], list) or len(layout[name]) > cap:
            errors.append(f"{name} must be an array of at most {cap} objects.")
    if errors:
        return errors
    errors += exit_errors(layout["exit_y"], layout["rising_lava"])
    errors += platform_errors(layout["platforms"])
    errors += lava_errors(layout["lava"])
    return errors


def exit_errors(exit_y, flood):
    """Problems with the door height and the rising lava."""
    errors = []
    if type(exit_y) is not int or not 132 <= exit_y <= 412:
        errors.append("Exit centre y must be an integer from 132 to 412.")
    if (not isinstance(flood, dict) or set(flood) != RISING_LAVA_FIELDS or type(flood["enabled"]) is not bool
            or not all_integers(flood, ("speed", "delay", "max_height"))):
        errors.append("Rising lava needs enabled (boolean), speed, delay and max_height (integers).")
    elif flood["enabled"]:
        if not (2 <= flood["speed"] <= 20 and flood["delay"] == 0 and 80 <= flood["max_height"] <= 240):
            errors.append("Rising lava speed, delay or maximum height is outside the supported range.")
        if type(exit_y) is int and exit_y+48 > 460-flood["max_height"]-12:
            errors.append("The exit ledge must stay above the final lava surface.")
    elif flood["speed"] != 0 or flood["delay"] != 0 or flood["max_height"] != 0:
        errors.append("Disabled rising lava must use zero speed, delay and max_height.")
    return errors


def platform_errors(platforms):
    """Problems with each platform: its fields, movement, size, place and overlaps, and the move and react caps."""
    errors = []
    taken = []
    moving = 0
    reacting = 0
    for i, box in enumerate(platforms, 1):
        if (not isinstance(box, dict) or set(box) - {"react"} != PLATFORM_FIELDS
                or not all_integers(box, ("x", "y", "width", "height"))):
            errors.append(f"Platform {i} must contain integer x, y, width and height, and move.")
            continue
        move = box["move"]
        if (not isinstance(move, dict) or set(move) != MOVE_FIELDS or move["axis"] not in ("none", "x", "y")
                or not all_integers(move, ("distance", "speed"))):
            errors.append(f"Platform {i} move needs axis (none, x or y), distance and speed.")
            continue
        react = box.get("react", "none")
        if react not in REACTIONS:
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
        area = path_box(box)
        x, y, w, h = area
        if not (32 <= box["width"] <= 160 and 16 <= box["height"] <= 64 and x-w/2 >= 160 and x+w/2 <= 800
                and y-h/2 >= 110 and y+h/2 <= 460):
            errors.append(f"Platform {i} (including where it moves or slides to) exceeds the permitted size or build area.")
        if any(overlaps(area, other) for other in taken):
            errors.append(f"Platform {i} overlaps another platform or its path.")
        taken.append(area)
    if moving > 4:
        errors.append("At most 4 platforms can move.")
    if reacting > 3:
        errors.append("At most 3 platforms can react to the player.")
    return errors


def lava_errors(strips):
    """Problems with each ground lava strip: its fields, width, place and overlaps."""
    errors = []
    placed = []
    for i, strip in enumerate(strips, 1):
        if not isinstance(strip, dict) or set(strip) != {"x", "width"} or not all_integers(strip, ("x", "width")):
            errors.append(f"Lava {i} must contain integer x and width.")
            continue
        x, w = strip["x"], strip["width"]
        if not (24 <= w <= 110 and x-w/2 >= 160 and x+w/2 <= 800):
            errors.append(f"Lava {i} exceeds the permitted width or build area.")
        if any(abs(x-other["x"]) < (w+other["width"])/2 for other in placed):
            errors.append(f"Lava {i} overlaps another lava strip.")
        placed.append(strip)
    return errors
