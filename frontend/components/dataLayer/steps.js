// Everything the Behind-the-scenes view renders derives from this data.
// Collection names, field names, index name and the pipeline shape come from the backend code
// (agent_tools.py). Document *values* are illustrative samples, labelled as such in the UI.

export const CATS = {
  knowledge: { label: "Knowledge", color: "#00684A", tint: "#E3FCF7", tintStrong: "#C0FAE6" },
  claim: { label: "Claim record", color: "#944F01", tint: "#FEF7DB", tintStrong: "#FFEC9E" },
  state: { label: "Agent state", color: "#5E0C9E", tint: "#F9EBFF", tintStrong: "#F1D4FD" },
  flight: { label: "In flight (not stored)", color: "#1254B7", tint: "#E1F7FF", tintStrong: "#C3E7FE" },
};

export const COLLECTIONS = [
  { id: "policies", name: "policy_documents", cat: "knowledge" },
  { id: "records", name: "processed_claims", cat: "claim" },
  { id: "chat", name: "chat_history", cat: "state" },
];

const DB = "insurance_claims";

const POLICY = {
  _id: "665f1c2e9a1b2c3d4e5f6a01",
  description:
    "Collision claims: where a third party is at fault, verify cover, record the excess and request supporting evidence before authorising repairs.",
  descriptionEmbedding: [0.0132, -0.0418, 0.0907, "... 1021 more values"],
};

const CLAIM = {
  _id: "6660a7d3b4c5d6e7f8a9b0c1",
  date: "2026-05-04T10:42:17",
  description:
    "Rear-end collision on a wet road: a delivery van struck a stationary sedan. Rear bumper and boot lid damaged; no injuries visible.",
  recommendation: [
    "Confirm the policy includes collision cover and check the excess.",
    "Request the driver statement and any dash-cam footage.",
    "Arrange a repair estimate for the rear bumper and boot assembly.",
  ],
  claim_handler: "Mark Scout",
};

const DESCRIPTION_TEXT =
  "A white delivery van has hit the rear of a stopped sedan on a wet road. The sedan's rear bumper is crushed and the boot lid is misaligned.";

