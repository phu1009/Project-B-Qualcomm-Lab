import unittest

from scan_boxes import clean_kit_detections, iou


def grid(rows=6, cols=6, size=100, cls="sensor", conf=0.9):
    return [(cls, conf, (c * size, r * size, c * size + size - 4, r * size + size - 4))
            for r in range(rows) for c in range(cols)]


class IouTest(unittest.TestCase):
    def test_same_box_is_one(self):
        self.assertAlmostEqual(iou((0, 0, 10, 10), (0, 0, 10, 10)), 1.0)

    def test_disjoint_boxes_are_zero(self):
        self.assertEqual(iou((0, 0, 10, 10), (20, 20, 30, 30)), 0.0)


class CleanKitDetectionsTest(unittest.TestCase):
    def test_a_full_grid_is_kept(self):
        self.assertEqual(len(clean_kit_detections(grid())), 36)

    def test_a_slot_seen_as_two_classes_counts_once(self):
        boxes = grid()
        boxes.append(("empty", 0.95, boxes[7][2]))   # same slot, more confident
        cleaned = clean_kit_detections(boxes)
        self.assertEqual(len(cleaned), 36)
        same_slot = [d for d in cleaned if d[2] == boxes[7][2]]
        self.assertEqual(same_slot, [("empty", 0.95, boxes[7][2])])

    def test_a_huge_box_outside_the_kit_is_dropped(self):
        boxes = grid() + [("2xsensor", 0.93, (0, 600, 500, 900))]  # 15x a slot
        cleaned = clean_kit_detections(boxes)
        self.assertEqual(len(cleaned), 36)
        self.assertNotIn("2xsensor", {d[0] for d in cleaned})

    def test_a_tiny_box_is_dropped(self):
        boxes = grid() + [("sensor", 0.7, (700, 700, 710, 710))]
        self.assertEqual(len(clean_kit_detections(boxes)), 36)

    def test_few_boxes_skip_the_size_check(self):
        boxes = [("sensor", 0.9, (0, 0, 10, 10)), ("sensor", 0.9, (20, 0, 120, 100))]
        self.assertEqual(len(clean_kit_detections(boxes)), 2)

    def test_nothing_detected_stays_empty(self):
        self.assertEqual(clean_kit_detections([]), [])


if __name__ == "__main__":
    unittest.main()
