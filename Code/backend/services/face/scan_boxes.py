"""Clean-up of kit detections before they are counted. Pure functions (no torch),
unit-tested in test_scan_boxes.py.

RF-DETR has no non-maximum suppression, and a kit frame often shows more than the
box. Two mistakes then change the slot count, and a correct kit reads as "wrong":
  - one slot reported twice, as two classes (e.g. empty 0.64 and sensor 0.62 on the
    same box): keep the more confident one;
  - a box far bigger or smaller than a slot (e.g. the table or a hand under the kit
    read as "2xsensor"): every slot is about the same size, so drop size outliers.
"""
from statistics import median

DUPLICATE_IOU = 0.6
# Slot boxes are compared with the median box; a slot seen at an angle stays well
# inside these bounds.
MAX_AREA_RATIO = 3.0
MIN_AREA_RATIO = 0.25
# Below this many boxes the median says nothing about the slot size.
MIN_BOXES_FOR_SIZE_CHECK = 6


def _area(box) -> float:
    return max(0.0, box[2] - box[0]) * max(0.0, box[3] - box[1])


def iou(a, b) -> float:
    x1, y1 = max(a[0], b[0]), max(a[1], b[1])
    x2, y2 = min(a[2], b[2]), min(a[3], b[3])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    union = _area(a) + _area(b) - inter
    return inter / union if union > 0 else 0.0


def clean_kit_detections(detections):
    """[(class, confidence, (x1, y1, x2, y2))] -> the same, without duplicates and
    size outliers. Most confident first."""
    kept = []
    for det in sorted(detections, key=lambda d: d[1], reverse=True):
        if all(iou(det[2], other[2]) < DUPLICATE_IOU for other in kept):
            kept.append(det)
    if len(kept) < MIN_BOXES_FOR_SIZE_CHECK:
        return kept
    typical = median(_area(box) for _name, _conf, box in kept)
    if typical <= 0:
        return kept
    return [d for d in kept if MIN_AREA_RATIO * typical <= _area(d[2]) <= MAX_AREA_RATIO * typical]
