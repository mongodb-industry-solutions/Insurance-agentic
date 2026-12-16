# Data model (draft v1)

Database: `insurance_claims`

## Overview

| Collection | Purpose | Written by | Read by agent | Vector index |
|---|---|---|---|---|
| `customers` | Who submits claims | seed / core system | via `get_policy` | no |
| `claim_handlers` | Real people claims can be assigned to | seed / HR | assignment | no |
| `policies` | A customer's contract: parties, vehicle, coverages, limits, deductibles, billing | seed / core system | `get_policy` | no |
| `policy_documents` | Policy wording and guideline text, chunked, with embeddings (the RAG knowledge) | ingestion script | `fetch_guidelines` | yes |
| `historical_claims` | Closed claims with outcome and reasoning (precedent) | seed / core system | `find_similar_claims` | yes |
| `claims` | The claim case (system of record). **Created by the agent** from the photo | agent (`create_claim`) | UI, handler | no |
| `image_claim_description` | The agent's output for one photo: description, recommendation, evidence, trace. Renamed from `processed_claims` | agent (`create_claim`) | UI | no |

`chat_history` is dropped: nothing writes to it, and the agent only ever deletes from it.

How they relate:

```
customers 1──* policies 1──* claims 1──* image_claim_description
                  │             │
                  │             └── assignedTo ──> claim_handlers
policy_documents  ┘ (matched by productCode / coverageType / jurisdiction)
historical_claims   (matched by meaning of the loss description)
```

Convention: business ids are strings (`policyId`, `claimId`); dates are BSON `Date`, never strings; money is `Double`/`Int` in the policy currency.

---

## customers

```js
{
  _id: ObjectId,
  customerId: "CUST-2001",
  firstName: "Rachel", lastName: "Nguyen",
  dateOfBirth: ISODate("1990-03-12"),
  contact: { email: "...", phone: "...", preferredChannel: "EMAIL" },
  address: { line1: "...", city: "Denver", state: "CO", postalCode: "80202", country: "US" },
  createdAt: ISODate, updatedAt: ISODate
}
```

## claim_handlers

```js
{
  _id: ObjectId,
  handlerId: "H-014",
  name: "Mark Scout",
  role: "SENIOR_ADJUSTER",
  specialties: ["COLLISION", "THEFT"],
  jurisdictions: ["CO", "UT"],
  openClaims: 7,
  active: true
}
```

## policies

Same shape as your reference policy, so it can be shared with your other demo. Additions are marked `+`.

```js
{
  _id: ObjectId,
  policyId: "POL-2001",
  customerId: "CUST-2001",
  policyType: "PERSONAL_AUTO",
  productCode: "PAP-2024",           // joins to policy_documents.productCode
  status: "ACTIVE",                  // ACTIVE | LAPSED | CANCELLED | EXPIRED
  jurisdiction: { state: "CO", country: "US" },
  effectivePeriod: { startDate: ISODate, endDate: ISODate, termMonths: 12 },  // + dates as BSON dates
  parties: [ { partyId, role: "POLICYHOLDER", isPrimary, firstName, lastName, dateOfBirth, licenseYears } ],
  vehicle: { vehicleId /* VIN */, brand, model, year, value, primaryUse, antiTheftDevice },
  coverages: [
    { coverageCode: "COLL", coverageType: "COLLISION", limit: 28000, deductible: 500, annualPremium: 610 }
  ],
  exclusions: ["RACING", "COMMERCIAL_USE"],   // +
  premium: { annualPremium, paymentFrequency, paymentMethod, outstandingBalance, discounts: [], surcharges: [] },
  billing: { nextDueDate, gracePeriodDays, lapsedAt },
  agentId, agencyId, channel,
  claimsSummary: { openClaims: 0, totalClaims: 1, lastClaimAt: ISODate },     // + (computed pattern)
  createdAt, updatedAt
}
```

