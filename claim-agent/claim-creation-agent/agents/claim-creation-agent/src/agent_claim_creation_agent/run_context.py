"""Run-context helpers: parse the caller's input and build evidence from real tool results.

Pure functions, no I/O. The graph uses them so that the facts stored on a claim (policy id,
photo description, filename, evidence, run summary) come from the caller and from tool results,
never from text the model wrote.
"""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any

from langchain_core.messages import BaseMessage, ToolMessage

_POLICY_RE = re.compile(r"Policy id:\s*(\S+)", re.IGNORECASE)
_FILE_RE = re.compile(r"Image file:\s*(\S+)", re.IGNORECASE)
_DESCRIPTION_RE = re.compile(r"description of the accident[^:\n]*:\s*(.+)", re.IGNORECASE | re.DOTALL)

# A failed vision step can hand over an error message instead of a description.
_ERROR_TEXT_RE = re.compile(
    r"^\s*(error\b|exception\b|traceback)|GetRoleCredentials|botocore|ExpiredToken|AccessDenied"
    r"|Unable to locate credentials",
    re.IGNORECASE,
)


def message_text(message: BaseMessage) -> str:
    content = message.content
    if isinstance(content, str):
        return content
    return "".join(b.get("text", "") for b in content if isinstance(b, dict))


def parse_input(text: str) -> dict[str, str]:
    """Extract policy id, image filename and photo description from the first user message."""
    policy = _POLICY_RE.search(text)
    filename = _FILE_RE.search(text)
    description = _DESCRIPTION_RE.search(text)
    return {
        "policy_id": policy.group(1) if policy else "",
        "image_filename": filename.group(1) if filename else "",
        "image_description": description.group(1).strip() if description else "",
    }


def looks_like_submission(text: str) -> bool:
    """True when the message is a claim submission (any of the three markers is present).

    Anything else is ordinary conversation and goes straight to the model.
    """
    return bool(_POLICY_RE.search(text) or _FILE_RE.search(text) or _DESCRIPTION_RE.search(text))


def messages_since(messages: list[BaseMessage], message_id: str | None) -> list[BaseMessage]:
    """Messages from the submission message onward (the current run), or all if not found."""
    for i, m in enumerate(messages):
        if message_id and m.id == message_id:
            return messages[i:]
    return messages


def validate_input(parsed: dict[str, str]) -> str | None:
    """Return an error message when the run must not start, else None."""
    if not parsed["policy_id"]:
        return "Missing policy id. Send 'Policy id: <id>' in the first message."
    if not parsed["image_filename"]:
        return "Missing image file name. Send 'Image file: <name>' in the first message."
    description = parsed["image_description"]
    if not description:
        return "The image description is empty. Run the vision step first."
    if _ERROR_TEXT_RE.search(description):
        return f"The image description looks like an error from the vision step, not a description: {description[:200]}"
    return None


def make_run_key(first_message_id: str | None, text: str) -> str:
    """Stable key for one run, so `create_claim` writes at most one claim per run."""
    return first_message_id or hashlib.sha256(text.encode()).hexdigest()[:32]


def _tool_json(message: ToolMessage) -> dict[str, Any]:
    text = message_text(message)
    try:
        data = json.loads(text)
    except (TypeError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def build_evidence(messages: list[BaseMessage]) -> dict[str, list[dict[str, Any]]]:
    """Evidence from the tool results of this run: best score per docId, and similar claims."""
    best: dict[str, float] = {}
    similar: dict[str, dict[str, Any]] = {}
    for m in messages:
        if not isinstance(m, ToolMessage):
            continue
        data = _tool_json(m)
        if m.name == "fetch_guidelines":
            for r in data.get("results", []):
                doc_id, score = r.get("docId"), r.get("score")
                if doc_id and score is not None and score > best.get(doc_id, float("-inf")):
                    best[doc_id] = score
        elif m.name == "find_similar_claims":
            for r in data.get("results", []):
                claim_id = r.get("claimId")
                if claim_id and claim_id not in similar:
                    similar[claim_id] = {
                        "claimId": claim_id,
                        "score": r.get("score"),
                        "decision": (r.get("outcome") or {}).get("decision"),
                    }
    return {
        "policyDocs": [
            {"docId": d, "score": s} for d, s in sorted(best.items(), key=lambda kv: kv[1], reverse=True)
        ],
        "similarClaims": list(similar.values()),
    }


def claim_created(messages: list[BaseMessage]) -> str | None:
    """The claim id if `create_claim` already succeeded in this run."""
    for m in messages:
        if isinstance(m, ToolMessage) and m.name == "create_claim":
            claim_id = _tool_json(m).get("claim_id")
            if claim_id:
                return claim_id
    return None
