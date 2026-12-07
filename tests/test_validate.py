"""The layout checks: every rule a level must follow, and the request and preset checks."""
import copy
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parent.parent / "server"))
from checks import choice_checks, feature_checks
from fixtures import BASELINE
from rules import RISING_DEMO, TRAP_DEMO, STILL
from validate import validate_layout


class LayoutTests(unittest.TestCase):
    def test_baseline_and_counts(self):
        self.assertEqual(validate_layout(BASELINE), [])
        self.assertEqual(validate_layout(RISING_DEMO), [])
        self.assertEqual(feature_checks(BASELINE, "medium"), {"platform_count": True, "lava_count": True})
        self.assertEqual(feature_checks(BASELINE, "custom"), {})

    def test_reacting_platforms_and_choice_checks(self):
        self.assertEqual(validate_layout(TRAP_DEMO), [])
        bad = copy.deepcopy(TRAP_DEMO)
        bad["platforms"][1]["move"] = {"axis": "x", "distance": 32, "speed": 60}
        self.assertIn("must not also move", " ".join(validate_layout(bad)))
        bad = copy.deepcopy(TRAP_DEMO)
        bad["platforms"][3]["react"] = "dodge_right"
        bad["platforms"][3]["x"] = 760
        self.assertTrue(validate_layout(bad))
        asked = {"platforms": None, "lava": None, "rising_lava": False, "moving_platforms": False,
                 "reacting_platforms": False, "door": "high", "notes": ""}
        self.assertEqual(choice_checks(TRAP_DEMO, asked), {"rising_lava": True, "moving_platforms": True,
                                                         "reacting_platforms": False, "door": True})
        self.assertEqual(choice_checks(TRAP_DEMO, None), {})

    def test_moving_platforms(self):
        layout = copy.deepcopy(RISING_DEMO)
        layout["platforms"][1]["move"] = {"axis": "x", "distance": 32, "speed": 60}
        self.assertEqual(validate_layout(layout), [])
        # Too far, too fast, or a still platform with a speed: all rejected, never repaired.
        for move in ({"axis": "x", "distance": 200, "speed": 60}, {"axis": "y", "distance": 32, "speed": 500},
                     {"axis": "none", "distance": 0, "speed": 40}):
            bad = copy.deepcopy(RISING_DEMO)
            bad["platforms"][1]["move"] = move
            self.assertTrue(validate_layout(bad), move)
        # A path that runs into another platform is rejected.
        crossing = copy.deepcopy(RISING_DEMO)
        crossing["platforms"] = [{"x": 300, "y": 300, "width": 64, "height": 16, "move": STILL},
                                 {"x": 420, "y": 300, "width": 64, "height": 16,
                                  "move": {"axis": "x", "distance": 60, "speed": 60}}]
        self.assertTrue(any("path" in error for error in validate_layout(crossing)))
        five = copy.deepcopy(RISING_DEMO)
        five["platforms"].append({"x": 600, "y": 140, "width": 40, "height": 16, "move": STILL})
        for box in five["platforms"]:
            box["move"] = {"axis": "y", "distance": 24, "speed": 40}
        self.assertTrue(any("At most 4" in error for error in validate_layout(five)))
        # Levels saved under the old rules (trick_platforms, no move) no longer load.
        old = copy.deepcopy(RISING_DEMO)
        old["trick_platforms"] = False
        for box in old["platforms"]:
            del box["move"]
        self.assertTrue(validate_layout(old))

    def test_reject_unknown_fields_and_booleans(self):
        layout = copy.deepcopy(BASELINE)
        layout["physics"] = {}
        self.assertTrue(validate_layout(layout))
        del layout["physics"]
        layout["platforms"][0]["x"] = True
        self.assertTrue(validate_layout(layout))

    def test_rising_lava_limits_and_escape_ledge(self):
        for field, value in (("speed", True), ("speed", 40), ("delay", -1), ("delay", 4), ("max_height", 400)):
            layout = copy.deepcopy(RISING_DEMO)
            layout["rising_lava"][field] = value
            self.assertTrue(validate_layout(layout))
        flooded_exit = copy.deepcopy(RISING_DEMO)
        flooded_exit["exit_y"] = 412
        self.assertIn("The exit ledge must stay above the final lava surface.", validate_layout(flooded_exit))
        disabled = copy.deepcopy(BASELINE)
        disabled["rising_lava"]["speed"] = 6
        self.assertTrue(validate_layout(disabled))

    def test_protected_areas_and_lava_width(self):
        layout = copy.deepcopy(BASELINE)
        layout["lava"] = [{"x": 80, "width": 70}]
        self.assertTrue(validate_layout(layout))
        layout["lava"] = [{"x": 500, "width": 300}]
        self.assertTrue(validate_layout(layout))

    def test_overlap_and_limits(self):
        layout = copy.deepcopy(BASELINE)
        layout["platforms"].append(copy.deepcopy(layout["platforms"][0]))
        self.assertTrue(validate_layout(layout))
        layout["platforms"] = [layout["platforms"][0]] * 9
        self.assertTrue(validate_layout(layout))

    def test_no_automatic_completion_claim(self):
        # High floating platforms can pass the contract without establishing a route.
        layout = copy.deepcopy(BASELINE)
        layout["title"] = "Untested route"
        layout["platforms"] = [{"x": 500, "y": 302, "width": 32, "height": 16, "move": STILL}]
        layout["lava"] = []
        self.assertEqual(validate_layout(layout), [])


if __name__ == "__main__":
    unittest.main()
