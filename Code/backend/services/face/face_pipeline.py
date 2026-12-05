"""Face models: detection (with eye and nose points), anti-spoofing, ArcFace.

The detector (FACE_DETECTOR) is MTCNN by default (~0.3 s per frame on the demo
PC's CPU) or RetinaFace (more accurate, ~4 s per frame there). Both are called
directly, not through DeepFace.extract_faces, on a copy of the frame scaled down to
FACE_DETECT_MAX_SIDE: DeepFace enlarges every image to 1024 px for RetinaFace, and
drops MTCNN's nose point, which the head-turn check needs. Boxes and points are
scaled back; anti-spoofing and embeddings use the full frame.
"""
import math
import os
from typing import Any, Optional

import cv2
import numpy as np

try:
    from .face_checks import combine_spoof
except ImportError:
    from face_checks import combine_spoof

DETECTOR = os.getenv("FACE_DETECTOR", "mtcnn").lower()
DETECT_MAX_SIDE = int(os.getenv("FACE_DETECT_MAX_SIDE", "640"))
DETECT_THRESHOLD = 0.9
MODEL = "ArcFace"
# Second anti-spoofing model (OpenVINO Open Model Zoo anti-spoof-mn3, MIT licence):
# MobileNetV3 on CelebA-Spoof, 128x128 RGB face crop -> [p_real, p_spoof].
MN3_PATH = os.getenv("FACE_SPOOF_MN3_PATH") or os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "face_weights", "anti-spoof-mn3.onnx")
# Logged only, never decides (see combine_spoof).
# The crop given to mn3, as a multiple of the detected face box (centred). Real
# tablet frames scored lowest (most "real") at 1.2; the plain box gave up to 0.59.
MN3_CROP = float(os.getenv("FACE_SPOOF_MN3_CROP", "1.2"))
MN3_MEAN = np.array([151.2405, 119.5950, 107.8395], dtype=np.float32)
MN3_SCALE = np.array([63.0105, 56.4570, 55.0035], dtype=np.float32)

_detector = None
_fasnet = None
_mn3 = None


def load_models(anti_spoofing: bool) -> None:
    """At startup, so the first request does not stall."""
    global _detector, _fasnet, _mn3
    from deepface import DeepFace
    DeepFace.build_model(MODEL)
    if DETECTOR == "retinaface":
        from retinaface import RetinaFace as rf
        _detector = rf.build_model()
    elif DETECTOR == "mtcnn":
        from mtcnn import MTCNN
        _detector = MTCNN()
    else:
        raise ValueError(f"FACE_DETECTOR must be mtcnn or retinaface, not {DETECTOR!r}")
    if anti_spoofing:
        from deepface.models.spoofing import FasNet
        _fasnet = FasNet.Fasnet()
        _mn3 = cv2.dnn.readNetFromONNX(MN3_PATH) if os.path.exists(MN3_PATH) else None


def second_spoof_model() -> Optional[str]:
    """Path of the loaded second model, or None when it is missing."""
    return MN3_PATH if _mn3 is not None else None


def mn3_spoof_probability(image: np.ndarray, area: dict[str, Any]) -> float:
    cx, cy = area["x"] + area["w"] / 2, area["y"] + area["h"] / 2
    half_w, half_h = area["w"] * MN3_CROP / 2, area["h"] * MN3_CROP / 2
    x1, y1 = int(max(0, cx - half_w)), int(max(0, cy - half_h))
    x2, y2 = int(min(image.shape[1], cx + half_w)), int(min(image.shape[0], cy + half_h))
    crop = image[y1:y2, x1:x2]
    rgb = cv2.cvtColor(cv2.resize(crop, (128, 128)), cv2.COLOR_BGR2RGB).astype(np.float32)
    blob = ((rgb - MN3_MEAN) / MN3_SCALE).transpose(2, 0, 1)[None]
    _mn3.setInput(blob)
    return float(_mn3.forward().reshape(-1)[1])