Dropped `traceAnchor` (it belongs to your other demo's decision traces; add it back if you want it here).

## policy_documents (what the agent reads)

One document per **chunk** of policy wording or internal claims guideline, not per customer. Metadata is stored next to the text, so retrieval can be filtered before the vector match.

```js
{
  _id: ObjectId,
  docId: "PAP-2024-COLL-03",
  sourceDocument: "Personal Auto Policy Wording 2024",
  docType: "POLICY_WORDING",         // POLICY_WORDING | CLAIMS_GUIDELINE | ENDORSEMENT | FAQ
  productCode: "PAP-2024",
  coverageType: "COLLISION",         // null if it applies to all coverages
  jurisdiction: { state: "CO", country: "US" },   // or state: "ALL"
  version: "2024-06",
  effectiveFrom: ISODate, effectiveTo: null,
  section: "Section 3 - Collision",
  title: "Collision: third party at fault",
  content: "Where a third party is at fault, verify cover, record the excess and ...",
  contentEmbedding: [ /* 1024 floats, Cohere embed-english-v3 */ ],
  embeddingModel: "cohere.embed-english-v3",
  tags: ["third-party", "rear-end"],
  createdAt, updatedAt
}
```

Vector index `policy_documents_index`:

```json
{ "fields": [
  { "type": "vector", "path": "contentEmbedding", "numDimensions": 1024, "similarity": "cosine" },
  { "type": "filter", "path": "productCode" },
  { "type": "filter", "path": "coverageType" },
  { "type": "filter", "path": "jurisdiction.state" },
  { "type": "filter", "path": "docType" }
] }
```

Note: the current code uses the field names `description` and `descriptionEmbedding` and the index `description_index`. Either keep those names or update `agent_tools.py` (`text_key`, `embedding_key`, `INDEX_NAME`).

## historical_claims (precedent)

```js
{
  _id: ObjectId,
  claimId: "HC-2023-04412",
  policyId: "POL-1188", productCode: "PAP-2024", jurisdiction: { state: "CO" },
  lossType: "REAR_END_COLLISION",
  coverageType: "COLLISION",
  lossDescription: "Delivery van struck a stationary sedan at a red light. Rear bumper and boot lid damaged.",
  lossEmbedding: [ /* 1024 floats */ ],
  lossDate: ISODate, reportedAt: ISODate, closedAt: ISODate,
  vehicle: { brand, model, year },
  severity: "MODERATE",              // MINOR | MODERATE | MAJOR | TOTAL_LOSS
  thirdPartyAtFault: true,
  injuries: false,
  outcome: {
    decision: "APPROVED",            // APPROVED | PARTIALLY_APPROVED | DENIED
    reasonCodes: ["COVERED_PERIL", "DEDUCTIBLE_APPLIED"],
    rationale: "Collision cover applied; third party liable, subrogation started.",
    amountClaimed: 4200, amountPaid: 3700, deductibleApplied: 500,
    subrogationRecovered: 3200,
    cycleTimeDays: 9
  },
  handlerId: "H-014",
  fraudFlag: false,
  createdAt
}
```

Vector index `historical_claims_index` on `lossEmbedding` (1024, cosine), with filters on `coverageType`, `lossType`, `jurisdiction.state` and `outcome.decision`.

## claims (created by the agent)

The seed data leaves this collection empty. When a photo is submitted, the agent builds the claim: it identifies the policy and customer, classifies `lossType` and `coverageType` from the description, fills `coverageCheck` from `get_policy`, picks `assignedTo` from `claim_handlers`, and sets `status` to `UNDER_REVIEW`. The only inputs it receives are the photo's description and the customer or policy ids.

```js
{
  _id: ObjectId,
  claimId: "CLM-2026-000123",
  policyId: "POL-2001",
  customerId: "CUST-2001",
  status: "UNDER_REVIEW",   // SUBMITTED | AGENT_PROCESSING | UNDER_REVIEW | APPROVED | DENIED | CLOSED
  lossType: "REAR_END_COLLISION",
  coverageType: "COLLISION",
  lossDate: ISODate, reportedAt: ISODate,
  channel: "WEB_DEMO",
  vehicle: { vehicleId, brand, model, year },
  images: [ { imageId: "IMG-1", filename: "pile_up.jpg", contentType: "image/jpeg", storageRef: "s3://..." } ],
  assignedTo: { handlerId: "H-014", name: "Mark Scout", assignedAt: ISODate },
  latestAssessmentId: ObjectId,       // -> image_claim_description._id
  coverageCheck: {                    // filled by get_policy
    policyActive: true, coverageApplies: true,
    deductible: 500, limit: 28000, notes: "..."
  },
  decision: { by: null, decision: null, decidedAt: null, rationale: null },   // the human decision
  timeline: [
    { at: ISODate, actor: "CUSTOMER", event: "SUBMITTED" },
    { at: ISODate, actor: "AGENT", event: "ASSESSMENT_CREATED", ref: "..." }
  ],
  createdAt, updatedAt
}
```

## image_claim_description (renamed from processed_claims)

One document per agent run on one photo. It holds the original fields so the UI keeps working, plus provenance.

```js
{
  _id: ObjectId,
  claimId: "CLM-2026-000123",         // link to claims
  imageId: "IMG-1",
  date: ISODate,                      // was a string
  imageDescription: "A white delivery van has hit the rear of ...",   // vision-model output
  description: "Rear-end collision on a wet road ...",                // agent's accident summary
  recommendation: ["Confirm the policy includes collision cover ...", "..."],   // always an array
  claim_handler: "Mark Scout",        // keep for UI; use assignedTo on claims for the real assignment
  evidence: {
    policyDocs: [ { docId: "PAP-2024-COLL-03", score: 0.83 } ],
    similarClaims: [ { claimId: "HC-2023-04412", score: 0.79, decision: "APPROVED" } ]
  },
  agentRun: {
    visionModel: "claude-sonnet", agentModel: "claude-sonnet",
    toolCalls: 4, durationMs: 18200,
    steps: [ { kind: "tool_call", name: "fetch_guidelines", at_ms: 3200 } ]
  },
  createdAt
}
```

---

## Indexes (non-vector)

```js
db.customers.createIndex({ customerId: 1 }, { unique: true })
db.policies.createIndex({ policyId: 1 }, { unique: true })
db.policies.createIndex({ customerId: 1, status: 1 })
db.policy_documents.createIndex({ docId: 1 }, { unique: true })
db.historical_claims.createIndex({ claimId: 1 }, { unique: true })
db.claims.createIndex({ claimId: 1 }, { unique: true })
db.claims.createIndex({ policyId: 1, status: 1 })
db.claims.createIndex({ "assignedTo.handlerId": 1, status: 1 })
db.image_claim_description.createIndex({ claimId: 1, createdAt: -1 })
db.claim_handlers.createIndex({ handlerId: 1 }, { unique: true })
```

## What the agent would do with this

Tools after the change:

1. `get_policy(policyId)`: coverage, limit, deductible, exclusions, status. This is a plain lookup.
2. `fetch_guidelines(query, productCode, coverageType, state)`: vector search over `policy_documents`, prefiltered.
3. `find_similar_claims(description, coverageType)`: vector search over `historical_claims`, returning the outcomes of the top matches.
4. `create_claim(...)`: the agent's output. It inserts the new `claims` document (classification, coverage check, assignment, timeline) and the `image_claim_description` document (description, recommendation, evidence, run trace) that points back to it via `claimId`.

The recommendation is then grounded in three things: the customer's actual coverage, the policy wording, and how similar past claims were decided.

## Open questions

- Is a demo-level `customers` collection enough, or should the three demo customers ship with the repo as seed data?
- Assignment: the agent picks `assignedTo` from `claim_handlers` using specialties, jurisdiction and workload (proposed). Say if you want a fixed rule instead.
- Where do photos live? `storageRef` assumes object storage, but the demo currently doesn't keep the image.
