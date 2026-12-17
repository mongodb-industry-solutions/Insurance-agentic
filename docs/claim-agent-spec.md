# Claims agent: specification

Everything needed to rebuild the claims agent in an external platform (for example the Atlas agent engine). It uses the new data model ([data-model.md](data-model.md)) and the seed data in [../seed_data/](../seed_data/). Every example value below comes from that seed data.

## 1. What the agent does

A customer uploads a photo of vehicle damage. A separate **vision agent** turns the photo into a text description. The **claims agent** (this spec) takes that description and:

1. looks up the customer's **policy** and checks whether it is in force,
2. searches **policy wording and claims guidelines** by meaning (vector search),
3. searches **past claims** by meaning, to see how similar situations were decided,
4. **creates the claim** in `claims` and saves its **assessment** (summary, recommended next steps, evidence) in `image_claim_description`,
5. **assigns the claim to a claims handler** chosen from `claim_handlers`.

The agent prepares the decision. A **human handler makes it**. The agent never approves or denies a claim: it sets the status to `UNDER_REVIEW` and recommends next steps.

```
Photo ──> Vision agent ──> description ──┐
                                         v
                             ┌───────────────────────┐
 customers/policies <────────│                       │
 policy_documents (vectors) <│     CLAIMS AGENT      │──> claims
 historical_claims (vectors)<│                       │──> image_claim_description
 claim_handlers <────────────│                       │
                             └───────────────────────┘
                                         │
                                         v
                              Human handler reviews
```

## 2. Input

The caller sends the agent three things.

| Field | Type | Source | Example |
|---|---|---|---|
| `policyId` | string | The customer or policy chosen in the UI. The demo UI currently fixes this to Luca Napoli, `POL-2001` | `"POL-2001"` |
| `imageDescription` | string | Output of the vision agent (streamed text) | `"Several vehicles have collided in a chain on a multi-lane road. A white SUV is wedged between a dark sedan and a pickup, with front and rear damage on at least three vehicles."` |
| `imageFilename` | string | The uploaded photo's name | `"pile_up.jpg"` |

The agent must **not** invent or guess `policyId`, the filename or the vision description. They are facts supplied by the caller and are copied into the stored documents as they are.

The current demo backend keeps the description in a global variable and exposes `POST /runAgent` with no body. The new agent should take these three fields explicitly. If your platform only lets you pass a prompt, pass them in the first user message:

```
Policy id: POL-2001
Image file: pile_up.jpg
This is the description of the accident (generated from the customer's photo): <description>
```

## 3. Data the agent reads and writes

| Collection | Access | Used for |
|---|---|---|
| `policies` | read | The customer's contract: status, product, state, coverages, deductibles, limits, exclusions |
| `customers` | read | Customer name for display (joined through `policies.customerId`) |
| `policy_documents` | read (vector search) | Policy wording and claims guidelines |
| `historical_claims` | read (vector search) | Precedent: closed claims and their outcomes |
| `claim_handlers` | read | Choosing who to assign |
| `claims` | **write** (insert) | The new claim case |
| `image_claim_description` | **write** (insert) | The agent's assessment of this photo |

Database: `insurance_claims` (the `DATABASE_NAME` environment variable).

### Embeddings

Vector search needs the query embedded with the same model that embedded the data: **Voyage AI `voyage-4-large`, 1024 dimensions, cosine similarity.** The seed script embedded the stored text with `input_type = "document"`. Embed the agent's **query** text with `input_type = "query"` (`output_dimension = 1024`). The embedding call goes to `https://api.voyageai.com/v1/embeddings` with `VOYAGE_API_KEY`. If you change the embedding model, re-embed `policy_documents.content` and `historical_claims.lossDescription` and rebuild the two indexes.

## 4. Tools

The agent has five tools. Names are suggestions; keep the behaviour.

### 4.1 `get_policy(policy_id)`

Read the policy.

```js
db.policies.findOne({ policyId: "POL-2001" })
```

Return to the model a summary, not the whole document:

