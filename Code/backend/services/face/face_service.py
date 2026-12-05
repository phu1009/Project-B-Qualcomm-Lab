"""
Face Service — FastAPI + DeepFace
Run: uvicorn face_service:app --host 127.0.0.1 --port 8000

Bind to 127.0.0.1: only the Node backend on this machine should call it
(the scan and face endpoints have no auth of their own).
"""

import os
import re
import base64
import binascii
import logging
from io import BytesIO
from pathlib import Path
from typing import Any, Optional

import numpy as np
from PIL import Image, UnidentifiedImageError

from fastapi            import FastAPI, HTTPException, status
from contextlib import asynccontextmanager
from fastapi.middleware.cors import CORSMiddleware
from pydantic           import BaseModel

if __package__:
    from .scan_service import router as scan_router, load_scan_models
    from .face_checks import evaluate_faces
    from .face_index import FaceIndex
    from . import face_liveness as liveness, face_pipeline as pipeline
else:
    from scan_service import router as scan_router, load_scan_models
    from face_checks import evaluate_faces
    from face_index import FaceIndex
    import face_liveness as liveness, face_pipeline as pipeline

log = logging.getLogger("uvicorn.error")


# ── Config ────────────────────────────────────────────────────────────────────

# Same folder the Node backend writes to (FACE_STORAGE_DIR in backend/.env, relative
# paths resolved from backend/). Registered faces have server-generated UUID names.
BACKEND_DIR     = Path(__file__).resolve().parents[2]
FACES_DIR       = (BACKEND_DIR / os.getenv("FACE_STORAGE_DIR", "storage/faces")).resolve()
FACES_DIR.mkdir(parents=True, exist_ok=True)
FACE_FILE_NAME  = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$")

ALLOWED_ORIGINS = os.getenv("FACE_CORS_ORIGINS", "http://localhost:3000").split(",")

# Face quality rules for registration and verification (see face_checks.py).
FACE_MIN_SIZE_PX = int(os.getenv("FACE_MIN_SIZE_PX", "112"))          # ArcFace input size
FACE_MIN_DETECTION_CONFIDENCE = float(os.getenv("FACE_MIN_DETECTION_CONFIDENCE", "0.9"))
FACE_ANTI_SPOOFING = os.getenv("FACE_ANTI_SPOOFING", "true").lower() == "true"
FACE_MAX_IMAGE_BYTES = 8 * 1024 * 1024
# 1:1 check at the kiosk: the person says who they are (app QR or typed id) and the
# face must be within this cosine distance (ArcFace) of that account's registered face.
FACE_VERIFY_THRESHOLD = float(os.getenv("FACE_VERIFY_THRESHOLD", "0.5"))
FACE_INDEX = FaceIndex()
# Liveness challenge (see face_liveness.py): yaw ratio limits for "straight" and
# "turned", the most two frames of one person may differ, and a mirror switch.
FACE_YAW_STRAIGHT_MAX = float(os.getenv("FACE_YAW_STRAIGHT_MAX", "0.10"))
FACE_YAW_TURN_MIN = float(os.getenv("FACE_YAW_TURN_MIN", "0.20"))
FACE_YAW_FLIP = os.getenv("FACE_YAW_FLIP", "false").lower() == "true"
FACE_SAME_PERSON_MAX = float(os.getenv("FACE_SAME_PERSON_MAX", "0.55"))
# Calibration only: a folder to save every liveness frame (JPEG) and its results
# (one JSON line per check), e.g. storage/face_debug. Contains faces: leave it empty in
# normal use and delete the folder after calibrating.
FACE_DEBUG_SAVE_DIR = (BACKEND_DIR / os.environ["FACE_DEBUG_SAVE_DIR"]).resolve()     if os.getenv("FACE_DEBUG_SAVE_DIR") else None   # relative paths are from backend/


# ── App ───────────────────────────────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        # RetinaFace, ArcFace and (on first run downloads) the MiniFASNet weights,
        # loaded now so the first request does not stall and a failure is visible.
        pipeline.load_models(FACE_ANTI_SPOOFING)
    except Exception as error:
        raise RuntimeError(
            "Face models could not be loaded. Fix the error below, or set "
            "FACE_ANTI_SPOOFING=false in backend/.env if only anti-spoofing fails."
        ) from error
    if FACE_ANTI_SPOOFING:
        second = pipeline.second_spoof_model()
        log.info("Face anti-spoofing enabled: MiniFASNet + %s",
                 f"anti-spoof-mn3, logged only ({second})" if second else "no second model")
        if not second:
            log.warning("Second anti-spoofing model not found at %s; see README (Python step)",
                        pipeline.MN3_PATH)
    else:
        log.warning("Face anti-spoofing is OFF (FACE_ANTI_SPOOFING=false)")
    # Fails startup on a missing checkpoint or a class map that does not match it.
    load_scan_models()
    build_face_index()
    yield


