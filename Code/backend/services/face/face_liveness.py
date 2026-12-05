"""Liveness rules: a short random challenge (look straight, turn left, turn right).

Pure functions, testable without models. The head direction comes from where the
nose sits between the eyes: a real head turning moves the nose sideways relative
to the eyes, while a flat photo that is tilted keeps them in the same proportion.

yaw ratio = (nose.x - eye_mid.x) / eye_distance, in image coordinates of the raw
(unmirrored) camera frame. When a person turns to THEIR left, their nose moves to
the camera's right, so the ratio grows; `flip` swaps that for cameras that mirror.
"""
from typing import Any, Optional

POSES = ("straight", "left", "right")

MESSAGES = {
    "wrong_pose_straight": "Look straight at the camera when asked.",
    "wrong_pose_left": "Turn your head to your left when asked, and hold it there.",
    "wrong_pose_right": "Turn your head to your right when asked, and hold it there.",
    "not_same_person": "The face changed during the check. Please start again, alone.",
}


def yaw_ratio(facial_area: dict[str, Any], *, flip: bool = False) -> Optional[float]:
    eye_a = facial_area.get("left_eye")
    eye_b = facial_area.get("right_eye")
    nose = facial_area.get("nose")
    if not eye_a or not eye_b or not nose:
        return None
    left_x, right_x = sorted((float(eye_a[0]), float(eye_b[0])))
    distance = right_x - left_x
    if distance <= 0:
        return None
    ratio = (float(nose[0]) - (left_x + right_x) / 2) / distance
    return -ratio if flip else ratio


def pose_of(ratio: Optional[float], *, straight_max: float, turn_min: float) -> Optional[str]:
    """'straight' | 'left' | 'right', or None when unknown or in between."""
    if ratio is None:
        return None
    if abs(ratio) <= straight_max:
        return "straight"
    if ratio >= turn_min:
        return "left"
    if ratio <= -turn_min:
        return "right"
    return None


def check_steps(
    expected: list[str],
    checks: list[dict[str, Any]],
    yaws: list[Optional[float]],
    *,
    straight_max: float,
    turn_min: float,
) -> dict[str, Any]:
    """Every frame passes the face rules, then shows the pose asked for, in order.

    checks: evaluate_faces() results, one per frame. Returns {ok, reason, message,
    step}; step is the 0-based frame that failed.
    """
    for step, check in enumerate(checks):
        if not check["ok"]:
            return {"ok": False, "reason": check["reason"], "message": check["message"], "step": step}
    for step, (want, yaw) in enumerate(zip(expected, yaws)):
        if pose_of(yaw, straight_max=straight_max, turn_min=turn_min) != want:
            return {"ok": False, "reason": "wrong_pose", "message": MESSAGES[f"wrong_pose_{want}"],
                    "step": step}
    return {"ok": True, "reason": None, "message": "", "step": None}


def check_same_person(distances: list[float], *, max_distance: float) -> dict[str, Any]:
    """distances: each frame's embedding distance to the straight frame's."""
    for step, distance in enumerate(distances):
        if distance > max_distance:
            return {"ok": False, "reason": "not_same_person", "message": MESSAGES["not_same_person"],
                    "step": step}
    return {"ok": True, "reason": None, "message": "", "step": None}


def validate_poses(poses: list[str]) -> None:
    if not poses or any(p not in POSES for p in poses) or "straight" not in poses:
        raise ValueError("poses must be straight/left/right and include straight")