```json
{
  "policyId": "POL-2001",
  "productCode": "PAP-2024-PLUS",
  "state": "CO",
  "status": "ACTIVE",
  "in_force_today": true,
  "lapsedAt": null,
  "gracePeriodDays": 15,
  "vehicle": { "brand": "Mazda", "model": "CX-5", "year": 2022, "value": 28000 },
  "coverages": [
    { "coverageType": "COLLISION", "limit": 28000, "deductible": 500 },
    { "coverageType": "COMPREHENSIVE", "limit": 28000, "deductible": 250 },
    { "coverageType": "LIABILITY_BODILY_INJURY", "limit": 100000, "deductible": 0 },
    { "coverageType": "LIABILITY_PROPERTY_DAMAGE", "limit": 50000, "deductible": 0 },
    { "coverageType": "RENTAL_REIMBURSEMENT", "limit": 1200, "deductible": 0 },
    { "coverageType": "ROADSIDE_ASSISTANCE", "limit": 0, "deductible": 0 }
  ],
  "exclusions": ["RACING", "COMMERCIAL_DELIVERY_USE", "INTENTIONAL_DAMAGE"]
}
```

`in_force_today` is computed in code, not by the model: `status == "ACTIVE"` **and** today is inside `effectivePeriod.startDate .. endDate`. A `LAPSED` policy (for example `POL-2005`, lapsed `2026-10-01`) is never in force.

If the policy doesn't exist, return an error and stop. Don't create a claim.

### 4.2 `fetch_guidelines(query, product_code, state)`

Vector search over policy wording and claims guidelines. Returns the top 3 chunks with their scores. The agent may call it more than once with different questions.

```js
db.policy_documents.aggregate([
  { $vectorSearch: {
      index: "policy_documents_index",
      path: "contentEmbedding",
      queryVector: <embedding of query>,        // 1024 dims
      filter: {
        productCode: { $in: ["PAP-2024", "PAP-2024-PLUS"] },     // the base product, plus the policy's own product
        "jurisdiction.state": { $in: ["ALL", "CO"] }              // chunks for every state, plus the policy's state
      },
      numCandidates: 50,
      limit: 3
  } },
  { $project: { _id: 0, docId: 1, title: 1, content: 1, score: { $meta: "vectorSearchScore" } } }
])
```

- Pre-filter rules: `productCode` is the policy's product and its base product (`PAP-2024-PLUS` also includes `PAP-2024`). `jurisdiction.state` is `"ALL"` plus the policy's state. Do **not** filter on `coverageType`: many chunks have it `null`, and a filter would drop them. Let the semantic ranking handle it.
- The index `policy_documents_index` has `contentEmbedding` as the vector field and `productCode`, `coverageType`, `jurisdiction.state` and `docType` as filter fields.

Example result for the pile-up description:

```json
[
  { "docId": "PAP-2024-COLL-03", "title": "Multi-vehicle collisions and pile-ups", "score": 0.86,
    "content": "For collisions involving three or more vehicles, assign the claim to the complex claims lead. Establish the sequence of impacts from photographs, witness statements and the police report before deciding liability. ..." },
  { "docId": "PAP-2024-COLL-01", "title": "Collision coverage: scope and deductible", "score": 0.78, "content": "..." }
]
```

### 4.3 `find_similar_claims(description)`

Vector search over past closed claims, returning how they were decided.

```js
db.historical_claims.aggregate([
  { $vectorSearch: {
      index: "historical_claims_index",
      path: "lossEmbedding",
      queryVector: <embedding of description>,
      numCandidates: 50,
      limit: 3
  } },
  { $project: { _id: 0, claimId: 1, lossType: 1, coverageType: 1, lossDescription: 1, outcome: 1,
                score: { $meta: "vectorSearchScore" } } }
])
```

Index `historical_claims_index` has `lossEmbedding` as the vector field, and `coverageType`, `lossType`, `jurisdiction.state` and `outcome.decision` as filter fields. Example result:

```json
{ "claimId": "HC-2024-0102", "lossType": "MULTI_VEHICLE_PILE_UP", "score": 0.84,
  "outcome": { "decision": "PARTIALLY_APPROVED", "reasonCodes": ["COVERED_PERIL", "SHARED_LIABILITY"],
               "rationale": "Liability was split between two drivers after the police report. Collision cover paid the policyholder's own damage and recovered 60 percent from the other insurers.",
               "amountPaid": 8800, "cycleTimeDays": 47 } }
```

