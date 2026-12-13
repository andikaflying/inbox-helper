"""Loads the directive and the client's data files (company config, candidates, salary ranges)."""

import csv
import os
from dataclasses import dataclass
from pathlib import Path

# working_file/backend/app/data.py -> project root is three levels above this folder.
ROOT = Path(__file__).resolve().parents[3]
DATA_DIR = Path(os.getenv("DATA_DIR", ROOT / "own_file"))
DIRECTIVE_PATH = Path(os.getenv("DIRECTIVE_PATH", ROOT / "Final directive.md"))

# The part of the directive that tells the AI how to behave. Everything above this
# heading describes the app itself and is not meant for the model.
DIRECTIVE_START = "## AI Tool Explanation"


def _read_csv(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8-sig") as f:
        return [{k.strip(): (v or "").strip() for k, v in row.items()} for row in csv.DictReader(f)]


@dataclass(frozen=True)
class KnowledgeBase:
    directive: str
    company_config: str
    salary_csv: str
    candidates: dict[str, dict[str, str]]  # keyed by lower-cased email
    roles: dict[str, dict[str, str]]  # keyed by role_id

    def find_candidate(self, email: str) -> dict[str, str] | None:
        return self.candidates.get(email.strip().lower())

    def find_role(self, role_id: str) -> dict[str, str] | None:
        return self.roles.get(role_id)


def load_knowledge_base() -> KnowledgeBase:
    directive = DIRECTIVE_PATH.read_text(encoding="utf-8")
    start = directive.find(DIRECTIVE_START)
    if start != -1:
        directive = directive[start + len(DIRECTIVE_START):]

    candidates = {r["email"].lower(): r for r in _read_csv(DATA_DIR / "candidate_status.csv")}
    roles = {r["role_id"]: r for r in _read_csv(DATA_DIR / "salary_range.csv")}

    return KnowledgeBase(
        directive=directive.strip(),
        company_config=(DATA_DIR / "company_config.md").read_text(encoding="utf-8").strip(),
        salary_csv=(DATA_DIR / "salary_range.csv").read_text(encoding="utf-8").strip(),
        candidates=candidates,
        roles=roles,
    )


def parse_messages_csv(raw: bytes) -> list[dict[str, str]]:
    """Parse an uploaded candidate_messages.csv. Requires sender_email and message_body."""
    text = raw.decode("utf-8-sig")
    reader = csv.DictReader(text.splitlines())
    fields = {f.strip() for f in (reader.fieldnames or [])}
    missing = {"sender_email", "message_body"} - fields
    if missing:
        raise ValueError(f"CSV is missing required column(s): {', '.join(sorted(missing))}")

    messages = []
    for i, row in enumerate(reader, 1):
        row = {k.strip(): (v or "").strip() for k, v in row.items() if k}
        if not row.get("message_body"):
            continue
        row.setdefault("message_id", f"MSG-{i:03d}")
        if not row["message_id"]:
            row["message_id"] = f"MSG-{i:03d}"
        messages.append(row)
    return messages
