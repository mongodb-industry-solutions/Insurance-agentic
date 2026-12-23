# Insurance Claim Handler AI Agent

## Overview

An **agentic insurance claims demo** that goes from a photo of the damage to a claim a handler can act on, on a single MongoDB Atlas data platform.

A customer uploads a photo. A **vision agent** describes the accident. A **claims agent**, hosted on Atlas Agent Engine, looks up the customer's policy, finds the policy wording and similar past claims with **Atlas Vector Search**, picks a claims handler, and creates the claim and its assessment in MongoDB. The handler opens a prepared claim, and a person still makes the decision. The agent never approves or denies a claim: it sets the status to `UNDER_REVIEW` and recommends next steps.

The app has three views, in the left navigation:

| View | What it shows |
|---|---|
| **Claim view** | The live demo. Pick a sample photo (or drop your own), run the agents, and review the resulting claim: summary, coverage check, assigned handler, policy guidance that applies, and recommended next steps. |
| **About this demo** | The business story: the problem, an interactive architecture diagram, a step-by-step walkthrough and an explorer of the MongoDB capabilities used. |
| **Behind the scenes** | The data layer. A **Walkthrough** of each step with the exact MongoDB operation and the documents it touches, a **Data model** tab for the 7 collections, and a **Latest run** tab with the real agent trace of your last claim (tool calls, retrieval scores, evidence). |

---

## How It Works

```mermaid
flowchart LR
    C[Customer app<br/>Next.js] -->|photo| V[Vision agent<br/>Claude Sonnet on AWS Bedrock]
    V -->|description| B[FastAPI backend]
    B -->|one message, SSE stream| A[Claims agent<br/>LangGraph on Atlas Agent Engine]
    A --> T1[get_policy]
    A --> T2[fetch_guidelines]
    A --> T3[find_similar_claims]
    A --> T4[list_claim_handlers]
    A --> T5[create_claim]
    T1 & T4 --> R[(customers, policies,<br/>claim_handlers)]
    T2 --> P[(policy_documents<br/>+ vectors)]
    T3 --> H[(historical_claims<br/>+ vectors)]
    T5 --> O[(claims,<br/>image_claim_description)]
    O --> B
    B --> U[Claim view<br/>handler reviews]
```

1. **Upload:** The customer drops a photo in the Claim view. The photo is the whole intake, there are no forms. Next.js proxies the upload to the FastAPI backend (`POST /imageDescriptor`), so the browser never talks to AWS or Atlas directly.
2. **Describe:** A multimodal Claude Sonnet model on AWS Bedrock streams back a concise description of what happened to the vehicles. The text appears on screen as it is generated.
3. **Run the claims agent:** The browser sends the description, the photo's file name and the policy id to `POST /runAgent`. The backend sends one message to the hosted claims agent and reads its event stream. The backend holds the agent credentials; the browser never does.
4. **The agent works through its tools.** The model decides the order, and each tool is a thin call into MongoDB Atlas:

   | Tool | What it does | MongoDB operation |
   |---|---|---|
   | `get_policy` | Fetches the customer's contract: is it in force, coverages, limits, deductibles, exclusions. Coverage decisions come from the customer's data, not the model's guess. | Indexed lookup on `policies` |
   | `fetch_guidelines` | Embeds the description (Voyage AI, 1024 dimensions) and finds the most relevant policy wording and claims guidelines, pre-filtered by product code and state. | `$vectorSearch` on `policy_documents` |
   | `find_similar_claims` | Finds closed claims whose loss was described in similar words, with the decision and rationale. | `$vectorSearch` on `historical_claims` |
   | `list_claim_handlers` | Reads active handlers who cover the policy's state, with their specialties and workload, so the agent assigns a real person. | `find` on `claim_handlers` |
   | `create_claim` | Called once, last. Writes the claim (classification, coverage check, handler, timeline) and the assessment (photo description, summary, recommendations, and the evidence behind them). Idempotent per run. | `insertOne` on `claims` and `image_claim_description` |

