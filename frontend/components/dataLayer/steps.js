// Everything the Behind-the-scenes view renders derives from this data.
// Collection names, field names and index names come from the data model (docs/data-model.md) and the
// seed data (seed_data/). Document *values* are illustrative samples taken from that seed data.

export const CATS = {
  reference: { label: "Reference data", color: "#3D4F58", tint: "#E8EDEB", tintStrong: "#C1C7C6" },
  knowledge: { label: "Knowledge", color: "#00684A", tint: "#E3FCF7", tintStrong: "#C0FAE6" },
  claim: { label: "Claim record", color: "#944F01", tint: "#FEF7DB", tintStrong: "#FFEC9E" },
  flight: { label: "In flight (not stored)", color: "#1254B7", tint: "#E1F7FF", tintStrong: "#C3E7FE" },
};

export const COLLECTIONS = [
  { id: "customers", name: "customers", cat: "reference" },
  { id: "policies", name: "policies", cat: "reference" },
  { id: "handlers", name: "claim_handlers", cat: "reference" },
  { id: "policyDocs", name: "policy_documents", cat: "knowledge" },
  { id: "history", name: "historical_claims", cat: "knowledge" },
  { id: "claims", name: "claims", cat: "claim" },
  { id: "assessments", name: "image_claim_description", cat: "claim" },
];

const DB = "insurance_claims";

const CUSTOMER = {
  _id: "6670a1c2e4b0a1b2c3d4e501",
  customerId: "CUST-2001",
  firstName: "Luca", lastName: "Napoli",
  address: { city: "Denver", state: "CO", country: "US" },
  contact: { email: "luca.napoli@example.com", preferredChannel: "EMAIL" },
};

const POLICY = {
  _id: "6670a1c2e4b0a1b2c3d4e511",
  policyId: "POL-2001",
  customerId: "CUST-2001",
  productCode: "PAP-2024-PLUS",
  status: "ACTIVE",
  jurisdiction: { state: "CO", country: "US" },
  vehicle: { brand: "Mazda", model: "CX-5", year: 2022, value: 28000 },
  coverages: [
    { coverageType: "COLLISION", limit: 28000, deductible: 500 },
    { coverageType: "COMPREHENSIVE", limit: 28000, deductible: 250 },
    "... 3 more",
  ],
  exclusions: ["RACING", "COMMERCIAL_DELIVERY_USE", "INTENTIONAL_DAMAGE"],
};

const HANDLER = {
  _id: "6670a1c2e4b0a1b2c3d4e521",
  handlerId: "H-007",
  name: "Tom Eriksen",
  role: "COMPLEX_CLAIMS_LEAD",
  specialties: ["MULTI_VEHICLE", "LIABILITY_PROPERTY_DAMAGE", "SUBROGATION"],
  jurisdictions: ["ALL"],
  openClaims: 5,
};

const POLICY_DOC = {
  _id: "6670a1c2e4b0a1b2c3d4e531",
  docId: "PAP-2024-COLL-03",
  docType: "CLAIMS_GUIDELINE",
  productCode: "PAP-2024",
  coverageType: "COLLISION",
  jurisdiction: { state: "ALL" },
  title: "Multi-vehicle collisions and pile-ups",
  content:
    "For collisions involving three or more vehicles, assign the claim to the complex claims lead. Establish the sequence of impacts before deciding liability...",
  contentEmbedding: [0.0132, -0.0418, 0.0907, "... 1021 more values"],
};

const HISTORICAL = {
  _id: "6670a1c2e4b0a1b2c3d4e541",
  claimId: "HC-2024-0102",
  lossType: "MULTI_VEHICLE_PILE_UP",
  coverageType: "COLLISION",
  lossDescription:
    "A chain-reaction collision on a highway involving five vehicles in heavy traffic. The policyholder's pickup was hit from behind and pushed into the car ahead.",
  lossEmbedding: [0.0211, -0.0734, 0.0415, "... 1021 more values"],
  outcome: {
    decision: "PARTIALLY_APPROVED",
    reasonCodes: ["COVERED_PERIL", "SHARED_LIABILITY"],
    rationale: "Liability was split between two drivers after the police report.",
    amountPaid: 8800, cycleTimeDays: 47,
  },
};

const CLAIM = {
  _id: "6670a1c2e4b0a1b2c3d4e551",
  claimId: "CLM-2026-0001",
  policyId: "POL-2001",
  customerId: "CUST-2001",
  status: "UNDER_REVIEW",
  lossType: "MULTI_VEHICLE_PILE_UP",
  coverageType: "COLLISION",
  images: [{ imageId: "IMG-1", filename: "pile_up.jpg", contentType: "image/jpeg" }],
  assignedTo: { handlerId: "H-007", name: "Tom Eriksen" },
  coverageCheck: { policyActive: true, coverageApplies: true, deductible: 500, limit: 28000 },
  latestAssessmentId: "ASM-0001",
  timeline: [
    { actor: "CUSTOMER", event: "SUBMITTED" },
    { actor: "AGENT", event: "ASSESSMENT_CREATED" },
    "... 1 more",
  ],
};

