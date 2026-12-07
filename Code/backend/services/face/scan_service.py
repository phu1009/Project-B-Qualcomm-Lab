"""RF-DETR scan endpoints, mounted into the face service.

Class names come from kit_classes.json / single_classes.json next to the weights
(extracted once from the Roboflow COCO export of the trained dataset version).
Model class id 0 is the Roboflow placeholder; real classes start at 1.

Call load_scan_models() at startup: it validates each class map against its
checkpoint, loads both models and runs a warm-up frame, and raises (so the server
refuses to start) if anything does not line up.
"""
import base64
import binascii
import json
import logging
from dataclasses import dataclass
from datetime import datetime
from io import BytesIO
import os
from pathlib import Path
from threading import Lock
from time import perf_counter
from typing import Literal

from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException
from PIL import Image, ImageOps
from pydantic import BaseModel, Field, field_validator

if __package__:
    from .scan_boxes import clean_kit_detections
else:
    from scan_boxes import clean_kit_detections


load_dotenv(Path(__file__).resolve().parents[2] / ".env")

log = logging.getLogger("scan_service")
# uvicorn's logger is configured to print, so debug lines show in the server console.
debug_log = logging.getLogger("uvicorn.error")

# SCAN_DEBUG=true logs every frame (size, inference time, boxes and near misses).
# SCAN_DEBUG_SAVE_DIR=<folder> also saves each received frame as a JPEG there.
SCAN_DEBUG = os.getenv("SCAN_DEBUG") == "true"
SCAN_DEBUG_SAVE_DIR = os.getenv("SCAN_DEBUG_SAVE_DIR") or None
DEBUG_NEAR_MISS_THRESHOLD = 0.2

