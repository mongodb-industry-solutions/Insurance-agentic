import { FaSearch, FaFileCode, FaLayerGroup, FaHistory } from "react-icons/fa";

// ---------- Architecture diagram (data only; adding a node = adding data) ----------
export const NODES = {
  customer: {
    x: 10, y: 60, w: 160, h: 80, kind: "app", title: "Customer app", sub: "Next.js · photo upload",
    edges: ["cust-vision"],
    detail: {
      heading: "Customer app",
      body: "The customer drops a photo of the damage. Next.js proxies the upload to the backend so the browser never talks to AWS or Atlas directly. No forms to fill: the photo is the claim.",
    },
  },
  vision: {
    x: 215, y: 60, w: 175, h: 80, kind: "agent", title: "Vision agent", sub: "Claude Sonnet · Bedrock",
    edges: ["cust-vision", "vision-claims"],
    detail: {
      heading: "Vision agent",
      body: "A multimodal Claude model looks at the photo and streams back a concise description of what happened to the vehicles. That text is what the claims agent reasons over, and what gets embedded for search.",
    },
  },
  claims: {
    x: 215, y: 200, w: 175, h: 100, kind: "agent", title: "Claims agent", sub: "LangGraph · Claude · tools",
    edges: ["vision-claims", "claims-policies", "claims-records", "claims-chat"],
    detail: {
      heading: "Claims agent (LangGraph)",
      body: "A stateful agent loop: the model decides which tool to call. It looks up the customer's policy, runs vector searches over policy wording and past claims (embedding the description with Cohere), picks a claims handler, then creates the claim and saves its assessment. Every tool is a thin call into MongoDB Atlas.",
    },
  },
  policies: {
    x: 450, y: 50, w: 215, h: 80, kind: "db", title: "policy_documents", sub: "wording + 1024-dim embedding",
    edges: ["claims-policies"],
    detail: {
      heading: "policy_documents: knowledge + vectors",
      body: "Policy wording and claims guidelines stored next to their embedding in the same document, with an Atlas Vector Search index (cosine, 1024 dimensions) that also pre-filters on product and state. No separate vector database, no sync job: update a policy and its vector in one write.",
    },
  },
  records: {
    x: 450, y: 210, w: 215, h: 80, kind: "trace", title: "claims", sub: "case + agent assessment",
    edges: ["claims-records", "records-handler"],
    detail: {
      heading: "claims and image_claim_description: the shared record",
      body: "The agent creates the claim (loss type, coverage check, handler, timeline) and saves its assessment (photo description, recommendations and the evidence behind them). The handler reads those exact documents, so there is nothing to translate.",
    },
  },
  chat: {
    x: 450, y: 340, w: 215, h: 80, kind: "db", title: "historical_claims", sub: "precedent + vectors",
    edges: ["claims-chat"],
    detail: {
      heading: "historical_claims: precedent",
      body: "Closed claims with their outcome and rationale, plus an embedding of the loss description. A second vector search returns how similar situations were decided, from the same cluster, driver and security model as everything else.",
    },
  },
  handler: {
    x: 725, y: 210, w: 165, h: 80, kind: "human", title: "Claims handler", sub: "reviews & decides",
    edges: ["records-handler"],
    detail: {
      heading: "Claims handler: the human decision",
      body: "The handler opens a ready-made claim: summary, the policy guidance that applies, and recommended next steps. The agent prepares the decision; the person still makes it.",
    },
  },
};

export const EDGES = {
  "cust-vision": "M170 100 L215 100",
  "vision-claims": "M302 140 L302 200",
  "claims-policies": "M390 235 C 420 235, 420 90, 450 90",
  "claims-records": "M390 250 L450 250",
  "claims-chat": "M390 265 C 420 265, 420 380, 450 380",
  "records-handler": "M665 250 L725 250",
};

// ---------- Walkthrough ----------
export const STAGES = [
  { name: "Upload", actor: "customer", actorLabel: "Customer", text: "A customer uploads a photo of the damage from the claim page. That is the whole intake." },
  { name: "Describe", actor: "agent", actorLabel: "Vision agent", text: "A multimodal Claude model streams back a plain-language description of what happened to the vehicles." },
  { name: "Search", actor: "agent", actorLabel: "Claims agent", text: "The agent checks the customer's policy, then Atlas Vector Search finds the most relevant policy wording and similar past claims by meaning, not keywords." },
  { name: "Draft", actor: "agent", actorLabel: "Claims agent", text: "The agent combines the accident description, the policy and the retrieved guidance into a short summary and recommended next steps, and picks a handler." },
  { name: "Persist", actor: "agent", actorLabel: "Claims agent", text: "The claim and the agent's assessment are written to MongoDB. The same records are what the handler will open." },
  { name: "Decide", actor: "human", actorLabel: "Claims handler", text: "The handler reviews a prepared claim instead of starting from a blank page, and makes the call." },
];

// ---------- Feature explorer ----------
export const FEATURES = [
  {
    id: "vector", Icon: FaSearch, title: "Atlas Vector Search", summary: "Find policies by meaning",
    heading: "Search by meaning, inside the database",
    body: "The accident description is turned into a 1024-dimension embedding and matched against policy wording and past claims with cosine similarity. A rear-ender and 'my car was hit from behind' land on the same guideline, with no keyword lists to maintain.",
    demo: "$vectorSearch on policy_documents + historical_claims",
  },
  {
    id: "flex", Icon: FaFileCode, title: "Flexible documents", summary: "Schemas that follow the workflow",
    heading: "Documents that evolve with the agent",
    body: "Claim records are plain JSON documents. Add a field for a new regulation, a new recommendation format or a new tool output and ship it, with no migration and no downtime. Agent workflows change weekly; the data model keeps up.",
    demo: "claims.insert_one(doc)",
  },
  {
    id: "unified", Icon: FaLayerGroup, title: "One platform", summary: "Structured, unstructured and vectors together",
    heading: "One platform instead of four",
    body: "Customers, policies, claim records, policy wording, vector embeddings and past claims live in a single cluster behind one driver and one access model. No separate vector store to sync, no ETL between systems, and one place to secure and audit.",
    demo: "7 collections · 1 cluster · 1 driver",
  },
  {
    id: "state", Icon: FaHistory, title: "Evidence & audit", summary: "Inspectable runs",
    heading: "State you can inspect and replay",
    body: "Each assessment stores the policy wording and past claims behind it, with scores, and the run's tool calls. It is stored where you already query: the same aggregation framework answers 'what did the agent retrieve, what did it decide, and when?'. That is the foundation for governance on agentic systems.",
    demo: "image_claim_description.evidence",
  },
];

// ---------- Cards ----------
export const PROBLEMS = [
  { title: "Photos become paperwork", text: "Handlers re-type what a photo already shows, then hunt through policy PDFs to work out what applies." },
  { title: "Policy lookup is keyword-shaped", text: "Guidelines are written in one vocabulary and accidents are described in another, so keyword search misses what matters." },
  { title: "AI stacks sprawl", text: "A document store, a vector database and a state store means three systems to sync, secure and pay for." },
];

export const STACK = [
  "MongoDB Atlas", "Atlas Vector Search", "LangGraph", "LangChain", "AWS Bedrock",
  "Claude Sonnet", "Cohere Embed v3", "FastAPI", "Next.js", "React",
];
