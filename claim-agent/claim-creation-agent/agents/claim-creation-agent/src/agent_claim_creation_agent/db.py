"""MongoDB and Voyage AI helpers shared by the claims tools.

These run inside the tool sandbox, so everything is read from environment
variables (`MONGODB_URI`, `DATABASE_NAME`, `VOYAGE_API_KEY`).
"""

from __future__ import annotations

import os
import re
from datetime import datetime, timezone
from typing import Any

import httpx
from pymongo import MongoClient
from pymongo.database import Database

DEFAULT_DATABASE = "insurance_claims"
VOYAGE_DIRECT_URL = "https://api.voyageai.com/v1/embeddings"
VOYAGE_ATLAS_URL = "https://ai.mongodb.com/v1/embeddings"
VOYAGE_DEFAULT_MODEL = "voyage-4-large"
EMBEDDING_DIMENSIONS = 1024

_client: MongoClient | None = None


def get_db() -> Database:
    """Return the claims database, creating the client on first use."""
    global _client
    uri = os.environ.get("MONGODB_URI", "")
    if not uri:
        raise RuntimeError("MONGODB_URI is not set")
    if _client is None:
        _client = MongoClient(uri, serverSelectionTimeoutMS=10_000, appname="claim-creation-agent")
    return _client[os.environ.get("DATABASE_NAME") or DEFAULT_DATABASE]


def embed_query(text: str) -> list[float]:
    """Embed a search query with the same model that embedded the stored data.

    The seed script embedded documents with input_type="document"; queries use "query".
    """
    api_key = os.environ.get("VOYAGE_API_KEY", "")
    if not api_key:
        raise RuntimeError("VOYAGE_API_KEY is not set")
    # Keys created in MongoDB Atlas start with "al-" and only work on MongoDB's endpoint.
    # Must match the endpoint seed_data/seed.py used. Override with VOYAGE_URL if needed.
    url = os.environ.get("VOYAGE_URL") or (
        VOYAGE_ATLAS_URL if api_key.startswith("al-") else VOYAGE_DIRECT_URL
    )
    response = httpx.post(
        url,
        headers={"Authorization": f"Bearer {api_key}"},
        json={
            "input": [text],
            "model": os.environ.get("VOYAGE_MODEL") or VOYAGE_DEFAULT_MODEL,
            "input_type": "query",
            "output_dimension": EMBEDDING_DIMENSIONS,
        },
        timeout=20,
    )
    response.raise_for_status()
    return response.json()["data"][0]["embedding"]


def utcnow() -> datetime:
    """Current time as a naive UTC datetime (what pymongo stores and returns by default)."""
    return datetime.now(timezone.utc).replace(microsecond=0, tzinfo=None)


def policy_in_force(policy: dict[str, Any], now: datetime | None = None) -> bool:
    """True when the policy is ACTIVE and today is inside its effective period.

    Computed in code, never by the model. A LAPSED policy is never in force.
    """
    now = now or utcnow()
    period = policy.get("effectivePeriod") or {}
    start, end = period.get("startDate"), period.get("endDate")
    if policy.get("status") != "ACTIVE" or start is None or end is None:
        return False
    return start <= now <= end


def base_product_code(product_code: str) -> str:
    """`PAP-2024-PLUS` -> `PAP-2024`. A product without a letter suffix is its own base."""
    return re.sub(r"-[A-Z]+$", "", product_code)


def next_sequence(collection: Any, field: str, prefix: str) -> int:
    """Next number for ids shaped `<prefix><4-digit sequence>` (for example `CLM-2026-0001`)."""
    last = (
        collection.find({field: {"$regex": f"^{re.escape(prefix)}\\d+$"}}, {field: 1, "_id": 0})
        .sort(field, -1)
        .limit(1)
    )
    for doc in last:
        return int(doc[field][len(prefix):]) + 1
    return 1