export const STEPS = [
  {
    id: "upload", name: "Upload", title: "The customer uploads a photo",
    body: [
      "The claim starts with a photo, not a form. The browser posts the image to a Next.js route, which forwards it to the FastAPI backend.",
      "Nothing is written to MongoDB yet. In this demo the image itself is not stored, which is a natural extension: images or references can sit in the same claim document.",
    ],
    operation: "POST /imageDescriptor\nContent-Type: multipart/form-data\n\nfile: <damage.jpg>",
    touches: { blocks: ["customer"], collections: [], arrows: ["a1"], labels: { a1: "photo" } },
    documents: [
      { id: "req", label: "request", collection: "(request)", cat: "flight",
        after: { filename: "damage.jpg", content_type: "image/jpeg", size_kb: 412 },
        caption: "Illustrative request metadata." },
    ],
  },
  {
    id: "describe", name: "Describe", title: "A vision model describes the damage",
    body: [
      "Claude Sonnet on AWS Bedrock receives the photo and a short prompt, and streams back a concise description of what happened to the vehicles.",
      "The text streams to the screen as it is generated and is held for the next step. This description is the agent's input.",
    ],
    operation: 'bedrock.invoke_model_with_response_stream(\n  modelId = BEDROCK_MODEL_SONNET,\n  prompt  = "What do you see in this image? Give a concise\n             description and focus on what happened to vehicles."\n)',
    touches: { blocks: ["vision"], collections: [], arrows: ["a1"], labels: { a1: "photo" } },
    documents: [
      { id: "desc", label: "description", collection: "(in memory)", cat: "flight",
        after: { description: DESCRIPTION_TEXT }, highlight: ["description"],
        caption: "Held in memory for this run; the claim document stores the agent's summary." },
    ],
  },
  {
    id: "embed", name: "Embed", title: "The description becomes a vector",
    body: [
      "The claims agent receives the description and, as its first tool call, turns it into an embedding with Cohere Embed v3 (1024 dimensions).",
      "Policies were embedded the same way when they were loaded, so 'meaning' on both sides lives in the same vector space.",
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
    id: "search", name: "Search", title: "Atlas Vector Search finds the right policy",
    body: [
      "The query vector is sent to Atlas as a $vectorSearch stage against the vector index on policy_documents. The nearest policy by cosine similarity comes back with its score.",
      "This is the moment that justifies MongoDB: policy text and its embedding live in one document, in the same database as the claims. No separate vector store, no sync pipeline.",
    ],
    operation: `db.policy_documents.aggregate([
  { $vectorSearch: {
      index: "description_index",
      path: "descriptionEmbedding",
      queryVector: [ 0.0211, -0.0734, ... ],   // 1024 dims
      numCandidates: 10,
      limit: 1
  } },
  { $set: { score: { $meta: "vectorSearchScore" } } }
])`,
    touches: { blocks: ["claims"], collections: ["policies"], arrows: ["a3"], labels: { a3: "$vectorSearch" } },
    documents: [
      { id: "policy", label: "matched policy", collection: "policy_documents", cat: "knowledge",
        after: { ...POLICY, score: 0.831 }, highlight: ["description", "score"],
        caption: "Field names from the code; text and score are illustrative." },
    ],
  },
  {
    id: "reason", name: "Reason", title: "The agent combines evidence and decides",
    body: [
      "LangGraph runs a loop: the model reads the description, calls fetch_guidelines, reads the result and decides what to do next. It stops after writing the claim and clearing working state.",
      "Each turn is a message with optional tool calls, so a run is a small, inspectable sequence rather than a black box.",
    ],
    operation: "chatbot  ->  tools_condition  ->  tools  ->  chatbot  ...\n# recursion_limit = 15\n# tools: fetch_guidelines, persist_data, clean_chat_history",
    touches: { blocks: ["claims"], collections: [], arrows: [], labels: {} },
    documents: [
      { id: "msg", label: "tool call", collection: "(agent message)", cat: "flight",
        after: { role: "assistant", tool_calls: [{ name: "persist_data", args: { description: "Rear-end collision...", recommendation: ["...", "..."], claim_handler: "Mark Scout" } }] },
        highlight: ["tool_calls"], caption: "Illustrative message shape." },
    ],
  },
  {
    id: "persist", name: "Persist", title: "The claim is written as one document",
    body: [
      "persist_data inserts the agent's output into processed_claims. Summary, recommendations and handler are fields of a single JSON document, with no tables to join and no schema migration needed to add a field tomorrow.",
      "Lines marked + are new in this step.",
    ],
    operation: "db.processed_claims.insertOne({\n  date, description, recommendation[], claim_handler\n})",
    touches: { blocks: ["claims"], collections: ["records"], arrows: ["a3"], labels: { a3: "insertOne" } },
    documents: [
      { id: "claim", label: "claim", collection: "processed_claims", cat: "claim", before: null, after: CLAIM,
        caption: "Field names from the code; values are illustrative." },
    ],
  },
  {
    id: "clean", name: "Clean up", title: "Working state is reset",
    body: [
      "The last tool call clears chat_history so the next run starts fresh. In this demo that is a deliberate reset; in production you would keep it, because stored agent state is the basis for audit and replay.",
      "It is the same driver and the same database as everything else, so keeping or clearing state is a one-line choice.",
    ],
    operation: "db.chat_history.deleteMany({})",
    touches: { blocks: ["claims"], collections: ["chat"], arrows: ["a3"], labels: { a3: "deleteMany" } },
    documents: [
      { id: "chat", label: "chat_history", collection: "chat_history", cat: "state",
        before: [{ _id: "6660a7d3b4c5d6e7f8a9b0c9", role: "assistant", content: "Calling fetch_guidelines..." }], after: [],
        caption: "Illustrative working-state document." },
    ],
  },
  {
    id: "handler", name: "Review", title: "The handler opens a prepared claim",
    body: [
      "The backend reads the claim back by _id and the UI shows it to the handler: a summary, the guidance that applies and the recommended next steps.",
      "The agent's output and the system of record are the same document, so what the handler sees is exactly what was stored.",
    ],
    operation: 'db.processed_claims.findOne({ _id: ObjectId("6660a7d3b4c5d6e7f8a9b0c1") })',
    touches: { blocks: ["handler"], collections: ["records"], arrows: ["a4"], labels: { a4: "findOne" } },
    documents: [
      { id: "claim", label: "claim", collection: "processed_claims", cat: "claim", after: CLAIM,
        highlight: ["recommendation"], caption: "Recommendations are what the handler acts on." },
    ],
  },
];

// Data-model tab
export const MODEL_CARDS = [
  { cat: "knowledge", heading: "Policy knowledge, stored with its vectors",
    body: "Guidelines and policy text with an embedding in the same document. Atlas Vector Search indexes the embedding, so retrieval needs no extra system.",
    collections: ["policy_documents"], title: "policy_documents", collection: "policy_documents", example: POLICY, highlight: ["description"] },
  { cat: "claim", heading: "The claim record the handler opens",
    body: "One document per claim: summary, recommendations and handler. Add a field for a new regulation and ship it, with no migration.",
    collections: ["processed_claims"], title: "processed_claims", collection: "processed_claims", example: CLAIM, highlight: ["recommendation"] },
  { cat: "state", heading: "Working state for the agent",
    body: "Conversation and tool-call state for the agent run. Keep it for audit and replay, or clear it between runs as this demo does.",
    collections: ["chat_history"], title: "chat_history", collection: "chat_history",
    example: { _id: "6660a7d3b4c5d6e7f8a9b0c9", role: "assistant", content: "Calling fetch_guidelines...", tool_calls: [{ name: "fetch_guidelines" }] }, highlight: ["tool_calls"] },
];

export { DB };
