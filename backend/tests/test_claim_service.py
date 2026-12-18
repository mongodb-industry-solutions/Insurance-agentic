import asyncio
import json
import sys

import httpx
import mongomock
import pytest

import claim_service
from agent_client import AgentClient, AgentUpstreamError
from claim_service import ClaimRunError, build_instruction, run_claim, validate_request

DESC = "A car hit a stopped school bus."


@pytest.fixture
def db(monkeypatch):
    d = mongomock.MongoClient()["insurance_claims"]
    monkeypatch.setattr(claim_service, "get_db", lambda: d)
    d.policies.insert_one({"policyId": "POL-2001", "customerId": "C1", "productCode": "PAP-2024-PLUS",
                           "status": "ACTIVE", "jurisdiction": {"state": "CO"}})
    d.customers.insert_one({"customerId": "C1", "firstName": "Luca", "lastName": "Napoli"})
    d.policy_documents.insert_one({"docId": "DOC-1", "title": "Pile-ups", "content": "Assign the lead."})
    return d


def agent_with(frames, on_call=None):
    def handler(request):
        if request.url.path.endswith("/oauth/token"):
            return httpx.Response(200, json={"access_token": "T"})
        if on_call:
            on_call(json.loads(request.content)["message"])
        body = "".join(f"data: {json.dumps(f)}\n\n" for f in frames).encode()
        return httpx.Response(200, content=body)
    return AgentClient(transport=httpx.MockTransport(handler))


def seed_claim(db, **over):
    claim = {"claimId": "CLM-2026-0001", "policyId": "POL-2001", "customerId": "C1", "status": "UNDER_REVIEW",
             "lossType": "OTHER_COLLISION", "coverageType": "COLLISION", "coverageCheck": {"policyActive": True},
             "assignedTo": {"handlerId": "H-007", "name": "Tom"}}
    claim.update(over)
    db.claims.insert_one(claim)
    db.image_claim_description.insert_one({
        "assessmentId": "ASM-0001", "claimId": "CLM-2026-0001", "imageDescription": DESC,
        "description": "s", "recommendation": ["r"], "claim_handler": "Tom",
        "evidence": {"policyDocs": [{"docId": "DOC-1", "score": 0.86}], "similarClaims": []},
        "agentRun": {"steps": [{"kind": "tool_call", "name": "get_policy", "at_ms": 5},
                               {"kind": "tool_result", "name": "get_policy", "at_ms": 9}]}})


OK_FRAMES = [{"chunk_type": "text", "content": "FINAL ANSWER CLM-2026-"}, {"chunk_type": "text", "content": "0001"},
             {"chunk_type": "done"}]


def test_instruction_has_the_three_facts():
    text = build_instruction("POL-2001", "a.jpg", f"  {DESC} ")
    assert text.splitlines()[0] == "Policy id: POL-2001"
    assert text.splitlines()[1] == "Image file: a.jpg"
    assert text.endswith(f"photo): {DESC}")


@pytest.mark.parametrize("desc", ["", "   ", "Error: GetRoleCredentials failed"])
def test_validate_rejects_bad_description(desc):
    with pytest.raises(ClaimRunError) as e:
        validate_request("POL-2001", "a.jpg", desc)
    assert e.value.status_code == 400


def test_unknown_policy_is_404_and_agent_not_called(db):
    called = []
    with pytest.raises(ClaimRunError) as e:
        asyncio.run(run_claim(agent_with(OK_FRAMES, called.append), "POL-NOPE", "a.jpg", DESC))
    assert e.value.status_code == 404 and not called


def test_success_returns_verified_claim_and_trace(db):
    seed_claim(db)
    sent = []
    out = asyncio.run(run_claim(agent_with(OK_FRAMES, sent.append), None, "bus.jpg", DESC))
    assert sent[0].startswith("Policy id: POL-2001\nImage file: bus.jpg")
    assert out["claimId"] == "CLM-2026-0001" and out["claim"]["status"] == "UNDER_REVIEW"
    assert out["customerName"] == "Luca Napoli" and "_id" in out and isinstance(out["_id"], str)
    t = out["trace"]
    assert t["retrieval"]["docId"] == "DOC-1" and t["retrieval"]["text"] == "Assign the lead."
    assert [s["kind"] for s in t["steps"]] == ["tool_call", "tool_result"]
    assert t["steps"][0]["args"] == {"policy_id": "POL-2001"}


def test_claim_the_agent_names_but_did_not_write_fails(db):
    with pytest.raises(ClaimRunError) as e:
        asyncio.run(run_claim(agent_with(OK_FRAMES), None, "a.jpg", DESC))
    assert e.value.status_code == 502 and "not found" in str(e.value)


def test_claim_for_another_policy_or_status_fails(db):
    seed_claim(db, policyId="POL-9999")
    with pytest.raises(ClaimRunError):
        asyncio.run(run_claim(agent_with(OK_FRAMES), None, "a.jpg", DESC))


def test_reply_without_claim_id_fails(db):
    frames = [{"chunk_type": "text", "content": "ERROR: Missing policy id."}]
    with pytest.raises(ClaimRunError) as e:
        asyncio.run(run_claim(agent_with(frames), None, "a.jpg", DESC))
    assert "ERROR" in e.value.details["agentReply"]


def test_error_frame_becomes_upstream_error(db):
    with pytest.raises(AgentUpstreamError):
        asyncio.run(run_claim(agent_with([{"chunk_type": "error", "content": "boom"}]), None, "a.jpg", DESC))