Use the results as precedent only. A past decision never overrides the policy.

### 4.4 `list_claim_handlers(state)`

```js
db.claim_handlers.find(
  { active: true, jurisdictions: { $in: ["CO", "ALL"] } },
  { _id: 0 }
)
```

Returns handlers with `handlerId`, `name`, `role`, `specialties`, `jurisdictions` and `openClaims` (current workload). The model picks one (see section 6).

### 4.5 `create_claim(loss_type, coverage_type, summary, recommendation, handler_id)`

The only write tool. Call it **once**, last. It needs the model's judgement for five fields; everything else is filled in by the tool from the run context and the database.

**From the model:**

| Argument | Type | Rules |
|---|---|---|
| `loss_type` | enum | `REAR_END_COLLISION`, `MULTI_VEHICLE_PILE_UP`, `TYRE_BLOWOUT_SINGLE_VEHICLE`, `WEATHER_RELATED_COLLISION`, `HAIL_DAMAGE`, `PEDESTRIAN_STRUCK`, `SCHOOL_BUS_COLLISION`, `OTHER_COLLISION` |
| `coverage_type` | enum | `COLLISION`, `COMPREHENSIVE`, `LIABILITY_BODILY_INJURY`, `LIABILITY_PROPERTY_DAMAGE` |
| `summary` | string | Short accident summary (1 to 2 sentences) |
| `recommendation` | string[] | Short next steps, grounded in policy, guidelines and precedent. Always an array. Don't mention "the claim adjuster". |
| `handler_id` | string | A `handlerId` returned by `list_claim_handlers` |

**From the tool (never from the model):**

| Field | Source |
|---|---|
| `policyId`, `customerId`, `vehicle` | The stored policy for the run's `policyId` |
| `imageDescription`, filename | The run input |
| `claimId` | `CLM-<year>-<4-digit sequence>`, for example `CLM-2026-0001`. Must be unique |
| `assessmentId` | `ASM-<4-digit sequence>`, for example `ASM-0001` |
| `handler name` | Looked up from `claim_handlers` by `handler_id`. Reject an unknown id |
| `coverageCheck` | Computed from the policy (below) |
| `status`, `timeline`, dates, `channel` | Set by the tool |

**Coverage check is computed in code, not decided by the model:**

```
policyActive    = policy in force today (status ACTIVE and inside the effective period)
cov             = the policy's coverage entry whose coverageType == coverage_type (or none)
coverageApplies = (cov exists) AND policyActive
deductible      = cov.deductible, limit = cov.limit   (null if no cov)
notes           = one sentence, one of:
  not in force → "Policy status is LAPSED; it is not in force. Do not pay until a coverage specialist reviews it."
  no cover     → "No COLLISION cover on the policy schedule."
  covered      → "COLLISION is on the schedule. Deductible 500, limit 28000."
```

**Writes two documents** (insert both):

```js
db.image_claim_description.insertOne({ ...assessment })   // see section 8.2
db.claims.insertOne({ ...claim })                          // see section 8.1
```

Returns `{ "claim_id": "CLM-2026-0001", "assessment_id": "ASM-0001" }`.

## 5. Workflow (in order)

```
1  get_policy(policyId)
2  Decide loss_type and coverage_type from the description
3  fetch_guidelines(query about the accident and the cover)
   └─ if the policy is not in force, or has no cover for this loss:
      fetch_guidelines again with a query about that issue
4  find_similar_claims(description)
5  list_claim_handlers(policy.state)  ──> choose the best handler
6  create_claim(...)                  ──> writes claims + image_claim_description
7  Final reply: "FINAL ANSWER <claimId>"
```

Steps 3 and 4 are independent and may run in parallel. Step 5 needs step 1's state. Step 6 needs everything before it. Allow up to ~30 agent steps in total (the original ran with a limit of 15, which is tight with five tools).

After step 6, the **orchestrator code** (not the model) fills in the evidence and the run summary on the assessment:

