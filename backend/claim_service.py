"""Run the hosted claims agent for one photo and return what the demo UI needs.

Flow: validate -> send the instruction -> read the stream -> verify by reading the claim back
from MongoDB -> build the response and the trace. The agent is the only writer of the claim;
the backend never trusts its "FINAL ANSWER" without finding the documents it says it wrote.
"""

from __future__ import annotations

import asyncio
import os
import re
import time
from datetime import datetime
from typing import Any

from bson import ObjectId
from pymongo import MongoClient
from pymongo.database import Database

from agent_client import AgentClient, AgentUpstreamError, FrameParser

DEFAULT_POLICY_ID = os.getenv("DEFAULT_POLICY_ID", "POL-2001")

# Instruction format the agent's intake step parses. Kept in one place.
INSTRUCTION = (
    "Policy id: {policy_id}\n"
    "Image file: {image_filename}\n"
    "This is the description of the accident (generated from the customer's photo): {image_description}"
)

_CLAIM_ID_RE = re.compile(r"CLM-\d{4}-\d{4,}")
# A failed vision step can hand over an error message instead of a description.
_VISION_ERROR_RE = re.compile(
    r"^\s*(error\b|exception\b|traceback)|GetRoleCredentials|botocore|ExpiredToken|AccessDenied", re.IGNORECASE
)