const ASSESSMENT = {
  _id: "6670a1c2e4b0a1b2c3d4e561",
  assessmentId: "ASM-0001",
  claimId: "CLM-2026-0001",
  imageId: "IMG-1",
  imageDescription:
    "Several vehicles have collided in a chain on a multi-lane road. A white SUV is wedged between a dark sedan and a pickup, with front and rear damage on at least three vehicles.",
  description: "Multi-vehicle pile-up involving at least three vehicles. The policyholder's Mazda has front and rear damage.",
  recommendation: [
    "Confirm collision cover is on the schedule and record the 500 dollar deductible.",
    "Request the police report to establish the sequence of impacts.",
    "Pay the policyholder's own damage under collision without waiting for the liability outcome.",
  ],
  claim_handler: "Tom Eriksen",
  evidence: {
    policyDocs: [{ docId: "PAP-2024-COLL-03", score: 0.86 }],
    similarClaims: [{ claimId: "HC-2024-0102", score: 0.84, decision: "PARTIALLY_APPROVED" }],
  },
  agentRun: { toolCalls: 5, durationMs: 19400 },
};

const DESCRIPTION_TEXT = ASSESSMENT.imageDescription;

export const STEPS = [
  {
    id: "upload", name: "Upload", title: "The customer uploads a photo",
    body: [
      "The claim starts with a photo, not a form. The browser posts the image, with its file name, to a Next.js route, which forwards it to the FastAPI backend.",
      "Nothing is written to MongoDB yet. The file name and the image reference end up on the claim as images[0], so the photo and the claim stay linked.",
    ],
    operation: "POST /imageDescriptor\nContent-Type: multipart/form-data\n\nfile: <pile_up.jpg>",
    touches: { blocks: ["customer"], collections: [], arrows: ["a1"], labels: { a1: "photo" } },
    documents: [
      { id: "req", label: "request", collection: "(request)", cat: "flight",
        after: { filename: "pile_up.jpg", content_type: "image/jpeg", size_kb: 412 },
        caption: "Illustrative request metadata." },
    ],
  },
  {
    id: "describe", name: "Describe", title: "A vision model describes the damage",
    body: [
      "Claude Sonnet on AWS Bedrock receives the photo and a short prompt, and streams back a concise description of what happened to the vehicles.",
      "The text streams to the screen as it is generated. It is the claims agent's input, and it is stored with the claim as imageDescription, next to the agent's own summary.",
    ],
    operation: 'bedrock.invoke_model_with_response_stream(\n  modelId = BEDROCK_MODEL_SONNET,\n  prompt  = "What do you see in this image? Give a concise\n             description and focus on what happened to vehicles."\n)',
    touches: { blocks: ["vision"], collections: [], arrows: ["a1"], labels: { a1: "photo" } },
    documents: [
      { id: "desc", label: "description", collection: "(in memory)", cat: "flight",
        after: { filename: "pile_up.jpg", imageDescription: DESCRIPTION_TEXT }, highlight: ["imageDescription"],
        caption: "Held in memory for the run, then saved as image_claim_description.imageDescription." },
    ],
  },
  {
    id: "policy", name: "Policy", title: "The agent looks up the customer's policy",
    body: [
      "Before it reads any guidance, the agent fetches the customer's actual contract: is the policy in force, which coverages and deductibles it has, and which exclusions apply.",
      "This is a plain indexed lookup. Coverage decisions come from the customer's own data, not from the model's guess.",
    ],
    operation: 'db.policies.findOne({ policyId: "POL-2001" })',
    touches: { blocks: ["claims"], collections: ["policies", "customers"], arrows: ["a3"], labels: { a3: "findOne" } },
    documents: [
      { id: "policy", label: "policy", collection: "policies", cat: "reference", after: POLICY, highlight: ["status", "coverages"],
        caption: "Illustrative values from the seed data." },
      { id: "customer", label: "customer", collection: "customers", cat: "reference", after: CUSTOMER,
        caption: "The policy's customerId joins to the customer." },
    ],
  },
  {
    id: "embed", name: "Embed", title: "The description becomes a vector",
    body: [
      "The agent turns the description into an embedding with Cohere Embed v3 (1024 dimensions).",
      "Policy chunks and past claims were embedded the same way when they were loaded, so 'meaning' on both sides lives in the same vector space.",
    ],
    operation: "embedding_model.embed_query(description)\n# cohere.embed-english-v3  ->  1024 floats",
    touches: { blocks: ["vision", "claims"], collections: [], arrows: ["a2"], labels: { a2: "description" } },
    documents: [
      { id: "vec", label: "query vector", collection: "(in memory)", cat: "flight",
        after: { text: DESCRIPTION_TEXT, model: "cohere.embed-english-v3", dimensions: 1024, embedding: [0.0211, -0.0734, 0.0415, "... 1021 more values"] },
        highlight: ["embedding"], caption: "Illustrative values." },
    ],
  },
  {
    id: "search", name: "Guidelines", title: "Atlas Vector Search finds the right policy wording",
    body: [
      "The query vector is sent to Atlas as a $vectorSearch stage on policy_documents. A pre-filter on product and state means only wording that applies to this customer is considered.",
      "Policy text and its embedding live in one document, in the same database as the claims. No separate vector store, no sync pipeline.",
    ],
    operation: `db.policy_documents.aggregate([
  { $vectorSearch: {
      index: "policy_documents_index",
      path: "contentEmbedding",
      queryVector: [ 0.0211, -0.0734, ... ],   // 1024 dims
      filter: { productCode: { $in: ["PAP-2024", "PAP-2024-PLUS"] },
                "jurisdiction.state": { $in: ["ALL", "CO"] } },
      numCandidates: 50,
      limit: 3
  } },
  { $set: { score: { $meta: "vectorSearchScore" } } }
])`,
    touches: { blocks: ["claims"], collections: ["policyDocs"], arrows: ["a3"], labels: { a3: "$vectorSearch" } },
    documents: [
      { id: "policyDoc", label: "matched wording", collection: "policy_documents", cat: "knowledge",
        after: { ...POLICY_DOC, score: 0.86 }, highlight: ["content", "score"],
        caption: "Field names from the data model; text and score are illustrative." },
    ],
  },
  {
    id: "precedent", name: "Precedent", title: "Similar past claims show how they were decided",
    body: [
      "A second vector search runs over historical_claims. It returns closed claims whose loss was described in similar words, with the decision and the reason behind it.",
      "Because outcomes sit in the same document as the loss description, one query returns both the situation and what was decided.",
    ],
    operation: `db.historical_claims.aggregate([
  { $vectorSearch: {
      index: "historical_claims_index",
      path: "lossEmbedding",
      queryVector: [ 0.0211, -0.0734, ... ],
      numCandidates: 50,
      limit: 3
  } },
  { $project: { claimId: 1, lossType: 1, outcome: 1, score: { $meta: "vectorSearchScore" } } }
])`,
    touches: { blocks: ["claims"], collections: ["history"], arrows: ["a3"], labels: { a3: "$vectorSearch" } },
    documents: [
      { id: "hist", label: "similar past claim", collection: "historical_claims", cat: "knowledge",
        after: { ...HISTORICAL, score: 0.84 }, highlight: ["outcome", "score"],
        caption: "Illustrative values from the seed data." },
    ],
  },
  {
    id: "assign", name: "Assign", title: "The agent picks a claims handler",
    body: [
      "Claim handlers are real documents with specialties, jurisdictions and workload. The agent reads the ones who cover the policy's state and chooses the best fit.",
      "A pile-up goes to the complex claims lead, an injury claim to a bodily injury adjuster, a lapsed policy to a coverage specialist.",
    ],
    operation: 'db.claim_handlers.find({\n  active: true,\n  jurisdictions: { $in: ["CO", "ALL"] }\n})',
    touches: { blocks: ["claims"], collections: ["handlers"], arrows: ["a3"], labels: { a3: "find" } },
    documents: [
      { id: "handler", label: "chosen handler", collection: "claim_handlers", cat: "reference", after: HANDLER, highlight: ["specialties"],
        caption: "Illustrative values from the seed data." },
    ],
  },
  {
    id: "reason", name: "Reason", title: "The agent combines evidence and decides",
    body: [
      "LangGraph runs a loop: the model reads the description, calls a tool, reads the result and decides what to do next. It stops after the claim is written.",
      "Each turn is a message with optional tool calls, so a run is a small, inspectable sequence rather than a black box.",
    ],
    operation: "chatbot  ->  tools_condition  ->  tools  ->  chatbot  ...\n# tools: get_policy, fetch_guidelines, find_similar_claims,\n#        list_claim_handlers, create_claim",
    touches: { blocks: ["claims"], collections: [], arrows: [], labels: {} },
    documents: [
      { id: "msg", label: "tool call", collection: "(agent message)", cat: "flight",
        after: { role: "assistant", tool_calls: [{ name: "create_claim", args: { loss_type: "MULTI_VEHICLE_PILE_UP", coverage_type: "COLLISION", handler_id: "H-007", recommendation: ["...", "..."] } }] },
        highlight: ["tool_calls"], caption: "Illustrative message shape." },
    ],
  },
  {
    id: "persist", name: "Create claim", title: "The claim and the agent's assessment are written",
    body: [
      "The agent creates the claim in claims: classification, coverage check, handler and timeline. It saves its assessment in image_claim_description, linked by claimId.",
      "The assessment keeps the raw photo description, the recommendations, and the evidence it used (which policy wording and which past claims, with scores), so the handler can see why.",
    ],
    operation: "db.claims.insertOne({\n  claimId, policyId, customerId, status, lossType, coverageType,\n  images[], assignedTo, coverageCheck, timeline[]\n})\ndb.image_claim_description.insertOne({\n  claimId, imageDescription, description, recommendation[],\n  evidence { policyDocs[], similarClaims[] }, agentRun\n})",
    touches: { blocks: ["claims"], collections: ["claims", "assessments"], arrows: ["a3"], labels: { a3: "insertOne" } },
    documents: [
      { id: "claim", label: "claim", collection: "claims", cat: "claim", before: null, after: CLAIM, highlight: ["status", "assignedTo", "coverageCheck"],
        caption: "Field names from the data model; values are illustrative." },
      { id: "assessment", label: "assessment", collection: "image_claim_description", cat: "claim", before: null, after: ASSESSMENT, highlight: ["recommendation", "evidence"],
        caption: "Evidence ties each recommendation back to its sources." },
    ],
  },
  {
    id: "handler", name: "Review", title: "The handler opens a prepared claim",
    body: [
      "The backend reads the claim and its assessment back and the UI shows them to the handler: a summary, the coverage check, the guidance that applies and the recommended next steps.",
      "The agent's output and the system of record are the same documents, so what the handler sees is exactly what was stored.",
    ],
    operation: 'db.claims.findOne({ claimId: "CLM-2026-0001" })\ndb.image_claim_description.findOne({ claimId: "CLM-2026-0001" })',
    touches: { blocks: ["handler"], collections: ["claims", "assessments"], arrows: ["a4"], labels: { a4: "findOne" } },
    documents: [
      { id: "assessment", label: "assessment", collection: "image_claim_description", cat: "claim", after: ASSESSMENT,
        highlight: ["recommendation"], caption: "Recommendations are what the handler acts on." },
      { id: "claim", label: "claim", collection: "claims", cat: "claim", after: CLAIM,
        highlight: ["status"], caption: "The case record the handler works from." },
    ],
  },
];

