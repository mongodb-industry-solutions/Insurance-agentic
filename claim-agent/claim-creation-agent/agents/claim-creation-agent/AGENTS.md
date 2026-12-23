# claim-creation-agent

Atlas Agent Engine is a MongoDB Atlas service for building, running, and deploying AI agents. You write the agent as a LangGraph or Google ADK app, and the `agentengine` CLI runs it locally and deploys it to the platform.

This is the claims agent. Spec: `docs/claim-agent-spec.md` at the repo root. It receives a policy id, an image file name and the vision agent's description of a damage photo (in the first user message), then looks up the policy, searches guidelines and past claims by meaning (Voyage `voyage-4-large`, Atlas Vector Search), picks a claim handler, and creates the claim (`claims` + `image_claim_description`). It never approves or denies: the claim is left `UNDER_REVIEW` for a human.

First message format:

```
Policy id: POL-2001
Image file: pile_up.jpg
This is the description of the accident (generated from the customer's photo): <description>
```

Design notes:
- `main.py`: graph is `intake -> agent <-> tools`. `intake` parses and validates the input (empty descriptions and vision-step error strings stop the run). `agent_node` hides the run-context arguments of `create_claim` from the model and fills them in code: policy id, description, file name, a run key (makes `create_claim` idempotent), evidence (built from real `fetch_guidelines` / `find_similar_claims` results) and the run summary.
- `tools.py`: all five tools are remote (tool sandbox). Coverage check, `in_force_today` and ids are computed in code.
- Needs `MONGODB_URI`, `DATABASE_NAME` (default `insurance_claims`) and `VOYAGE_API_KEY`, with the seed data from `seed_data/seed.py` loaded and both vector indexes ready.

## File Layout

| Path | Purpose |
|---|---|
| `agent.yaml` | App name, Python entrypoint, runtime feature flags, and tool placement across sandboxes. |
| `dev.yaml` | Local-only settings for `agentengine dev up`: service ports and the local MongoDB container. |
| `env.example` | Environment variable names. Copy to `.env` if missing. |
| `pyproject.toml` | Python dependencies, including the Agent Engine SDK packages. |
| `src/agent_claim_creation_agent/main.py` | Creates the `App`, builds the LangGraph graph, and connects the LLM and tools. |
| `src/agent_claim_creation_agent/llm.py` | LLM provider and model selection. |
| `src/agent_claim_creation_agent/tools.py` | The `get_policy`, `fetch_guidelines`, `find_similar_claims`, `list_claim_handlers` and `create_claim` tools. |
| `src/agent_claim_creation_agent/db.py` | MongoDB client, Voyage query embeddings, in-force check, id sequences. |
| `src/agent_claim_creation_agent/run_context.py` | Input parsing/validation and evidence building (pure functions). |
| `src/agent_claim_creation_agent/system_message.py` | The claims agent's system prompt. |
| `src/agent_claim_creation_agent/state.py` | Graph state: messages, run context, step log. |
| `README.md` | Setup, local development, and deployment walkthrough. |

## Configuration

These are the settings a user is most likely to change:

- `agent.yaml`: `name` and `entrypoint` identify the app. `features.memory` turns long-term memory on or off, and the user sets it here. `features.durable_workflow` preserves workflow state across runtime restarts. The `sandboxes` lists decide which tools run in the agent sandbox and which run in the tool sandbox.
- `src/agent_claim_creation_agent/llm.py`: `MODEL` and the client constructor select the LLM provider. The template is configured for OpenAI through `ChatOpenAI`. Every provider reads its key from `LLM_API_KEY`.
- `.env`: `LLM_API_KEY` is required. `VOYAGE_API_KEY` is required when memory is enabled. Leave `MONGODB_URI` empty for local development and set it only when the agent connects to a MongoDB deployment outside the local stack.
- `dev.yaml`: the Playground UI port, fixed at `3000`.

## Run Locally

```bash
[ -f .env ] || cp env.example .env
# Set LLM_API_KEY in .env, and VOYAGE_API_KEY when memory is enabled.
agentengine dev up
```

The Playground UI is at `http://localhost:3000`. Stop the stack with `agentengine dev down`.

## Deploy

If memory is enabled, use `--project-scope` for `LLM_API_KEY` so extraction can read it, and set `VOYAGE_API_KEY` at project scope too.

```bash
agentengine init
agentengine secret set LLM_API_KEY --workspace-scope
agentengine build
agentengine deploy
```

`agentengine agent validate` checks `agent.yaml` before a build.

## Platform Documentation

The documentation site is the source of truth:

```
https://www.mongodb.com/docs/agentengine
```

The index at `https://www.mongodb.com/docs/agentengine/llms.txt` lists every page with a one-line summary and a link to its Markdown version. Fetch the index, pick pages by their summaries, and read only those pages. Prefer the documentation over prior knowledge about Atlas Agent Engine.

## Skills

Install the Agent Engine skill for this project if your coding agent does not list it:

```bash
npx skills add mongodb/agent-engine-examples
```

The command asks which coding agent to install it for.

- `atlas-agent-engine`: work on this project. Covers changing code, answering platform questions from the documentation site, validating, deploying, and troubleshooting failed deployments.