```js
db.image_claim_description.updateOne({ assessmentId: "ASM-0001" }, { $set: {
  evidence: {
    policyDocs:    [ { docId: "PAP-2024-COLL-03", score: 0.86 } ],           // best score per docId, from all fetch_guidelines calls
    similarClaims: [ { claimId: "HC-2024-0102", score: 0.84, decision: "PARTIALLY_APPROVED" } ]
  },
  agentRun: { visionModel, agentModel, toolCalls, durationMs, steps: [ { kind, name, at_ms } ] }
} })
```

Doing it from the tool results guarantees the evidence is real, not something the model wrote.

## 6. Decision rules

These come from the guideline chunks in `policy_documents`. The agent should follow them, and they are also what the seed data is designed to demonstrate.

| Situation | What the agent should do | Source chunk |
|---|---|---|
| Policy not in force (`LAPSED`, expired, outside the 15-day grace period) | `coverageApplies = false`. First recommendation: do not pay; refer to a coverage specialist (`H-030`) to confirm the lapse date and consider reinstatement. | `PAP-2024-EXCL-01` |
| Coverage type not on the schedule | Say so in the first recommendation. Do not recommend payment under that cover. | `PAP-2024-COLL-01` |
| 3+ vehicles | Assign the complex claims lead. Pay the policyholder's own damage under collision without waiting for the liability outcome. Request the police report. Reserve subrogation. | `PAP-2024-COLL-03` |
| Third party at fault | Verify cover and the deductible, ask for photos, driver statement and dash-cam, open subrogation. | `PAP-2024-COLL-02` |
| Tyre failure or mechanical breakdown causing a collision | Collision damage is covered. The failed tyre itself is excluded as wear and tear. | `PAP-2024-EXCL-02` |
| Weather (rain, snow, ice) causing a collision with a vehicle or object | It's a **collision** loss, not comprehensive. Comprehensive covers hail, flood, falling objects, theft, glass. | `PAP-2024-COMP-01` |
| Injury to a person, including pedestrians | `coverage_type = LIABILITY_BODILY_INJURY`. Escalate to a bodily injury adjuster within 24 hours. Never admit fault. | `PAP-2024-LIAB-01`, `GUIDE-CLAIMS-02` |
| Other vehicle is a commercial or public-service vehicle (school bus, delivery van) | Property damage liability; loss-of-use claims may be added. | `PAP-2024-LIAB-02` |
| California policy | Acknowledge within 15 days; accept or deny within 40 days. | `REG-CA-01` |
| Inconsistent statements, damage that doesn't match the impact, repeat claimants | Flag as fraud indicators and refer to the special investigations unit (do not deny). | `GUIDE-CLAIMS-02` |
| Repair estimate over 75% of vehicle value | Treat as a total loss. | `GUIDE-CLAIMS-01` |

**Choosing the handler.** Pick the handler whose `specialties` best match the loss and whose `jurisdictions` cover the state. If several fit, prefer the lower `openClaims`.

| Case | Handler (seed data) |
|---|---|
| Multi-vehicle, property damage liability, subrogation | `H-007` Tom Eriksen |
| Collision, comprehensive (CO, UT, TX) | `H-014` Mark Scout |
| Bodily injury, medical payments (FL, TX, CA) | `H-021` Priya Raman |
| Coverage disputes, lapsed policies (WA, CA, OR) | `H-030` Grace Lindholm |

## 7. System prompt

Use this (it is the current prompt, rewritten for the new tools, with the spacing fixed):

```
You are a claims assistant for an insurance company. A customer has uploaded a photo of vehicle damage and you receive
the policy id and a text description of the photo. Your job is to create the claim and prepare it for a human claim handler.
You have these tools: get_policy, fetch_guidelines, find_similar_claims, list_claim_handlers, create_claim. Work in this order.
1) Call get_policy with the policy id. Note the status, whether it is in force, the product code, the state and the coverages.
2) Decide the loss type and the coverage type that applies to the accident.
3) Call fetch_guidelines with a query about the accident and the cover. If the policy is not in force, or has no cover for this loss,
   call fetch_guidelines again with a query about that issue.
4) Call find_similar_claims with the accident description to get precedent.
5) Call list_claim_handlers with the policy state and choose the handler whose specialties and workload fit best.
6) Call create_claim exactly once. The summary is a short description of the accident. The recommendation is a list of short
   next steps grounded in the policy, the guidelines and the precedent, and it must not mention the claim adjuster. If the policy
   is not in force or the cover does not apply, say so in the first step and do not recommend payment.
Do not invent policy details, ids or guideline text: use only what the tools return. Be concise.
When create_claim succeeds, reply with FINAL ANSWER followed by the claim id.
```