WEIGHTS_DIR = Path(__file__).resolve().parent / "scan_weights"
MAX_SCAN_IMAGE_BYTES = 7 * 1024 * 1024
MAX_IMAGE_B64_CHARS = ((MAX_SCAN_IMAGE_BYTES + 2) // 3) * 4
KIT_DETECTION_THRESHOLD = 0.5
SINGLE_DETECTION_THRESHOLD = 0.5
KIT_SCAN_CONFIDENCE_THRESHOLD = float(os.getenv("KIT_SCAN_CONFIDENCE_THRESHOLD", "0.5"))
KIT_MODEL_VERSION = os.getenv("KIT_SCAN_MODEL_VERSION", "kit-rfdetr-v1")
SINGLE_MODEL_VERSION = os.getenv("SINGLE_SCAN_MODEL_VERSION", "single-rfdetr-v1")
KIT_REQUIRED_CLASSES = {"2xsensor", "empty", "sensor"}
QR_CLASS = "QR-code"

# A kit holds dozens of pieces, so a couple of doubtful boxes should not void the
# whole frame: it is "unsure" only when more than this many boxes fall below
# KIT_SCAN_CONFIDENCE_THRESHOLD (or nothing was detected at all).
KIT_MAX_WEAK_BOXES = int(os.getenv("KIT_MAX_WEAK_BOXES", "2"))

if not 0 <= KIT_SCAN_CONFIDENCE_THRESHOLD <= 1:
    raise ValueError("KIT_SCAN_CONFIDENCE_THRESHOLD must be between 0 and 1")
if KIT_MAX_WEAK_BOXES < 0:
    raise ValueError("KIT_MAX_WEAK_BOXES must be 0 or more")

ScanStatus = Literal["success", "missing", "wrong", "unsure"]
KitCounts = dict[str, int]


# ── Class maps and models ────────────────────────────────────────────────────

def load_class_map(path: Path) -> tuple[str, ...]:
    """Returns class names ordered by model class id (id 1 first)."""
    data = json.loads(path.read_text(encoding="utf-8"))
    classes = data.get("classes")
    if not isinstance(classes, dict) or not classes:
        raise ValueError(f"{path.name}: 'classes' must be a non-empty object")
    try:
        ids = sorted(int(key) for key in classes)
    except ValueError as error:
        raise ValueError(f"{path.name}: class ids must be integers") from error
    if ids != list(range(1, len(ids) + 1)):
        raise ValueError(f"{path.name}: class ids must be 1..N without gaps, got {ids}")
    names = tuple(classes[str(i)] for i in ids)
    if any(not isinstance(n, str) or not n.strip() for n in names):
        raise ValueError(f"{path.name}: class names must be non-empty strings")
    if len(set(names)) != len(names):
        raise ValueError(f"{path.name}: class names must be unique")
    return names


def checkpoint_output_classes(weights: Path) -> int:
    """Number of class logits in the checkpoint head (placeholder included)."""
    import torch

    checkpoint = torch.load(weights, map_location="cpu", weights_only=False)
    bias = checkpoint["model"].get("transformer.enc_out_class_embed.0.bias")
    if bias is None:
        raise ValueError(f"{weights.name}: cannot find the class head in the checkpoint")
    return int(bias.shape[0])


@dataclass
class ScanModel:
    name: str
    model_cls_name: str
    weights: Path
    classes_file: Path
    detection_threshold: float
    model_version: str
    class_names: tuple[str, ...] = ()
    model: object = None
    lock: Lock = None

    def load(self) -> None:
        import rfdetr

        if not self.weights.is_file():
            raise FileNotFoundError(f"{self.name} weights not found: {self.weights}")
        self.class_names = load_class_map(self.classes_file)
        outputs = checkpoint_output_classes(self.weights)
        if outputs != len(self.class_names) + 1:
            raise ValueError(
                f"{self.classes_file.name} lists {len(self.class_names)} classes but "
                f"{self.weights.name} has {outputs} outputs (expected classes + placeholder)"
            )
        self.model = getattr(rfdetr, self.model_cls_name)(
            pretrain_weights=str(self.weights),
            num_classes=len(self.class_names),
        )
        self.lock = Lock()
        # Warm-up so the first student does not pay for lazy initialisation.
        self.model.predict(Image.new("RGB", (640, 480)), threshold=self.detection_threshold)

    def predict(self, image: bytes, kind: str) -> list[tuple[str, float, tuple]]:
        """Detections at or above the detection threshold as (class, confidence, box).

        With SCAN_DEBUG the model runs at a lower threshold so near misses can be
        logged; they are dropped before anything is returned.
        """
        if self.model is None:
            raise HTTPException(503, f"{self.name} model is not loaded")
        threshold = min(DEBUG_NEAR_MISS_THRESHOLD, self.detection_threshold) if SCAN_DEBUG \
            else self.detection_threshold
        started = perf_counter()
        with Image.open(BytesIO(image)) as source, self.lock:
            # Phone cameras store the sensor's landscape pixels plus an EXIF
            # "rotate" tag; turn the frame upright as the training images were.
            upright = ImageOps.exif_transpose(source)
            size = upright.size
            prediction = self.model.predict(upright.convert("RGB"), threshold=threshold)
        ms = (perf_counter() - started) * 1000
        found = [
            (self.class_name(class_id), float(confidence), tuple(float(v) for v in box))
            for box, confidence, class_id in zip(
                prediction.xyxy, prediction.confidence, prediction.class_id
            )
        ]
        kept = [d for d in found if d[1] >= self.detection_threshold]
        if SCAN_DEBUG:
            debug_frame(kind, image, size, ms, kept, [d for d in found if d[1] < self.detection_threshold])
        return kept

    def class_name(self, class_id) -> str:
        index = int(class_id) - 1
        if not 0 <= index < len(self.class_names):
            raise RuntimeError(f"{self.name} model returned unknown class id: {class_id}")
        return self.class_names[index]


KIT_MODEL = ScanModel(
    name="Kit",
    model_cls_name="RFDETRMedium",
    weights=WEIGHTS_DIR / "kit_weights.pt",
    classes_file=WEIGHTS_DIR / "kit_classes.json",
    detection_threshold=KIT_DETECTION_THRESHOLD,
    model_version=KIT_MODEL_VERSION,
)
SINGLE_MODEL = ScanModel(
    name="Single-item",
    model_cls_name="RFDETRSmall",
    weights=WEIGHTS_DIR / "single_items_weights.pt",
    classes_file=WEIGHTS_DIR / "single_classes.json",
    detection_threshold=SINGLE_DETECTION_THRESHOLD,
    model_version=SINGLE_MODEL_VERSION,
)


def load_scan_models() -> None:
    for scan_model in (KIT_MODEL, SINGLE_MODEL):
        scan_model.load()
        log.info("%s model loaded: %s", scan_model.name, ", ".join(scan_model.class_names))
    missing = KIT_REQUIRED_CLASSES - set(KIT_MODEL.class_names)
    if missing:
        raise ValueError(f"kit class map is missing {sorted(missing)}")
    if QR_CLASS not in SINGLE_MODEL.class_names:
        raise ValueError(f"single-item class map has no '{QR_CLASS}' class")


# ── Request / response models ────────────────────────────────────────────────

class ScanImageRequest(BaseModel):
    image_b64: str = Field(min_length=4, max_length=MAX_IMAGE_B64_CHARS)

    @field_validator("image_b64")
    @classmethod
    def validate_image(cls, value: str) -> str:
        try:
            image = base64.b64decode(value, validate=True)
        except (ValueError, binascii.Error) as error:
            raise ValueError("image_b64 must contain valid base64") from error
        if not image.startswith(b"\xff\xd8\xff"):
            raise ValueError("image_b64 must contain a JPEG image")
        if len(image) > MAX_SCAN_IMAGE_BYTES:
            raise ValueError("image_b64 exceeds the maximum image size")
        return value


class KitFrameRequest(ScanImageRequest):
    expected_slots: int = Field(gt=0)


class KitFrameResponse(BaseModel):
    expected_slots: int
    empty_count: int = Field(ge=0)
    sensor_count: int = Field(ge=0)
    two_sensor_count: int = Field(ge=0)
    status: ScanStatus
    confidence: float = Field(ge=0, le=1)  # lowest box confidence, for the record
    confidence_threshold: float = Field(ge=0, le=1)
    weak_count: int = Field(ge=0)          # boxes below confidence_threshold
    max_weak_boxes: int = Field(ge=0)
    model_version: str


class SingleDetection(BaseModel):
    class_name: str
    confidence: float = Field(ge=0, le=1)
    box: tuple[float, float, float, float]


class SingleFrameResponse(BaseModel):
    detections: list[SingleDetection]
    detection_threshold: float = Field(ge=0, le=1)
    model_version: str


class ClassesResponse(BaseModel):
    kit: list[str]
    single: list[str]
    qr_class: str
    kit_model_version: str
    single_model_version: str


# ── Inference ────────────────────────────────────────────────────────────────

def predict_kit_contents(image: bytes) -> tuple[KitCounts, list[float]]:
    counts = {name: 0 for name in KIT_MODEL.class_names}
    confidences = []
    for class_name, confidence, _box in clean_kit_detections(KIT_MODEL.predict(image, "kit")):
        counts[class_name] += 1
        confidences.append(confidence)
    return counts, confidences


def predict_single_detections(image: bytes) -> list[SingleDetection]:
    return [
        SingleDetection(class_name=class_name, confidence=confidence, box=box)
        for class_name, confidence, box in SINGLE_MODEL.predict(image, "single")
    ]


# ── Debug logging (SCAN_DEBUG=true) ──────────────────────────────────────────

def _summary(detections) -> str:
    if not detections:
        return "none"
    if len(detections) > 8:  # kits: counts per class are more readable than 36 boxes
        totals: dict[str, int] = {}
        for class_name, _conf, _box in detections:
            totals[class_name] = totals.get(class_name, 0) + 1
        low = min(conf for _name, conf, _box in detections)
        return ", ".join(f"{n}x{c}" for c, n in sorted(totals.items())) + f" (lowest {low:.2f})"
    return ", ".join(f"{c}@{conf:.2f}" for c, conf, _box in detections)


def debug_frame(kind, image: bytes, size, ms: float, kept, near_misses) -> None:
    debug_log.info(
        "[scan] %s frame %dx%d %dKB infer=%.0fms kept=[%s] near_miss<%.2f=[%s]",
        kind, size[0], size[1], len(image) // 1024, ms,
        _summary(kept), KIT_DETECTION_THRESHOLD if kind == "kit" else SINGLE_DETECTION_THRESHOLD,
        _summary(near_misses),
    )
    if not SCAN_DEBUG_SAVE_DIR:
        return
    try:
        folder = Path(SCAN_DEBUG_SAVE_DIR)
        folder.mkdir(parents=True, exist_ok=True)
        label = "_".join(sorted({c for c, _conf, _box in kept})) or "none"
        stamp = datetime.now().strftime("%H%M%S_%f")[:-3]
        (folder / f"{stamp}_{kind}_{label}.jpg").write_bytes(image)
    except OSError as error:
        debug_log.warning("[scan] could not save debug frame: %s", error)


def classify_kit_contents(
    counts: KitCounts, weak_count: int, expected_slots: int, max_weak: int
) -> ScanStatus:
    if sum(counts.values()) == 0 or weak_count > max_weak:
        return "unsure"
    if sum(counts.values()) != expected_slots:
        return "wrong"
    return "missing" if counts["empty"] else "success"


# ── Routes ───────────────────────────────────────────────────────────────────

router: APIRouter = APIRouter()


@router.get("/scan-frames/classes", response_model=ClassesResponse)
def scan_classes() -> ClassesResponse:
    return ClassesResponse(
        kit=list(KIT_MODEL.class_names),
        single=list(SINGLE_MODEL.class_names),
        qr_class=QR_CLASS,
        kit_model_version=KIT_MODEL_VERSION,
        single_model_version=SINGLE_MODEL_VERSION,
    )


@router.post("/scan-frames/kit", response_model=KitFrameResponse)
def verify_kit_frame(req: KitFrameRequest) -> KitFrameResponse:
    counts, confidences = predict_kit_contents(base64.b64decode(req.image_b64, validate=True))
    weak_count = sum(1 for c in confidences if c < KIT_SCAN_CONFIDENCE_THRESHOLD)
    return KitFrameResponse(
        expected_slots=req.expected_slots,
        empty_count=counts["empty"],
        sensor_count=counts["sensor"],
        two_sensor_count=counts["2xsensor"],
        status=classify_kit_contents(counts, weak_count, req.expected_slots, KIT_MAX_WEAK_BOXES),
        confidence=min(confidences, default=0.0),
        confidence_threshold=KIT_SCAN_CONFIDENCE_THRESHOLD,
        weak_count=weak_count,
        max_weak_boxes=KIT_MAX_WEAK_BOXES,
        model_version=KIT_MODEL_VERSION,
    )


@router.post("/scan-frames/single", response_model=SingleFrameResponse)
def inspect_single_frame(req: ScanImageRequest) -> SingleFrameResponse:
    return SingleFrameResponse(
        detections=predict_single_detections(base64.b64decode(req.image_b64, validate=True)),
        detection_threshold=SINGLE_DETECTION_THRESHOLD,
        model_version=SINGLE_MODEL_VERSION,
    )