def _raw_detections(small: np.ndarray) -> list[tuple[list[float], dict, float]]:
    """(x1, y1, x2, y2), points, score per face, in `small`'s pixels."""
    if DETECTOR == "retinaface":
        from retinaface import RetinaFace as rf
        found = rf.detect_faces(small, threshold=DETECT_THRESHOLD, model=_detector, allow_upscaling=False)
        if not isinstance(found, dict):
            return []
        return [(item["facial_area"], item.get("landmarks") or {}, float(item.get("score") or 0))
                for item in found.values()]
    found = _detector.detect_faces(cv2.cvtColor(small, cv2.COLOR_BGR2RGB))
    return [([f["box"][0], f["box"][1], f["box"][0] + f["box"][2], f["box"][1] + f["box"][3]],
             f.get("keypoints") or {}, float(f.get("confidence") or 0))
            for f in found or []]


def detect(image: np.ndarray) -> list[dict[str, Any]]:
    """Faces in a BGR frame: [{facial_area: {x, y, w, h, left_eye, right_eye, nose}, confidence}]."""
    height, width = image.shape[:2]
    scale = min(1.0, DETECT_MAX_SIDE / max(height, width))
    small = image if scale == 1.0 else cv2.resize(
        image, (round(width * scale), round(height * scale)), interpolation=cv2.INTER_AREA)

    def back(point):
        return None if point is None else (int(round(point[0] / scale)), int(round(point[1] / scale)))

    faces = []
    for box, marks, score in _raw_detections(small):
        x1, y1, x2, y2 = (v / scale for v in box)
        x, y = max(0, int(x1)), max(0, int(y1))
        faces.append({
            "facial_area": {
                "x": x, "y": y,
                "w": int(min(width, x2) - x), "h": int(min(height, y2) - y),
                "left_eye": back(marks.get("left_eye")),
                "right_eye": back(marks.get("right_eye")),
                "nose": back(marks.get("nose")),
            },
            "confidence": round(score, 3),
        })
    return faces


def add_spoof_verdicts(image: np.ndarray, faces: list[dict[str, Any]], *, frontal: bool = True) -> None:
    """Sets is_real / antispoof_score (MiniFASNet) and mn3_spoof on each face; see
    combine_spoof for how they decide (frontal: the frame asked for a straight look)."""
    for face in faces:
        area = face["facial_area"]
        is_real, score = _fasnet.analyze(image, (area["x"], area["y"], area["w"], area["h"]))
        mn3 = round(mn3_spoof_probability(image, area), 4) if _mn3 is not None else None
        face["fasnet_real"] = bool(is_real)
        face["is_real"] = combine_spoof(bool(is_real), frontal=frontal)
        face["antispoof_score"] = round(float(score), 4)
        face["mn3_spoof"] = mn3


def aligned_crop(image: np.ndarray, area: dict[str, Any]) -> np.ndarray:
    """The face box after rotating the frame so the eyes are level."""
    x, y, w, h = area["x"], area["y"], area["w"], area["h"]
    eye_a, eye_b = area.get("left_eye"), area.get("right_eye")
    if eye_a and eye_b:
        (lx, ly), (rx, ry) = sorted((eye_a, eye_b))
        angle = math.degrees(math.atan2(ry - ly, rx - lx))
        centre = ((lx + rx) / 2, (ly + ry) / 2)
        matrix = cv2.getRotationMatrix2D(centre, angle, 1.0)
        image = cv2.warpAffine(image, matrix, (image.shape[1], image.shape[0]), flags=cv2.INTER_LINEAR)
    crop = image[max(0, y):y + h, max(0, x):x + w]
    if crop.size == 0:
        raise ValueError("empty face crop")
    return crop


def embed_face(image: np.ndarray, area: dict[str, Any]) -> np.ndarray:
    from deepface import DeepFace
    reps = DeepFace.represent(img_path=aligned_crop(image, area), model_name=MODEL,
                              detector_backend="skip", enforce_detection=False)
    return np.asarray(reps[0]["embedding"], dtype=np.float32)


def read_image(path) -> np.ndarray:
    data = np.fromfile(str(path), dtype=np.uint8)
    image = cv2.imdecode(data, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError(f"cannot read image {path}")
    return image


def embed_largest_face(image: np.ndarray) -> np.ndarray:
    """For stored registration images (one face by construction)."""
    faces = detect(image)
    if not faces:
        raise ValueError("no face found")
    face = max(faces, key=lambda f: f["facial_area"]["w"] * f["facial_area"]["h"])
    return embed_face(image, face["facial_area"])


def cosine_distance(a: np.ndarray, b: np.ndarray) -> float:
    a = a / np.linalg.norm(a)
    b = b / np.linalg.norm(b)
    return float(1.0 - np.dot(a, b))
