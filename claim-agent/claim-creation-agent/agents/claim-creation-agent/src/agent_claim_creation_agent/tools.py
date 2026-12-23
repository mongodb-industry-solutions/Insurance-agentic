"""Tool definitions for the Claims agent.

Five tools, all remote (they run in the tool sandbox):

    get_policy -> fetch_guidelines / find_similar_claims -> list_claim_handlers -> create_claim

`create_claim` is the only write. Its run-context arguments (`policy_id`, `image_description`,
`image_filename`, `run_key`, `evidence`, `agent_run`) are not visible to the model: the graph
fills them from the run input and from earlier tool results (see `run_context.py`).
"""

from __future__ import annotations

import json
import mimetypes
from typing import Any, Literal

from agent_engine_sdk_langgraph import App
from pymongo.errors import DuplicateKeyError

from agent_claim_creation_agent.db import (
    base_product_code,
    embed_query,
    get_db,
    next_sequence,
    policy_in_force,
    utcnow,
)

LossType = Literal[
    "REAR_END_COLLISION",
    "MULTI_VEHICLE_PILE_UP",
    "TYRE_BLOWOUT_SINGLE_VEHICLE",
    "WEATHER_RELATED_COLLISION",
    "HAIL_DAMAGE",
    "PEDESTRIAN_STRUCK",
    "SCHOOL_BUS_COLLISION",
    "OTHER_COLLISION",
]
CoverageType = Literal[
    "COLLISION",
    "COMPREHENSIVE",
    "LIABILITY_BODILY_INJURY",
    "LIABILITY_PROPERTY_DAMAGE",
]

# Names of the arguments that the graph injects into create_claim. Hidden from the model.
INJECTED_CREATE_CLAIM_ARGS = (
    "policy_id",
    "image_description",
    "image_filename",
    "run_key",
    "evidence",
    "agent_run",
)

TOP_K = 3
NUM_CANDIDATES = 50


def _json(payload: Any) -> str:
    return json.dumps(payload, default=str)


def _error(message: str, **extra: Any) -> str:
    return _json({"error": message, **extra})


def _coverage_check(policy: dict[str, Any], coverage_type: str) -> dict[str, Any]:
    """Coverage check, computed from the stored policy. The model has no say in it."""
    active = policy_in_force(policy)
    cov = next((c for c in policy.get("coverages", []) if c.get("coverageType") == coverage_type), None)
    deductible = cov.get("deductible") if cov else None
    limit = cov.get("limit") if cov else None
    if not active:
        notes = (
            f"Policy status is {policy.get('status')}; it is not in force. "
            "Do not pay until a coverage specialist reviews it."
        )
    elif cov is None:
        notes = f"No {coverage_type} cover on the policy schedule."
    else:
        notes = f"{coverage_type} is on the schedule. Deductible {deductible}, limit {limit}."
    return {
        "policyActive": active,
        "coverageApplies": cov is not None and active,
        "deductible": deductible,
        "limit": limit,
        "notes": notes,
    }