Model settings: Claude (the Atlas agent template calls it through the AI gateway), `temperature = 0`, native tool calling. A text-only "tool calls" format will not work: the model must be given real tool definitions.

## 8. Output

### 8.1 `claims` document (created)

```json
{
  "claimId": "CLM-2026-0001",
  "policyId": "POL-2001",
  "customerId": "CUST-2001",
  "status": "UNDER_REVIEW",
  "lossType": "MULTI_VEHICLE_PILE_UP",
  "coverageType": "COLLISION",
  "lossDate": { "$date": "2026-12-09T08:12:00Z" },
  "reportedAt": { "$date": "2026-12-09T08:12:00Z" },
  "channel": "WEB_DEMO",
  "vehicle": { "vehicleId": "JM3KFBCM0N0111001", "brand": "Mazda", "model": "CX-5", "year": 2022 },
  "images": [ { "imageId": "IMG-1", "filename": "pile_up.jpg", "contentType": "image/jpeg", "storageRef": "sample_photos/pile_up.jpg" } ],
  "assignedTo": { "handlerId": "H-007", "name": "Tom Eriksen", "assignedAt": { "$date": "2026-12-09T09:00:00Z" } },
  "latestAssessmentId": "ASM-0001",
  "coverageCheck": { "policyActive": true, "coverageApplies": true, "deductible": 500, "limit": 28000,
                     "notes": "COLLISION is on the schedule. Deductible 500, limit 28000." },
  "decision": { "by": null, "decision": null, "decidedAt": null, "rationale": null },
  "timeline": [
    { "at": { "$date": "2026-12-09T08:12:00Z" }, "actor": "CUSTOMER", "event": "SUBMITTED" },
    { "at": { "$date": "2026-12-09T08:13:10Z" }, "actor": "AGENT", "event": "ASSESSMENT_CREATED" },
    { "at": { "$date": "2026-12-09T09:00:00Z" }, "actor": "AGENT", "event": "ASSIGNED_TO_H-007" }
  ],
  "createdAt": { "$date": "2026-12-09T08:12:00Z" },
  "updatedAt": { "$date": "2026-12-09T09:00:00Z" }
}
```

`decision` stays empty: only the human handler fills it. Dates must be real BSON dates, not strings.

### 8.2 `image_claim_description` document (created)

```json
{
  "assessmentId": "ASM-0001",
  "claimId": "CLM-2026-0001",
  "imageId": "IMG-1",
  "date": { "$date": "2026-12-09T08:13:10Z" },
  "imageDescription": "Several vehicles have collided in a chain on a multi-lane road. A white SUV is wedged between a dark sedan and a pickup, with front and rear damage on at least three vehicles. No emergency services are visible yet.",
  "description": "Multi-vehicle pile-up involving at least three vehicles. The policyholder's Mazda has front and rear damage. Fault is not yet established.",
  "recommendation": [
    "Confirm collision cover is on the schedule and record the 500 dollar deductible.",
    "Request the police report and statements to establish the sequence of impacts.",
    "Pay the policyholder's own damage under collision without waiting for the liability outcome.",
    "Assign to the complex claims lead and reserve subrogation rights."
  ],
  "claim_handler": "Tom Eriksen",
  "evidence": {
    "policyDocs":    [ { "docId": "PAP-2024-COLL-03", "score": 0.86 }, { "docId": "PAP-2024-COLL-01", "score": 0.78 } ],
    "similarClaims": [ { "claimId": "HC-2024-0102", "score": 0.84, "decision": "PARTIALLY_APPROVED" } ]
  },
  "agentRun": { "visionModel": "claude-sonnet", "agentModel": "claude-sonnet", "toolCalls": 5, "durationMs": 19400,
                "steps": [ { "kind": "tool_call", "name": "get_policy", "at_ms": 2100 } ] },
  "createdAt": { "$date": "2026-12-09T08:13:10Z" }
}
```

### 8.3 Response returned to the UI

