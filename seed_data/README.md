# Synthetic seed data

All names, ids, policy wording and claims here are made up for the demo. The regulatory text is simplified and isn't legal advice. The design is in [../docs/data-model.md](../docs/data-model.md).

| File | Docs | Contents |
|---|---|---|
| `customers.json` | 5 | Luca Napoli (CO), Marcus Hale (TX), Sofia Alvarez (CA), Daniel Okafor (FL), Emily Brooks (WA) |
| `claim_handlers.json` | 4 | Mark Scout, Priya Raman, Tom Eriksen, Grace Lindholm, each with specialties and jurisdictions |
| `policies.json` | 5 | One per customer. Products `PAP-2024` and `PAP-2024-PLUS` |
| `policy_documents.json` | 13 | Policy wording and claims guideline chunks. Embeddings are added by `seed.py` |
| `historical_claims.json` | 8 | Closed claims with outcomes (precedent). Embeddings are added by `seed.py` |
| `claims.json` | 0 | **Empty on purpose.** The agent creates a claim from each photo |
| `image_claim_description.json` | 0 | **Empty on purpose.** The agent writes its output here |

The first five collections are what the agent knows. `claims` and `image_claim_description` are what it produces.

## What each sample photo should produce

Submit each photo against its policy (the demo UI is Luca / POL-2001, so the others need the customer or policy to be passed in).

| Photo | Customer / policy | What the agent should find |
|---|---|---|
| `pile_up.jpg` | Luca / POL-2001 | Multi-vehicle pile-up. Collision is covered. Assign the complex claims lead (guideline C-3, precedent HC-2024-0102) |
| `tyre_blowout.jpeg` | Marcus / POL-2002 | Collision damage is covered but the failed tyre is excluded (EXCL-02, HC-2025-0103) |
| `adverse_weather.jpeg` | Sofia / POL-2003 | A weather collision is a collision loss, not comprehensive. California timelines apply (COMP-01, REG-CA-01) |
| `pedestrian-accident.jpg` | Daniel / POL-2004 | Injury: escalate within 24 hours to a bodily injury adjuster. Liability applies; the policy has no collision cover |
| `school_bus.jpeg` | Emily / POL-2005 | **The policy has lapsed** (2026-10-01), so don't pay. Refer to a coverage specialist (EXCL-01, HC-2025-0106) |

Joins the agent makes: `claims.policyId -> policies`, `policies.customerId -> customers`, `claims.assignedTo.handlerId -> claim_handlers`, `image_claim_description.evidence.* -> policy_documents.docId / historical_claims.claimId`.

The dates are in 2026 so the policies are in force today (December 2026), except POL-2005, which lapsed on 2026-10-01.

## Loading it

```bash
# from the repo root, with .env containing MONGODB_URI, DATABASE_NAME and VOYAGE_API_KEY
python seed_data/seed.py            # refuses to run if the collections already have data
python seed_data/seed.py --reset    # empties these 7 collections first
```

The script needs only `pymongo` and `python-dotenv`, plus `VOYAGE_API_KEY` in the `.env` (optional `VOYAGE_MODEL`, default `voyage-4-large`). It creates the Voyage AI embeddings (1024 dimensions, `input_type="document"`), inserts everything, and creates the regular indexes plus two Atlas Vector Search indexes: `policy_documents_index` and `historical_claims_index`. Vector indexes take a minute or so to become queryable.

The date fields use MongoDB Extended JSON (`{"$date": ...}`), so use `seed.py`, or `mongoimport --jsonArray`, rather than a plain JSON import.