def register(app: App) -> None:
    @app.tool(is_local=False)
    def get_policy(policy_id: str) -> str:
        """Look up the customer's policy: status, product, state, vehicle, coverages with
        deductibles and limits, and exclusions. `in_force_today` is computed from the status and
        the effective period. If the policy does not exist the result has an `error`: stop and do
        not create a claim."""
        policy = get_db().policies.find_one({"policyId": policy_id}, {"_id": 0})
        if policy is None:
            return _error(f"Policy {policy_id} not found. Do not create a claim.")
        vehicle = policy.get("vehicle") or {}
        billing = policy.get("billing") or {}
        return _json(
            {
                "policyId": policy["policyId"],
                "productCode": policy.get("productCode"),
                "state": (policy.get("jurisdiction") or {}).get("state"),
                "status": policy.get("status"),
                "in_force_today": policy_in_force(policy),
                "lapsedAt": billing.get("lapsedAt"),
                "gracePeriodDays": billing.get("gracePeriodDays"),
                "vehicle": {k: vehicle.get(k) for k in ("brand", "model", "year", "value")},
                "coverages": [
                    {k: c.get(k) for k in ("coverageType", "limit", "deductible")}
                    for c in policy.get("coverages", [])
                ],
                "exclusions": policy.get("exclusions", []),
            }
        )

    @app.tool(is_local=False)
    def fetch_guidelines(query: str, product_code: str, state: str) -> str:
        """Semantic search over policy wording and claims guidelines. Returns the top 3 chunks
        with their scores. Pass the policy's product code and state so only the relevant wording
        is searched. Call it again with a different question if you need to, for example about
        a lapsed policy or a cover that is missing."""
        pipeline = [
            {
                "$vectorSearch": {
                    "index": "policy_documents_index",
                    "path": "contentEmbedding",
                    "queryVector": embed_query(query),
                    "filter": {
                        "productCode": {"$in": sorted({base_product_code(product_code), product_code})},
                        "jurisdiction.state": {"$in": ["ALL", state]},
                    },
                    "numCandidates": NUM_CANDIDATES,
                    "limit": TOP_K,
                }
            },
            {
                "$project": {
                    "_id": 0,
                    "docId": 1,
                    "title": 1,
                    "content": 1,
                    "score": {"$meta": "vectorSearchScore"},
                }
            },
        ]
        results = list(get_db().policy_documents.aggregate(pipeline))
        if not results:
            return _json({"results": [], "message": "No matching guidelines found. Recommend manual review."})
        return _json({"results": results})

    @app.tool(is_local=False)
    def find_similar_claims(description: str) -> str:
        """Semantic search over past closed claims, returning how similar situations were
        decided. Use the results as precedent only: a past decision never overrides the policy."""
        pipeline = [
            {
                "$vectorSearch": {
                    "index": "historical_claims_index",
                    "path": "lossEmbedding",
                    "queryVector": embed_query(description),
                    "numCandidates": NUM_CANDIDATES,
                    "limit": TOP_K,
                }
            },
            {
                "$project": {
                    "_id": 0,
                    "claimId": 1,
                    "lossType": 1,
                    "coverageType": 1,
                    "lossDescription": 1,
                    "outcome": 1,
                    "score": {"$meta": "vectorSearchScore"},
                }
            },
        ]
        results = list(get_db().historical_claims.aggregate(pipeline))
        if not results:
            return _json({"results": [], "message": "No similar past claims found."})
        return _json({"results": results})

    @app.tool(is_local=False)
    def list_claim_handlers(state: str) -> str:
        """List the active claim handlers who cover the policy's state, with their role,
        specialties and current workload (`openClaims`). Choose the one whose specialties best
        match the loss; if several fit, prefer the lower `openClaims`."""
        handlers = list(
            get_db()
            .claim_handlers.find({"active": True, "jurisdictions": {"$in": [state, "ALL"]}}, {"_id": 0})
            .sort("openClaims", 1)
        )
        return _json({"handlers": handlers})

    # create_claim writes two documents and is idempotent per run (run_key), so it is safe to
    # re-run if the platform loses the runner while it executes.
    @app.tool(is_local=False, timeout=60, on_unknown_outcome="rerun")
    def create_claim(
        loss_type: LossType,
        coverage_type: CoverageType,
        summary: str,
        recommendation: list[str],
        handler_id: str,
        policy_id: str = "",
        image_description: str = "",
        image_filename: str = "",
        run_key: str = "",
        evidence: dict[str, Any] | None = None,
        agent_run: dict[str, Any] | None = None,
    ) -> str:
        """Create the claim and save the assessment. Call this exactly once, last.

        loss_type: the kind of accident. coverage_type: the cover that applies to it.
        summary: a short description of the accident (1 to 2 sentences).
        recommendation: a list of short next steps grounded in the policy, the guidelines and the
        precedent. If the policy is not in force or the cover does not apply, say so in the first
        step and do not recommend payment. Never mention the claim adjuster.
        handler_id: a handlerId returned by list_claim_handlers.

        The claim is created with status UNDER_REVIEW. A human handler makes the decision.
        Returns the claim id and assessment id."""
        if not (policy_id and image_description and image_filename):
            return _error(
                "There is no claim submission in this conversation (policy id, photo description "
                "and image file are missing). No claim was created."
            )
        db = get_db()

        if run_key:
            existing = db.claims.find_one({"agentRunKey": run_key}, {"claimId": 1, "latestAssessmentId": 1})
            if existing:
                return _json(
                    {
                        "claim_id": existing["claimId"],
                        "assessment_id": existing["latestAssessmentId"],
                        "note": "Claim already created for this run; nothing new was written.",
                    }
                )

        policy = db.policies.find_one({"policyId": policy_id}, {"_id": 0})
        if policy is None:
            return _error(f"Policy {policy_id!r} not found. No claim was created.")
        if not recommendation:
            return _error("recommendation must be a non-empty list of next steps.")

        handler = db.claim_handlers.find_one({"handlerId": handler_id, "active": True}, {"_id": 0})
        if handler is None:
            valid = [h["handlerId"] for h in db.claim_handlers.find({"active": True}, {"handlerId": 1, "_id": 0})]
            return _error(
                f"Unknown handler_id {handler_id!r}. Choose one returned by list_claim_handlers.",
                valid_handler_ids=valid,
            )

        now = utcnow()
        vehicle = policy.get("vehicle") or {}
        agent_run = agent_run or {}
        content_type = mimetypes.guess_type(image_filename)[0] or "image/jpeg"

        # Ids must be unique. The sequence is max + 1, so retry if another run took the number.
        for _ in range(5):
            claim_id = f"CLM-{now.year}-{next_sequence(db.claims, 'claimId', f'CLM-{now.year}-'):04d}"
            assessment_id = f"ASM-{next_sequence(db.image_claim_description, 'assessmentId', 'ASM-'):04d}"

            assessment = {
                "assessmentId": assessment_id,
                "claimId": claim_id,
                "imageId": "IMG-1",
                "date": now,
                "imageDescription": image_description,
                "description": summary,
                "recommendation": recommendation,
                "claim_handler": handler["name"],
                "evidence": evidence or {"policyDocs": [], "similarClaims": []},
                "agentRun": agent_run,
                "createdAt": now,
            }
            claim = {
                "claimId": claim_id,
                "policyId": policy["policyId"],
                "customerId": policy["customerId"],
                "status": "UNDER_REVIEW",
                "lossType": loss_type,
                "coverageType": coverage_type,
                "lossDate": now,
                "reportedAt": now,
                "channel": "WEB_DEMO",
                "vehicle": {k: vehicle.get(k) for k in ("vehicleId", "brand", "model", "year")},
                "images": [
                    {
                        "imageId": "IMG-1",
                        "filename": image_filename,
                        "contentType": content_type,
                        "storageRef": f"sample_photos/{image_filename}",
                    }
                ],
                "assignedTo": {"handlerId": handler["handlerId"], "name": handler["name"], "assignedAt": now},
                "latestAssessmentId": assessment_id,
                "coverageCheck": _coverage_check(policy, coverage_type),
                "decision": {"by": None, "decision": None, "decidedAt": None, "rationale": None},
                "timeline": [
                    {"at": now, "actor": "CUSTOMER", "event": "SUBMITTED"},
                    {"at": now, "actor": "AGENT", "event": "ASSESSMENT_CREATED"},
                    {"at": now, "actor": "AGENT", "event": f"ASSIGNED_TO_{handler['handlerId']}"},
                ],
                "agentRunKey": run_key or None,
                "createdAt": now,
                "updatedAt": now,
            }

            # Both inserts succeed together: if the claim fails, remove the assessment.
            try:
                db.image_claim_description.insert_one(assessment)
            except DuplicateKeyError:
                continue
            try:
                db.claims.insert_one(claim)
            except DuplicateKeyError:
                db.image_claim_description.delete_one({"assessmentId": assessment_id})
                continue
            except Exception:
                db.image_claim_description.delete_one({"assessmentId": assessment_id})
                raise
            return _json({"claim_id": claim_id, "assessment_id": assessment_id})

        return _error("Could not allocate a unique claim id. No claim was created.")
