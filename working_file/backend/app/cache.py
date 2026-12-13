"""Saves AI results on disk so the same message is never paid for twice.

The key is a hash of the full request (model, effort, system prompt with the directive and
data files, candidate record, message). If any of those change, the key changes and the
message is sent to the AI again.
"""

import hashlib
import json
import os
from pathlib import Path

CACHE_DIR = Path(os.getenv("RESULT_CACHE_DIR", Path(__file__).resolve().parents[1] / ".cache" / "results"))


def cache_key(params: dict) -> str:
    return hashlib.sha256(json.dumps(params, sort_keys=True).encode()).hexdigest()


def get(key: str) -> dict | None:
    path = CACHE_DIR / f"{key}.json"
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return None


def put(key: str, result: dict) -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    (CACHE_DIR / f"{key}.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
