"""Rules a face image must pass before it is registered or verified.

Pure functions over DeepFace.extract_faces() output, so they are testable without
loading any model. A usable image has exactly one confidently detected face, at
least FACE_MIN_SIZE_PX wide and tall, and (when anti-spoofing is on) judged real.
"""
from typing import Any, Optional


def combine_spoof(fasnet_real: bool, *, frontal: bool = True) -> bool:
    """The anti-spoofing gate: MiniFASNet's verdict on the straight frame only.

    Measured with the demo's phone camera (docs/anti-spoofing-decisions.docx):
    MiniFASNet judged every straight real frame correctly, but on turned heads it
    called real faces fake (P(fake) up to 0.97, photos 0.97-1.00), so turned frames
    are covered by the pose, same-person and QR checks instead. anti-spoof-mn3 is
    logged only: compression drove its score to ~0 for photos too, and it missed
    a photo outright."""
    return fasnet_real if frontal else True

MESSAGES = {
    "no_face": "No face found. Look straight at the camera in good light.",
    "multiple_faces": "More than one face is in view. Only one person at a time, please.",
    "face_too_small": "Your face is too small in the picture. Move closer to the camera.",
    "spoof": "This looks like a photo or a screen. If you wear glasses, take them off and try again.",
}


def evaluate_faces(
    faces: list[dict[str, Any]],
    *,
    min_size_px: int,
    min_confidence: float,
    anti_spoofing: bool,
) -> dict[str, Any]:
    # With enforce_detection=False DeepFace returns a whole-image "face" with
    # confidence 0 when nothing is found, so low-confidence entries are dropped.
    detected = [f for f in faces if float(f.get("confidence") or 0) >= min_confidence]
    result: dict[str, Any] = {
        "ok": False,
        "reason": None,
        "message": "",
        "face_count": len(detected),
        "face_size": None,
        "is_real": None,
        "antispoof_score": None,
        "mn3_spoof": None,
        "fasnet_real": None,
    }

    def fail(reason: str) -> dict[str, Any]:
        result.update(reason=reason, message=MESSAGES[reason])
        return result

    if not detected:
        return fail("no_face")
    if len(detected) > 1:
        return fail("multiple_faces")

    face = detected[0]
    area = face.get("facial_area") or {}
    size = int(min(area.get("w", 0), area.get("h", 0)))
    result["face_size"] = size
    if size < min_size_px:
        return fail("face_too_small")

    if anti_spoofing:
        is_real: Optional[bool] = face.get("is_real")
        result["is_real"] = is_real
        score = face.get("antispoof_score")
        result["antispoof_score"] = None if score is None else float(score)
        result["mn3_spoof"] = face.get("mn3_spoof")
        result["fasnet_real"] = face.get("fasnet_real")
        # A missing verdict counts as a failure: never pass an unchecked image.
        if is_real is not True:
            return fail("spoof")

    result.update(ok=True, message="Face looks good.")
    return result