app = FastAPI(title="Face Service", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins     = ALLOWED_ORIGINS,
    allow_credentials = True,
    allow_methods     = ["*"],
    allow_headers     = ["*"],
)


# ── Frames ───────────────────────────────────────────────────────────────────

def decode_face_image(image_b64: str) -> np.ndarray:
    """base64 (optionally a data: URL) -> BGR array as DeepFace expects."""
    if image_b64.startswith("data:"):
        image_b64 = image_b64.split(",", 1)[-1]
    try:
        raw = base64.b64decode("".join(image_b64.split()), validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "image_b64 is not valid base64")
    if len(raw) > FACE_MAX_IMAGE_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Face image is too large")
    try:
        with Image.open(BytesIO(raw)) as image:
            rgb = np.asarray(image.convert("RGB"))
    except (UnidentifiedImageError, OSError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "image_b64 is not an image")
    return rgb[:, :, ::-1].copy()


def check_frame(image: np.ndarray, pose: str = "straight") -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Face rules for one frame; returns (evaluate_faces result, detected faces)."""
    faces = [f for f in pipeline.detect(image) if f["confidence"] >= FACE_MIN_DETECTION_CONFIDENCE]
    if FACE_ANTI_SPOOFING and len(faces) == 1:
        pipeline.add_spoof_verdicts(image, faces, frontal=pose == "straight")
    result = evaluate_faces(
        faces,
        min_size_px=FACE_MIN_SIZE_PX,
        min_confidence=FACE_MIN_DETECTION_CONFIDENCE,
        anti_spoofing=FACE_ANTI_SPOOFING,
    )
    return result, faces


def reject(reason: str, message: str, step: Optional[int] = None):
    raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY,
                        {"reason": reason, "message": message, "step": step})


def save_debug(poses, images, faces, checks, yaws) -> None:
    if not FACE_DEBUG_SAVE_DIR:
        return
    try:
        import cv2, json, time
        folder = Path(FACE_DEBUG_SAVE_DIR)
        folder.mkdir(parents=True, exist_ok=True)
        stamp = time.strftime("%Y%m%d-%H%M%S")
        names = []
        for i, image in enumerate(images[:len(checks)]):
            name = f"{stamp}_{i}_{poses[i]}.jpg"
            cv2.imwrite(str(folder / name), image)
            names.append(name)
        with open(folder / "checks.jsonl", "a", encoding="utf8") as out:
            out.write(json.dumps({"time": stamp, "poses": poses, "files": names, "yaws": yaws,
                                  "areas": [f and f["facial_area"] for f in faces],
                                  "checks": checks}, default=str) + "\n")
    except Exception as error:  # debugging must never break a check
        log.warning("[face] debug save failed: %s", error)


# ── Registered face files ─────────────────────────────────────────────────────

def reference_path(file_name: str) -> Path:
    # Only names the backend generates; never a path from the request.
    if not FACE_FILE_NAME.fullmatch(file_name):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "invalid reference_file")
    return FACES_DIR / file_name


# ── Routes ────────────────────────────────────────────────────────────────────

@app.get("/health")
def health():
    return {"status": "ok", "faces_dir": str(FACES_DIR), "anti_spoofing": FACE_ANTI_SPOOFING,
            "second_spoof_model": pipeline.second_spoof_model() is not None,
            "indexed_faces": len(FACE_INDEX)}


# ── Face index (kiosk identification) ────────────────────────────────────────

def build_face_index() -> None:
    """Embeds every registered face once at startup."""
    names = sorted(p.name for p in FACES_DIR.iterdir() if FACE_FILE_NAME.fullmatch(p.name))
    for name in names:
        try:
            FACE_INDEX.put(name, pipeline.embed_largest_face(pipeline.read_image(FACES_DIR / name)))
        except Exception as error:  # one bad file must not stop the service
            log.warning("[face] could not index %s: %s", name, error)
    log.info("[face] index ready: %d of %d registered face(s)", len(FACE_INDEX), len(names))


class IndexRequest(BaseModel):
    reference_file: str


class LivenessRequest(BaseModel):
    poses:    list[str]       # e.g. ["left", "straight", "right"], chosen by Express
    frames:   list[str]       # base64 JPEG/PNG, one per pose, in the same order
    # Kiosk: the registered face of the person who claimed to be checking in (1:1).
    # Registration leaves it out.
    reference_file: Optional[str] = None


class VerifyResponse(BaseModel):
    match:     bool
    distance:  float
    threshold: float


@app.post("/face/index/add")
def index_add(req: IndexRequest):
    """Called by Express right after a face is registered."""
    path = reference_path(req.reference_file)
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Registered face file is missing")
    FACE_INDEX.put(req.reference_file, pipeline.embed_largest_face(pipeline.read_image(path)))
    return {"indexed": len(FACE_INDEX)}


@app.post("/face/index/remove")
def index_remove(req: IndexRequest):
    """Called by Express when a face is cleared or its account deleted."""
    reference_path(req.reference_file)  # validates the name
    return {"removed": FACE_INDEX.remove(req.reference_file), "indexed": len(FACE_INDEX)}


class LivenessResponse(BaseModel):
    ok:         bool
    main_index: int                          # the "straight" frame (stored at registration)
    yaws:       list[Optional[float]]
    verify:     Optional[VerifyResponse]


@app.post("/face/liveness", response_model=LivenessResponse)
def face_liveness(req: LivenessRequest):
    """
    One challenge: every frame must pass the face rules (one real face, big enough),
    show the pose asked for, and be the same person. Then, for the kiosk, who is it.
    Any failure is 422 {reason, message, step}.
    """
    try:
        liveness.validate_poses(req.poses)
    except ValueError as error:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(error))
    if len(req.frames) != len(req.poses):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "one frame per pose is required")

    images = [decode_face_image(frame) for frame in req.frames]
    checks, faces, yaws = [], [], []
    for image, pose in zip(images, req.poses):
        check, found = check_frame(image, pose)
        checks.append(check)
        faces.append(found[0] if check["ok"] else None)
        yaws.append(liveness.yaw_ratio(found[0]["facial_area"], flip=FACE_YAW_FLIP) if check["ok"] else None)
        if not check["ok"]:
            break  # later frames are not needed
    # Per frame: (reason, face px, MiniFASNet real?, its confidence, mn3 spoof probability)
    log.info("[face] liveness poses=%s yaws=%s checks=%s", req.poses,
             [None if y is None else round(y, 3) for y in yaws],
             [(c["reason"], c["face_size"], c["fasnet_real"], c["antispoof_score"], c["mn3_spoof"])
              for c in checks])
    save_debug(req.poses, images, faces, checks, yaws)

    steps = liveness.check_steps(req.poses, checks, yaws,
                                 straight_max=FACE_YAW_STRAIGHT_MAX, turn_min=FACE_YAW_TURN_MIN)
    if not steps["ok"]:
        reject(steps["reason"], steps["message"], steps["step"])

    embeddings = [pipeline.embed_face(image, face["facial_area"]) for image, face in zip(images, faces)]
    main = req.poses.index("straight")
    distances = [pipeline.cosine_distance(embeddings[main], e) for e in embeddings]
    log.info("[face] liveness same-person distances=%s", [round(d, 3) for d in distances])
    same = liveness.check_same_person(distances, max_distance=FACE_SAME_PERSON_MAX)
    if not same["ok"]:
        reject(same["reason"], same["message"], same["step"])

    verified = None
    if req.reference_file:
        path = reference_path(req.reference_file)
        distance = FACE_INDEX.distance(req.reference_file, embeddings[main])
        if distance is None:  # not indexed yet (e.g. the add failed): index it now
            if not path.exists():
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Registered face file is missing")
            FACE_INDEX.put(req.reference_file, pipeline.embed_largest_face(pipeline.read_image(path)))
            distance = FACE_INDEX.distance(req.reference_file, embeddings[main])
        verified = {"match": distance < FACE_VERIFY_THRESHOLD, "distance": round(distance, 4),
                    "threshold": FACE_VERIFY_THRESHOLD}
        log.info("[face] verify match=%s d=%.4f", verified["match"], distance)
    return {"ok": True, "main_index": main, "yaws": yaws, "verify": verified}


app.include_router(scan_router)