The demo frontend reads the assessment document plus a `trace`. Return the stored assessment (with `_id` as a string and dates as ISO strings), and add:

```json
{
  "...": "all fields of image_claim_description above",
  "claim": { "... the full claims document ..." },
  "customerName": "Luca Napoli",
  "trace": {
    "total_ms": 19400,
    "retrieval": { "docId": "PAP-2024-COLL-03", "title": "Multi-vehicle collisions and pile-ups", "score": 0.86, "k": 3, "text": "For collisions involving three or more vehicles..." },
    "steps": [
      { "kind": "tool_call",   "name": "get_policy", "args": { "policy_id": "POL-2001" }, "at_ms": 2100 },
      { "kind": "tool_result", "name": "get_policy", "content": "{\"policyId\":\"POL-2001\", ...}", "at_ms": 2400 }
    ]
  }
}
```

- `trace` is **not stored** in MongoDB. It is built from the run.
- **Fields the current UI reads:** `description`, `recommendation`, `claim_handler`, `date`, `trace.retrieval.score`, `trace.retrieval.text`, `trace.steps[]` (`kind`, `name`, `args` or `content`, `at_ms`), `trace.total_ms`. Keep these names, or the demo screen and the Behind-the-scenes "Latest run" view will show blanks.
- The current frontend does not yet show `claim.claimId`, `claim.status`, `claim.coverageCheck`, `claim.assignedTo` or `customerName`. The response should include them so the UI can be extended without another backend change.

## 9. Worked examples

### Example A: covered claim (the standard path)

**Input:** `policyId = POL-2001`, `pile_up.jpg`, the description from section 2.

| Step | Tool | What comes back |
|---|---|---|
| 1 | `get_policy("POL-2001")` | Active, `PAP-2024-PLUS`, CO, COLLISION deductible 500 / limit 28000 |
| 2 | (model) | `loss_type = MULTI_VEHICLE_PILE_UP`, `coverage_type = COLLISION` |
| 3 | `fetch_guidelines("multi-vehicle pile-up collision cover and liability", "PAP-2024-PLUS", "CO")` | `PAP-2024-COLL-03` (0.86), `PAP-2024-COLL-01` (0.78) |
| 4 | `find_similar_claims(description)` | `HC-2024-0102` (0.84): partially approved, liability shared |
| 5 | `list_claim_handlers("CO")` | Mark Scout, Tom Eriksen, ... → pick `H-007` (complex claims lead) |
| 6 | `create_claim(...)` | `CLM-2026-0001` / `ASM-0001`, status `UNDER_REVIEW`, `coverageApplies = true` |

**Output:** the documents in section 8.

### Example B: lapsed policy (the agent must not recommend payment)

**Input:** `policyId = POL-2005` (Emily Brooks, `PAP-2024`, WA, status `LAPSED`, lapsed `2026-10-01`), `school_bus.jpeg`, description: *"A passenger car has struck the side of a stopped yellow school bus. The car's front is crushed and the bus has panel damage."*

