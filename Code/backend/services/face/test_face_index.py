"""Run: C:\\venvs\\.venv\\Scripts\\python.exe -m unittest test_face_index (from this folder)."""
import unittest

import numpy as np

from face_index import FaceIndex, decide


class DecideTest(unittest.TestCase):
    def test_clear_best_match_is_accepted(self):
        r = decide([("a", 0.20), ("b", 0.60)], threshold=0.5, margin=0.08)
        self.assertEqual((r["match"], r["reason"]), ("a", None))

    def test_best_above_threshold_is_no_match(self):
        r = decide([("a", 0.55), ("b", 0.90)], threshold=0.5, margin=0.08)
        self.assertEqual((r["match"], r["reason"]), (None, "no_match"))

    def test_close_second_is_ambiguous(self):
        r = decide([("a", 0.30), ("b", 0.35)], threshold=0.5, margin=0.08)
        self.assertEqual((r["match"], r["reason"]), (None, "ambiguous"))

    def test_single_registered_face_needs_only_the_threshold(self):
        self.assertEqual(decide([("a", 0.3)], 0.5, 0.08)["match"], "a")

    def test_empty_index(self):
        self.assertEqual(decide([], 0.5, 0.08)["reason"], "no_match")


class FaceIndexTest(unittest.TestCase):
    def test_rank_by_cosine_distance(self):
        index = FaceIndex()
        index.put("x", [1, 0, 0])
        index.put("y", [0, 1, 0])
        index.put("z", [0.9, 0.1, 0])
        ranked = index.rank(np.array([1, 0, 0]))
        self.assertEqual([n for n, _ in ranked], ["x", "z", "y"])
        self.assertAlmostEqual(ranked[0][1], 0.0, places=5)
        self.assertAlmostEqual(ranked[2][1], 1.0, places=5)

    def test_identify_uses_scale_free_vectors(self):
        index = FaceIndex()
        index.put("x", [10, 0])
        index.put("y", [0, 3])
        self.assertEqual(index.identify([5, 0.1], 0.5, 0.08)["match"], "x")

    def test_remove(self):
        index = FaceIndex()
        index.put("x", [1, 0])
        self.assertTrue(index.remove("x"))
        self.assertFalse(index.remove("x"))
        self.assertEqual(len(index), 0)

    def test_zero_vector_rejected(self):
        with self.assertRaises(ValueError):
            FaceIndex().put("x", [0, 0])



class DistanceTest(unittest.TestCase):
    def test_one_to_one_distance(self):
        from face_index import FaceIndex
        index = FaceIndex()
        index.put("a.jpg", [1.0, 0.0])
        index.put("b.jpg", [0.0, 1.0])
        self.assertAlmostEqual(index.distance("a.jpg", [2.0, 0.0]), 0.0)
        self.assertAlmostEqual(index.distance("b.jpg", [1.0, 0.0]), 1.0)
        self.assertIsNone(index.distance("missing.jpg", [1.0, 0.0]))

if __name__ == "__main__":
    unittest.main()
