"""In-memory index of registered face embeddings for 1:N identification.

Embeddings are computed once (at startup, and when a face is registered) instead
of re-reading every image per request. A probe is accepted only when its nearest
face is under `threshold` AND clearly nearer than the second-best face (by at
least `margin`); otherwise the kiosk asks the person to try again.
"""
from threading import Lock
from typing import Any, Optional

import numpy as np


def normalise(vector) -> np.ndarray:
    v = np.asarray(vector, dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(v))
    if norm == 0:
        raise ValueError("empty embedding")
    return v / norm


def decide(ranked: list[tuple[str, float]], threshold: float, margin: float) -> dict[str, Any]:
    """ranked: (name, cosine distance) sorted ascending."""
    best = ranked[0] if ranked else None
    second = ranked[1] if len(ranked) > 1 else None
    result: dict[str, Any] = {
        "match": None,
        "distance": None if best is None else round(best[1], 4),
        "second_distance": None if second is None else round(second[1], 4),
        "threshold": threshold,
        "margin": margin,
        "reason": None,
    }
    if best is None or best[1] >= threshold:
        result["reason"] = "no_match"
    elif second is not None and second[1] - best[1] < margin:
        result["reason"] = "ambiguous"
    else:
        result["match"] = best[0]
    return result


class FaceIndex:
    def __init__(self) -> None:
        self._vectors: dict[str, np.ndarray] = {}
        self._lock = Lock()

    def __len__(self) -> int:
        return len(self._vectors)

    def put(self, name: str, embedding) -> None:
        vector = normalise(embedding)
        with self._lock:
            self._vectors[name] = vector

    def remove(self, name: str) -> bool:
        with self._lock:
            return self._vectors.pop(name, None) is not None

    def rank(self, embedding) -> list[tuple[str, float]]:
        probe = normalise(embedding)
        with self._lock:
            items = list(self._vectors.items())
        ranked = [(name, float(1.0 - np.dot(probe, vector))) for name, vector in items]
        ranked.sort(key=lambda pair: pair[1])
        return ranked

    def distance(self, name: str, embedding) -> Optional[float]:
        """Cosine distance to one registered face (1:1), or None if it is not indexed."""
        with self._lock:
            vector = self._vectors.get(name)
        if vector is None:
            return None
        return float(1.0 - np.dot(normalise(embedding), vector))

    def identify(self, embedding, threshold: float, margin: float) -> dict[str, Any]:
        return decide(self.rank(embedding), threshold, margin)


def names_matching(names, pattern) -> list[str]:
    return [n for n in names if pattern.fullmatch(n)]


__all__ = ["FaceIndex", "decide", "normalise", "names_matching", "Optional"]