| Step | Result |
|---|---|
| `get_policy` | `status = LAPSED`, `in_force_today = false`, `lapsedAt = 2026-10-01`, `gracePeriodDays = 15` |
| (model) | `loss_type = SCHOOL_BUS_COLLISION`, `coverage_type = COLLISION` |
| `fetch_guidelines` (loss) | `PAP-2024-LIAB-02` (school bus, loss of use) |
| `fetch_guidelines` (policy status, because it's not in force) | `PAP-2024-EXCL-01` (0.89): cover ends after the grace period; refer to a coverage specialist |
| `find_similar_claims` | `HC-2025-0106` (denied, policy lapsed), `HC-2025-0107` (school bus, approved) |
| `list_claim_handlers("WA")` | pick `H-030` Grace Lindholm (coverage specialist, WA) |
| `create_claim` | `coverageCheck = { policyActive: false, coverageApplies: false, notes: "Policy status is LAPSED; it is not in force. Do not pay until a coverage specialist reviews it." }` |

**Expected first recommendation:** *"Do not authorise payment yet: the policy lapsed on 2026-10-01 and the loss is after the 15-day grace period."*

### Example C: injury claim

`POL-2004` (Daniel Okafor, FL, `PAP-2024`, **no collision cover**), `pedestrian-accident.jpg`. Expect `PEDESTRIAN_STRUCK`, `LIABILITY_BODILY_INJURY`, handler `H-021` (Priya Raman, bodily injury, FL), and a first recommendation to escalate to a bodily injury adjuster within 24 hours and not to discuss fault. Precedent: `HC-2025-0105`.

### Expected behaviour for all five sample photos

| Photo | Policy | Loss type | Coverage | Handler | Key point |
|---|---|---|---|---|---|
| `pile_up.jpg` | POL-2001 | `MULTI_VEHICLE_PILE_UP` | COLLISION | H-007 | Pay own damage, reserve subrogation |
| `tyre_blowout.jpeg` | POL-2002 | `TYRE_BLOWOUT_SINGLE_VEHICLE` | COLLISION | H-014 | Tyre excluded, collision damage covered |
| `adverse_weather.jpeg` | POL-2003 | `WEATHER_RELATED_COLLISION` | COLLISION | H-030 | Collision, not comprehensive; California timelines |
| `pedestrian-accident.jpg` | POL-2004 | `PEDESTRIAN_STRUCK` | LIABILITY_BODILY_INJURY | H-021 | Escalate within 24 hours |
| `school_bus.jpeg` | POL-2005 | `SCHOOL_BUS_COLLISION` | COLLISION | H-030 | Lapsed: do not pay |

## 10. Errors and edge cases

| Situation | Behaviour |
|---|---|
| Unknown `policyId` | Stop. Return an error. Create nothing. |
| `imageDescription` empty, or it is an error message from the vision step | Stop with a clear error. **Do not run the agent on an error string.** The current backend does (the `Error: …GetRoleCredentials…` text became the "description"), so guard against it. |
| Vector search returns nothing | Continue. Tell the model "No matching guidelines found" and recommend manual review. |
| Model picks an unknown `handler_id` | Reject it and let the model retry with an id from `list_claim_handlers`. |
| The run ends without `create_claim` succeeding | Return an error that includes the tools called and the last model reply. Do not return a half-built claim. |
| `create_claim` called twice | Must not create two claims. Make the run idempotent, or only allow one successful call. |
| Both inserts must succeed together | Write `image_claim_description` and `claims` together. If the second insert fails, remove the first. |

## 11. Configuration

| Setting | Value |
|---|---|
| `MONGODB_URI` | Atlas connection string |
| `DATABASE_NAME` | `insurance_claims` |
| Collections | `customers`, `claim_handlers`, `policies`, `policy_documents`, `historical_claims`, `claims`, `image_claim_description` |
| Vector indexes | `policy_documents_index`, `historical_claims_index` (both `numDimensions: 1024`, `cosine`) |
| Embedding model | `voyage-4-large` (Voyage AI), 1024 dims. `VOYAGE_API_KEY`, optional `VOYAGE_MODEL` |
| Agent model | Claude via `LLM_API_KEY` (see `llm.py` in the agent project). The earlier version used Bedrock (`BEDROCK_MODEL_HAIKU`) |
| Vision model | Claude Sonnet on Bedrock (`BEDROCK_MODEL_SONNET`), already working, **not part of this agent** |
| AWS | Only needed by the vision step (Bedrock). The claims agent itself does not call AWS |

The old variables `COLLECTION_NAME`, `COLLECTION_NAME_2` and `CHAT_HISTORY_COLLECTION` are no longer used; collection names are fixed as above.

## 12. What changes compared with the current agent

| | Current agent | New agent |
|---|---|---|
| Tools | `fetch_guidelines`, `persist_data`, `clean_chat_history` | `get_policy`, `fetch_guidelines`, `find_similar_claims`, `list_claim_handlers`, `create_claim` |
| Policy check | None | Looks up the customer's real coverages and status |
| Guideline search | Whole collection, top 1, field `description` | Pre-filtered by product and state, top 3, field `content` |
| Precedent | None | Vector search over `historical_claims` |
| Handler | Model invents a name | Chosen from `claim_handlers` |
| Output collections | `processed_claims` | `claims` + `image_claim_description` |
| Coverage decision | None | `coverageCheck`, computed in code |
| `chat_history` | Cleared at the end | Not used (the collection is dropped) |
