"""Run: C:\\venvs\\.venv\\Scripts\\python.exe -m unittest test_face_liveness (from this folder)."""
import unittest

from face_liveness import check_same_person, check_steps, pose_of, validate_poses, yaw_ratio

LIMITS = dict(straight_max=0.10, turn_min=0.20)


def area(nose_x, left=(100, 100), right=(200, 100)):
    # RetinaFace labels eyes by the person's side; only x order matters here.
    return {"left_eye": right, "right_eye": left, "nose": (nose_x, 140)}


def ok():
    return {"ok": True, "reason": None, "message": ""}


class YawTest(unittest.TestCase):
    def test_centred_nose_is_zero(self):
        self.assertAlmostEqual(yaw_ratio(area(150)), 0.0)

    def test_nose_towards_image_right_is_positive(self):
        self.assertAlmostEqual(yaw_ratio(area(180)), 0.3)
        self.assertAlmostEqual(yaw_ratio(area(120)), -0.3)

    def test_flip_mirrors_the_sign(self):
        self.assertAlmostEqual(yaw_ratio(area(180), flip=True), -0.3)

    def test_scale_does_not_matter(self):
        # A photo moved closer or tilted keeps nose/eye proportions.
        big = {"left_eye": (400, 200), "right_eye": (200, 200), "nose": (360, 280)}
        self.assertAlmostEqual(yaw_ratio(big), yaw_ratio(area(180)))

    def test_missing_landmarks(self):
        self.assertIsNone(yaw_ratio({"left_eye": (1, 1), "right_eye": (5, 1)}))
        self.assertIsNone(yaw_ratio({"left_eye": (5, 1), "right_eye": (5, 1), "nose": (5, 3)}))

    def test_pose_of(self):
        self.assertEqual(pose_of(0.05, **LIMITS), "straight")
        self.assertEqual(pose_of(0.25, **LIMITS), "left")
        self.assertEqual(pose_of(-0.25, **LIMITS), "right")
        self.assertIsNone(pose_of(0.15, **LIMITS), "in between counts as neither")
        self.assertIsNone(pose_of(None, **LIMITS))


class ChallengeTest(unittest.TestCase):
    def test_right_poses_in_order_pass(self):
        result = check_steps(["left", "straight", "right"], [ok(), ok(), ok()], [0.3, 0.0, -0.3], **LIMITS)
        self.assertTrue(result["ok"])

    def test_a_flat_photo_never_turns(self):
        result = check_steps(["straight", "left", "right"], [ok(), ok(), ok()], [0.02, 0.03, 0.01], **LIMITS)
        self.assertEqual((result["reason"], result["step"]), ("wrong_pose", 1))
        self.assertIn("left", result["message"])

    def test_wrong_order_fails(self):
        result = check_steps(["left", "straight", "right"], [ok(), ok(), ok()], [-0.3, 0.0, 0.3], **LIMITS)
        self.assertEqual((result["reason"], result["step"]), ("wrong_pose", 0))

    def test_face_rule_failure_comes_first(self):
        spoof = {"ok": False, "reason": "spoof", "message": "photo"}
        result = check_steps(["straight", "left"], [ok(), spoof], [0.0, None], **LIMITS)
        self.assertEqual((result["reason"], result["step"]), ("spoof", 1))

    def test_same_person(self):
        self.assertTrue(check_same_person([0.0, 0.3, 0.4], max_distance=0.55)["ok"])
        result = check_same_person([0.0, 0.3, 0.8], max_distance=0.55)
        self.assertEqual((result["reason"], result["step"]), ("not_same_person", 2))

    def test_validate_poses(self):
        validate_poses(["straight"])
        validate_poses(["right", "straight", "left"])
        for bad in ([], ["left", "right"], ["straight", "up"]):
            with self.assertRaises(ValueError):
                validate_poses(bad)


if __name__ == "__main__":
    unittest.main()