5. **Verify:** The backend never trusts the agent's final answer on its own. It reads the claim and assessment back from MongoDB and builds the response and the trace from those documents.
6. **Review:** The handler sees exactly what was stored: summary, coverage check, matched guidance and recommended next steps. The agent prepares the decision, and the handler makes it.

### Sample scenarios

Five sample photos ship with the demo (`frontend/public/sample_photos/`), each seeded to exercise a different path. See [seed_data/README.md](seed_data/README.md) for the expected outcome of each:

| Photo | What the agent should find |
|---|---|
| `pile_up.jpg` | Multi-vehicle pile-up. Collision is covered, so it assigns the complex claims lead. |
| `tyre_blowout.jpeg` | Collision damage is covered, but the failed tyre is excluded. |
| `adverse_weather.jpeg` | A weather collision is a collision loss, not comprehensive. State timelines apply. |
| `pedestrian-accident.jpg` | Injury: escalate within 24 hours to a bodily injury adjuster. |
| `school_bus.jpeg` | The policy has lapsed, so it does not recommend payment and refers to a coverage specialist. |

The demo UI runs against one customer (Luca Napoli, `POL-2001`) by default. Set `DEFAULT_POLICY_ID` on the backend, or pass `policyId` to `/runAgent`, to use another.

---

## Where MongoDB Shines