// Data-model tab
export const MODEL_CARDS = [
  { cat: "reference", heading: "Who the claim is about",
    body: "The customer and their policy: coverages, limits, deductibles and exclusions as the contract states them. The agent reads these to check cover.",
    collections: ["customers", "policies"], title: "policies", collection: "policies", example: POLICY, highlight: ["coverages"] },
  { cat: "reference", heading: "Who can handle it",
    body: "Real claim handlers with specialties, jurisdictions and workload, so assignment is a query and not a made-up name.",
    collections: ["claim_handlers"], title: "claim_handlers", collection: "claim_handlers", example: HANDLER, highlight: ["specialties"] },
  { cat: "knowledge", heading: "Policy wording, stored with its vectors",
    body: "Policy wording and claims guidelines, one chunk per document, with metadata and an embedding. Atlas Vector Search indexes the embedding and pre-filters on product and state.",
    collections: ["policy_documents"], title: "policy_documents", collection: "policy_documents", example: POLICY_DOC, highlight: ["content"] },
  { cat: "knowledge", heading: "Precedent: how similar claims were decided",
    body: "Closed claims with the loss description, its embedding and the outcome and rationale. Similar situations come back with what was decided.",
    collections: ["historical_claims"], title: "historical_claims", collection: "historical_claims", example: HISTORICAL, highlight: ["outcome"] },
  { cat: "claim", heading: "The claim case",
    body: "One document per claim: classification, linked policy and customer, the photo, the coverage check, the assigned handler and a timeline. Add a field for a new regulation and ship it, with no migration.",
    collections: ["claims"], title: "claims", collection: "claims", example: CLAIM, highlight: ["status", "coverageCheck"] },
  { cat: "claim", heading: "The agent's assessment of the photo",
    body: "What the vision model saw, the agent's summary, the recommended next steps, and the evidence behind them. Linked to the claim by claimId.",
    collections: ["image_claim_description"], title: "image_claim_description", collection: "image_claim_description", example: ASSESSMENT, highlight: ["recommendation", "evidence"] },
];

export { DB };