class ClaimRunError(Exception):
    """A failure with an HTTP status and a message the UI can show."""

    def __init__(self, message: str, status_code: int = 500, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.status_code = status_code
        self.details = details or {}


_client: MongoClient | None = None


def get_db() -> Database:
    global _client
    if _client is None:
        _client = MongoClient(os.getenv("MONGODB_URI"), serverSelectionTimeoutMS=10_000)
    return _client[os.getenv("DATABASE_NAME") or "insurance_claims"]


def build_instruction(policy_id: str, image_filename: str, image_description: str) -> str:
    return INSTRUCTION.format(
        policy_id=policy_id, image_filename=image_filename, image_description=image_description.strip()
    )


def serialize(value: Any) -> Any:
    """Make a Mongo document JSON-safe: ObjectId -> str, datetime -> ISO string."""
    if isinstance(value, dict):
        return {k: serialize(v) for k, v in value.items()}
    if isinstance(value, list):
        return [serialize(v) for v in value]
    if isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat() + ("Z" if value.tzinfo is None else "")
    return value


def validate_request(policy_id: str, image_filename: str, image_description: str) -> None:
    if not image_description or not image_description.strip():
        raise ClaimRunError("The image description is empty. Describe the photo first.", 400)
    if _VISION_ERROR_RE.search(image_description):
        raise ClaimRunError(
            "The image description is an error from the vision step, not a description: "
            + image_description.strip()[:200],
            400,
        )
    if not policy_id or not image_filename:
        raise ClaimRunError("policyId and imageFilename are required.", 400)


async def read_stream(client: AgentClient, message: str) -> tuple[str, list[dict[str, Any]]]:
    """Send the message, return (agent reply text, step frames). Raises on an error frame."""
    stream, _content_type, _session = await client.invoke_stream(message)
    parser = FrameParser()
    text: list[str] = []
    progress: list[dict[str, Any]] = []
    started = time.monotonic()

    def apply(frame: dict[str, Any]) -> None:
        kind = frame.get("chunk_type")
        content = frame.get("content")
        if kind == "text" and isinstance(content, str):
            text.append(content)
        elif kind in ("step", "progress") and content:
            progress.append({"label": str(content), "at_ms": int((time.monotonic() - started) * 1000)})
        elif kind == "error":
            raise AgentUpstreamError(str(content or frame.get("error") or frame.get("message") or "Agent run failed"))

    try:
        async for chunk in stream:
            for frame in parser.feed(chunk):
                apply(frame)
        for frame in parser.flush():
            apply(frame)
    finally:
        await stream.aclose()  # type: ignore[attr-defined]
    return "".join(text), progress


def _find_claim_id(reply: str) -> str | None:
    ids = _CLAIM_ID_RE.findall(reply)
    return ids[-1] if ids else None


def _verify_and_load(policy_id: str, image_description: str, claim_id: str | None, reply: str) -> dict[str, Any]:
    """Read back what the agent says it wrote. Returns the claim, assessment and customer."""
    db = get_db()
    fail = lambda why: ClaimRunError(  # noqa: E731
        f"The agent finished but no claim was recorded ({why}).", 502, {"agentReply": reply[:1000]}
    )
    if not claim_id:
        raise fail("no claim id in its reply")
    claim = db.claims.find_one({"claimId": claim_id})
    assessment = db.image_claim_description.find_one({"claimId": claim_id})
    if claim is None:
        raise fail(f"claim {claim_id} not found")
    if assessment is None:
        raise fail(f"assessment for {claim_id} not found")
    if claim.get("policyId") != policy_id or assessment.get("imageDescription") != image_description.strip():
        raise fail(f"claim {claim_id} does not belong to this request")
    if claim.get("status") != "UNDER_REVIEW":
        raise fail(f"claim {claim_id} has status {claim.get('status')}")
    customer = db.customers.find_one({"customerId": claim.get("customerId")}) or {}
    return {"claim": claim, "assessment": assessment, "customer": customer}


def _describe_step(step: dict[str, Any], claim: dict[str, Any], assessment: dict[str, Any], policy: dict[str, Any]) -> dict[str, Any]:
    """Enrich a stored step (kind, name, at_ms) with args or a result summary from stored data."""
    name, kind = step["name"], step["kind"]
    evidence = assessment.get("evidence") or {}
    state = (policy.get("jurisdiction") or {}).get("state")
    out: dict[str, Any] = {"kind": kind, "name": name, "at_ms": step.get("at_ms", 0)}
    if kind == "tool_call":
        args = {
            "get_policy": {"policy_id": claim.get("policyId")},
            "fetch_guidelines": {"product_code": policy.get("productCode"), "state": state},
            "find_similar_claims": {"description": (assessment.get("imageDescription") or "")[:80]},
            "list_claim_handlers": {"state": state},
            "create_claim": {
                "loss_type": claim.get("lossType"),
                "coverage_type": claim.get("coverageType"),
                "handler_id": (claim.get("assignedTo") or {}).get("handlerId"),
            },
        }.get(name)
        if args:
            out["args"] = args
    else:
        docs = ", ".join(f"{d['docId']} ({d['score']:.2f})" for d in evidence.get("policyDocs", []))
        similar = ", ".join(f"{c['claimId']} ({c.get('decision')})" for c in evidence.get("similarClaims", []))
        content = {
            "get_policy": f"{policy.get('status')} · {policy.get('productCode')} · {state} · "
            f"policyActive={((claim.get('coverageCheck') or {}).get('policyActive'))}",
            "fetch_guidelines": f"Best matches: {docs}" if docs else "No matching guidelines",
            "find_similar_claims": f"Precedent: {similar}" if similar else "No similar claims",
            "list_claim_handlers": f"Chosen: {(claim.get('assignedTo') or {}).get('name')}",
            "create_claim": f"{claim.get('claimId')} / {assessment.get('assessmentId')} · {claim.get('status')}",
        }.get(name)
        if content:
            out["content"] = content
    return out


def build_trace(loaded: dict[str, Any], progress: list[dict[str, Any]], total_ms: int) -> dict[str, Any]:
    """UI trace built from what the agent stored, not from the stream. Not saved in MongoDB."""
    claim, assessment = loaded["claim"], loaded["assessment"]
    db = get_db()
    policy = db.policies.find_one({"policyId": claim.get("policyId")}) or {}
    stored_steps = (assessment.get("agentRun") or {}).get("steps") or []
    steps = [_describe_step(s, claim, assessment, policy) for s in stored_steps if s.get("name")]

    retrieval = None
    docs = (assessment.get("evidence") or {}).get("policyDocs") or []
    if docs:
        best = docs[0]
        doc = db.policy_documents.find_one({"docId": best["docId"]}, {"title": 1, "content": 1}) or {}
        retrieval = {
            "docId": best["docId"],
            "title": doc.get("title"),
            "score": best.get("score"),
            "k": len(docs),
            "text": doc.get("content", ""),
        }
    return {"total_ms": total_ms, "retrieval": retrieval, "steps": steps, "progress": progress}


async def run_claim(
    client: AgentClient,
    policy_id: str | None,
    image_filename: str,
    image_description: str,
) -> dict[str, Any]:
    policy_id = policy_id or DEFAULT_POLICY_ID
    validate_request(policy_id, image_filename, image_description)

    # A typo'd policy id would cost a 15-30 s run and get a plausible answer about nothing.
    if await asyncio.to_thread(lambda: get_db().policies.find_one({"policyId": policy_id}, {"_id": 1})) is None:
        raise ClaimRunError(f"Policy {policy_id} not found.", 404)

    started = time.monotonic()
    reply, progress = await read_stream(client, build_instruction(policy_id, image_filename, image_description))
    total_ms = int((time.monotonic() - started) * 1000)

    loaded = await asyncio.to_thread(_verify_and_load, policy_id, image_description, _find_claim_id(reply), reply)
    trace = await asyncio.to_thread(build_trace, loaded, progress, total_ms)

    customer = loaded["customer"]
    response = serialize(loaded["assessment"])
    response["claim"] = serialize(loaded["claim"])
    response["customerName"] = " ".join(filter(None, [customer.get("firstName"), customer.get("lastName")])) or None
    response["trace"] = trace
    return response