[MongoDB Atlas](https://www.mongodb.com/atlas/database) is the one platform behind the whole workflow: customers, policies, policy wording, vector embeddings, past claims, and the claims and assessments the agent writes. There is no separate vector store to sync and no ETL between systems.

- **[Atlas Vector Search](https://www.mongodb.com/products/platform/atlas/vector-search):** The accident description is embedded and matched against policy wording and past claims by cosine similarity. "A rear-ender" and "my car was hit from behind" land on the same guideline, with no keyword lists to maintain. A pre-filter on product code and state means only wording that applies to the customer is considered.
- **Vectors beside the data:** Policy text and its 1024-dimension embedding live in the same document, and past claims keep their outcome next to the loss description. One query returns both the situation and what was decided. Updating a policy and its vector is a single write.
- **Flexible documents:** Claims and assessments are plain JSON documents. Add a field for a new regulation, recommendation format or tool output and ship it, with no migration and no downtime.
- **One platform, one access model:** Structured records, unstructured text and vectors sit in a single cluster behind one driver, so there is one place to secure and audit.
- **Evidence and audit:** Each assessment stores the policy wording and past claims behind it, with scores, plus the run's tool-call count and duration. The same aggregation framework answers "what did the agent retrieve, what did it decide, and when?". This is the foundation for governance on agentic systems.

---

## Data Model

Database: `insurance_claims`. Full design in [docs/data-model.md](docs/data-model.md).

| Collection | Purpose | Written by | Vector index |
|---|---|---|---|
| `customers` | Who submits claims | seed | no |
| `policies` | The contract: vehicle, coverages, limits, deductibles, exclusions | seed | no |
| `claim_handlers` | Real handlers with specialties, jurisdictions and workload | seed | no |
| `policy_documents` | Policy wording and claims guidelines, one chunk per document, with embeddings | seed | `policy_documents_index` on `contentEmbedding` |
| `historical_claims` | Closed claims with outcome and rationale (precedent), with embeddings | seed | `historical_claims_index` on `lossEmbedding` |
| `claims` | The claim case, the system of record | **claims agent** (`create_claim`) | no |
| `image_claim_description` | The agent's assessment of one photo: description, recommendations, evidence | **claims agent** (`create_claim`) | no |

`claims` and `image_claim_description` start empty on purpose: the agent creates a claim from each photo.

---

## Tech Stack

### Frontend

- **[Next.js](https://nextjs.org/)** and **[React](https://react.dev/)** with **[CSS Modules](https://github.com/css-modules/css-modules)**. Next.js API routes proxy `/imageDescriptor` and `/runAgent` to the backend.

### Backend

- **[FastAPI](https://fastapi.tiangolo.com/)** on **[Uvicorn](https://www.uvicorn.org/)**, Python 3.10 (`>=3.10,<3.11`), managed with **[uv](https://docs.astral.sh/uv/)**
- **[PyMongo](https://pymongo.readthedocs.io/en/stable/):** Reads the claim back from MongoDB to verify the agent's work
- **[AWS Bedrock](https://aws.amazon.com/bedrock/):** Runs the vision step with a Claude Sonnet multimodal model

### Claims agent (`claim-agent/claim-creation-agent/`)

- **Atlas Agent Engine:** Hosts and runs the agent, with its five tools running in a sandbox
- **[LangGraph](https://langchain-ai.github.io/langgraph/):** The stateful agent loop (model, tool call, result, next step)
- **Claude Sonnet** (`claude-sonnet-5-5`) via the LangChain Anthropic client: Agent reasoning and tool selection
- **[Voyage AI](https://www.voyageai.com/)** `voyage-4-large` (1024 dimensions): Embeddings for the vector-search queries. `seed_data/seed.py` uses the same model, so both sides share one vector space.

### Database

- **[MongoDB Atlas](https://www.mongodb.com/atlas/database)** with **[Atlas Vector Search](https://www.mongodb.com/products/platform/atlas/vector-search)**

### Deployment

- **[Docker](https://www.docker.com/)** and **[Docker Compose](https://docs.docker.com/compose/)**, driven by **[Make](https://www.gnu.org/software/make/)**

---

## Repository Layout

```
backend/                 FastAPI API: /imageDescriptor (vision), /runAgent (hosted claims agent)
frontend/                Next.js app: Claim view, About this demo, Behind the scenes
claim-agent/             The claims agent (LangGraph + tools) deployed to Atlas Agent Engine
seed_data/               Synthetic data and seed.py (loads data, embeds it, creates vector indexes)
docs/                    data-model.md, claim-agent-spec.md, AGENT_INTEGRATION_SPEC.md
environment/             Staging and production deployment config
```

---

## Setup

### Prerequisites

- A [MongoDB Atlas](https://www.mongodb.com/atlas/database) cluster and its connection string
- An AWS account with Bedrock access to a Claude Sonnet multimodal model (for the vision step)
- A deployed claims agent on Atlas Agent Engine, with the credentials for it (see [claim-agent/claim-creation-agent/agents/claim-creation-agent/README.md](claim-agent/claim-creation-agent/agents/claim-creation-agent/README.md))
- A [Voyage AI](https://www.voyageai.com/) API key, for embedding the seed data and for the agent's search queries
- Python 3.10 with [uv](https://docs.astral.sh/uv/), Node.js, and (optionally) Docker and `make`

### Step 1: Seed MongoDB

The seed script loads the synthetic customers, policies, handlers, policy wording and historical claims, embeds the text with Voyage AI, and creates the regular indexes and both Atlas Vector Search indexes (`policy_documents_index`, `historical_claims_index`).

Create a `.env` in the repo root with `MONGODB_URI`, `DATABASE_NAME=insurance_claims` and `VOYAGE_API_KEY`, then run:

```sh
pip install pymongo python-dotenv
python seed_data/seed.py            # refuses to run if the collections already have data
python seed_data/seed.py --reset    # empties the 7 collections first
```

Vector indexes take a minute or so to become queryable. Details in [seed_data/README.md](seed_data/README.md).

### Step 2: Deploy the claims agent

The agent lives in [claim-agent/claim-creation-agent/](claim-agent/claim-creation-agent/). It needs `MONGODB_URI`, `DATABASE_NAME`, `VOYAGE_API_KEY` and `LLM_API_KEY` as project secrets, and its tool sandbox needs egress to MongoDB and Voyage AI (already declared in `agent.yaml`). The behaviour it implements is specified in [docs/claim-agent-spec.md](docs/claim-agent-spec.md).

### Step 3: Configure AWS Bedrock

- Add your AWS credentials to your environment (or mount your `~/.aws` profile, as `docker-compose.yml` does)
- Grant Bedrock access (for example `AmazonBedrockFullAccess`) and enable a multimodal Claude Sonnet model in your region
- Set `BEDROCK_MODEL_SONNET` to its model ID or inference profile ARN

### Step 4: Environment variables

Create `backend/.env`:

```dotenv
# AWS / Bedrock (vision step)
AWS_DEFAULT_REGION=us-east-1
BEDROCK_REGION=us-east-1
BEDROCK_MODEL_SONNET=

# MongoDB (the backend reads the claim back to verify the agent's work)
MONGODB_URI=""
DATABASE_NAME=insurance_claims

# Hosted claims agent (Atlas Agent Engine). Keep these server-side only.
AGENT_PROJECT_ID=
AGENT_WORKSPACE_ID=
AAE_CLIENT_ID=
AAE_CLIENT_SECRET=
AGENT_BASE_URL=

# Optional
DEFAULT_POLICY_ID=POL-2001
```

The frontend needs no configuration for local development: its API routes proxy to `http://localhost:8080`. In a deployed environment, set `INTERNAL_API_URL` (or `NEXT_PUBLIC_API_BASE`) on the frontend to the backend's URL.

---

## Run Locally (Development)

Run each in its own terminal, from the repo root.

```sh
make install_uv     # once, or: pipx install uv
make backend        # API on http://localhost:8080
make frontend       # UI on http://localhost:3000
```

Or manually:

```sh
cd backend && uv sync && uv run uvicorn main:app --reload --port 8080
cd frontend && npm install && npm run dev
```

- Frontend UI: [http://localhost:3000](http://localhost:3000)
- Backend API: [http://localhost:8080](http://localhost:8080)
- API documentation: [http://localhost:8080/docs](http://localhost:8080/docs)

### Mock mode (no AWS or Atlas needed)

To review the UI without any credentials, start the frontend in mock mode. The vision step and the claims agent return canned responses, and the Latest run tab is flagged as mock data.

```sh
make frontend DEMO_MOCK=1
```

---

## Run with Docker

Requires [Docker Desktop](https://www.docker.com/products/docker-desktop/) and [`make`](https://www.gnu.org/software/make/).

```sh
make build     # build and start backend and frontend
make start     # start the services again
make stop      # stop them
make clean     # remove containers, images and volumes
docker-compose logs -f
```

The backend container mounts your local `~/.aws` credentials. Provide the backend environment variables above to the container.

- Frontend UI: [http://localhost:3000](http://localhost:3000)
- Backend API: [http://localhost:8080](http://localhost:8080)

---

## Tests

```sh
cd backend && uv run pytest
```

---

## Troubleshooting

**`503 agent_not_configured`:** One or more of `AGENT_PROJECT_ID`, `AGENT_WORKSPACE_ID`, `AAE_CLIENT_ID`, `AAE_CLIENT_SECRET`, `AGENT_BASE_URL` is missing on the backend. The response lists which.

**Claim view shows an error:** Check that the backend is running, or start the frontend with `NEXT_PUBLIC_DEMO_MOCK=1`.

**Image description fails or returns an AWS error:** Check your AWS credentials and region, that Bedrock access is granted, and that `BEDROCK_MODEL_SONNET` points to a model you have enabled. The backend rejects descriptions that look like an AWS error instead of passing them to the agent.

**The agent finds no guidelines or similar claims:** Confirm the seed script ran, that `policy_documents_index` and `historical_claims_index` exist and are queryable in Atlas, and that the agent's `VOYAGE_API_KEY` matches the embedding endpoint the seed used.

**Empty Latest run tab:** Submit a claim in the Claim view first. The trace appears after a real run.

**Dependency problems:** `cd backend && uv sync --reinstall`.

**Docker:** Make sure Docker Desktop is running and that ports `3000` and `8080` are free. `make clean` resets containers and images.

**Make targets:** `make install_uv`, `make backend_install` / `make backend_update` / `make backend_run`, `make build`, `make start` / `make stop`, `make clean`, `make backend`, `make frontend`.
