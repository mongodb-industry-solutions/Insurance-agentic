"""Load the synthetic demo data into MongoDB Atlas.

Usage (from the repo root, with the backend environment active):

    python seed_data/seed.py            # loads, but refuses to touch non-empty collections
    python seed_data/seed.py --reset    # empties the 7 demo collections first, then loads

What it does
  1. Reads the *.json files in this folder (MongoDB Extended JSON, so dates become real dates).
  2. Creates embeddings with Voyage AI voyage-4-large (1024 dims) for
       policy_documents.content          -> contentEmbedding
       historical_claims.lossDescription -> lossEmbedding
  3. Inserts the documents and creates the regular and Atlas Vector Search indexes.

Needs only pymongo and python-dotenv, and a .env with: MONGODB_URI, DATABASE_NAME, VOYAGE_API_KEY
(optional: VOYAGE_MODEL, default voyage-4-large). The agent must embed its queries with the same model.
"""
import json
import os
import sys
import urllib.request
from pathlib import Path

from bson import json_util
from dotenv import load_dotenv
from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.operations import SearchIndexModel

HERE = Path(__file__).resolve().parent
load_dotenv(HERE.parent / "backend" / ".env")   # same settings as the backend
load_dotenv()


# Keys created in MongoDB Atlas (they start with "al-") only work on MongoDB's endpoint;
# keys created on voyageai.com work on api.voyageai.com. Override with VOYAGE_URL if needed.
_atlas_key = os.getenv("VOYAGE_API_KEY", "").startswith("al-")
VOYAGE_URL = os.getenv("VOYAGE_URL") or (
    "https://ai.mongodb.com/v1/embeddings" if _atlas_key else "https://api.voyageai.com/v1/embeddings"
)
VOYAGE_MODEL = os.getenv("VOYAGE_MODEL", "voyage-4-large")
EMBED_DIMS = 1024


def make_embedder():
    """Voyage AI embeddings over plain HTTPS (no SDK needed).

    Stored text uses input_type="document". The agent must embed queries with
    the same model and input_type="query".
    """
    api_key = os.getenv("VOYAGE_API_KEY")
    if not api_key:
        sys.exit("VOYAGE_API_KEY is not set")

    def embed(texts, batch=64):
        out = []
        for i in range(0, len(texts), batch):
            body = json.dumps({
                "input": texts[i:i + batch],
                "model": VOYAGE_MODEL,
                "input_type": "document",
                "output_dimension": EMBED_DIMS,
            }).encode()
            req = urllib.request.Request(
                VOYAGE_URL, data=body,
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.loads(resp.read())["data"]
            out.extend(item["embedding"] for item in sorted(data, key=lambda x: x["index"]))
        return out

    return embed


COLLECTIONS = [
    "customers", "claim_handlers", "policies", "policy_documents",
    "historical_claims", "claims", "image_claim_description",
]

# (collection, text field, embedding field)
EMBED = [
    ("policy_documents", "content", "contentEmbedding"),
    ("historical_claims", "lossDescription", "lossEmbedding"),
]

REGULAR_INDEXES = {
    "customers": [([("customerId", ASCENDING)], {"unique": True})],
    "claim_handlers": [([("handlerId", ASCENDING)], {"unique": True})],
    "policies": [([("policyId", ASCENDING)], {"unique": True}), ([("customerId", ASCENDING), ("status", ASCENDING)], {})],
    "policy_documents": [([("docId", ASCENDING)], {"unique": True})],
    "historical_claims": [([("claimId", ASCENDING)], {"unique": True})],
    "claims": [
        ([("claimId", ASCENDING)], {"unique": True}),
        ([("policyId", ASCENDING), ("status", ASCENDING)], {}),
        ([("assignedTo.handlerId", ASCENDING), ("status", ASCENDING)], {}),
    ],
    "image_claim_description": [([("claimId", ASCENDING), ("createdAt", DESCENDING)], {})],
}

VECTOR_INDEXES = {
    "policy_documents": ("policy_documents_index", "contentEmbedding",
                         ["productCode", "coverageType", "jurisdiction.state", "docType"]),
    "historical_claims": ("historical_claims_index", "lossEmbedding",
                          ["coverageType", "lossType", "jurisdiction.state", "outcome.decision"]),
}


def main():
    reset = "--reset" in sys.argv
    uri = os.getenv("MONGODB_URI")
    db_name = os.getenv("DATABASE_NAME", "insurance_claims")
    if not uri:
        sys.exit("MONGODB_URI is not set")

    db = MongoClient(uri)[db_name]
    print(f"Database: {db_name}")

    non_empty = [c for c in COLLECTIONS if db[c].estimated_document_count() > 0]
    if non_empty and not reset:
        sys.exit(f"These collections already have data: {non_empty}. Re-run with --reset to replace them.")

    # 1. Read the files and create ALL embeddings first, so a Voyage problem fails before anything is written
    embed = make_embedder()
    embed_spec = {c: (t, e) for c, t, e in EMBED}
    loaded = {}
    for name in COLLECTIONS:
        docs = json_util.loads((HERE / f"{name}.json").read_text(encoding="utf-8"))
        if name in embed_spec:
            text_key, emb_key = embed_spec[name]
            try:
                vectors = embed([d[text_key] for d in docs])
            except Exception as e:
                sys.exit(f"Could not create embeddings with Voyage ({type(e).__name__}): {e}\n"
                         f"Nothing was written to the database. Check VOYAGE_API_KEY and network access to {VOYAGE_URL}.")
            for d, v in zip(docs, vectors):
                d[emb_key] = v
                d["embeddingModel"] = VOYAGE_MODEL
            print(f"  embedded {len(docs)} x {name}.{text_key} ({len(vectors[0])} dims)")
        loaded[name] = docs

    # 2. Write
    if reset:
        for c in COLLECTIONS:
            db[c].delete_many({})
            print(f"  emptied {c}")
    for name, docs in loaded.items():
        if docs:
            db[name].insert_many(docs)
        print(f"  inserted {len(docs)} into {name}" + ("  (starts empty: the agent fills it)" if not docs else ""))
        for keys, opts in REGULAR_INDEXES.get(name, []):
            db[name].create_index(keys, **opts)

    for coll, (index_name, path, filters) in VECTOR_INDEXES.items():
        definition = {"fields": [{"type": "vector", "path": path, "numDimensions": EMBED_DIMS, "similarity": "cosine"}]
                      + [{"type": "filter", "path": f} for f in filters]}
        try:
            db[coll].create_search_index(SearchIndexModel(definition=definition, name=index_name, type="vectorSearch"))
            print(f"  vector index {index_name} requested on {coll} (it can take a minute to become queryable)")
        except Exception as e:  # index may already exist, or the tier may not allow it
            print(f"  could not create vector index {index_name} on {coll}: {e}")

    print("Done.")


if __name__ == "__main__":
    main()
