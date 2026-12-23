# Spec: Backend → Hosted Agent Integration (replication guide)

**Purpose.** Implement, in a different repo and for a different agent, the same backend-to-agent integration used in `ins-agentic-fraud-detection`. This file is the contract. Where it says "reference", read that file in the source repo for exact behaviour.

**Audience.** A coding agent (or engineer) who has the target repo and has *not* seen the source repo.

**Reference files (source repo, all under `backend/` unless noted):**

| Concern | File |
|---|---|
| Transport, auth, sessions | `services/agent_chat_service.py` |
| Task-specific instructions | `services/fraud_assessment_service.py` |
| Background queue + worker | `services/assessment_queue_service.py`, `repositories/assessment_jobs_repo.py` |
| Routes | `routers/chat.py`, `routers/fraud_assessment.py`, `routers/assessment_queue.py` |
| Schemas | `schemas/chat.py`, `schemas/assessment.py` |
| Errors | `core/exceptions.py`, exception handler in `main.py` |
| Settings / DI / lifespan | `core/config.py`, `core/dependencies.py`, `main.py` |
| Browser SSE client | `frontend/lib/api/agentChat.js` |
| Agent side (tools, graph) | `agents/insurance-fraud-agent/src/agent_insurance_fraud_agent/main.py` |

---

## 1. Architecture and non-negotiable principles

```
Browser ──/api/*──▶ FastAPI backend ──HTTPS+SSE──▶ Agent platform (Atlas Agent Engine)
                        │                              │ LangGraph: agent ⇄ tools
                        └── Mongo (jobs, claims)       └── tools read/write Mongo
```

1. **Credentials never reach the browser.** Only the backend attaches `Authorization: Bearer`. The browser calls same-origin `/api/...`.
2. **The backend sends a natural-language message to a hosted agent.** It does not call the LLM or tools itself.
3. **Instruction wording for task endpoints is composed server-side.** Clients send parameters (claim id, decision), never the prompt. Optional free text (`focus`) is appended, never substituted, so required steps cannot be dropped.
4. **Pass-through routes do not parse the stream.** Upstream bytes are forwarded verbatim; frames are decoded in the browser. New `chunk_type` values then need no backend change. Exception: the queue worker, which has no browser attached, parses frames.
5. **The agent is the only writer of domain state.** The backend validates, instructs, and *verifies by reading back*, because an agent can claim it wrote something it did not.
6. **Config is checked per request, not at import.** The API must boot and serve non-agent routes with no agent configured.

## 2. Configuration (env vars → `Settings`)

| Var | Required | Notes |
|---|---|---|
| `FRAUD_AGENT_CLIENT_ID` | yes | Service-account client id. **Rename for the new agent** (e.g. `<NAME>_AGENT_CLIENT_ID`) or reuse a generic `AGENT_*` prefix. |
| `FRAUD_AGENT_CLIENT_SECRET` | yes | Service-account secret. Secret: never log, never commit. |
| `FRAUD_AGENT_PROJECT_ID` | yes | Platform project id. |
| `FRAUD_AGENT_WORKSPACE_ID` | yes | Workspace id of the deployed agent. |
| `AGENT_BASE_URL` | yes | Platform API root. |
| `AGENT_TOKEN_URL` | no | Defaults to `{AGENT_BASE_URL}/oauth/token`. |

All default to `None`. A helper `_credentials()` returns `(project_id, workspace_id)` or raises `AgentNotConfiguredError` listing the missing variable names in `details.missing`.

## 3. Transport layer: `AgentChatService` (copy near-verbatim)

### 3.1 Constants
```python
STREAM_TIMEOUT  = httpx.Timeout(connect=15.0, read=None, write=30.0, pool=15.0)  # no read timeout
REQUEST_TIMEOUT = httpx.Timeout(30.0)
TOKEN_REFRESH_MARGIN = 60.0
SESSION_HEADER = "x-session-id"          # response header (platform → us)
SESSION_REQUEST_HEADER = "X-Session-ID"  # request header (us → platform)
API_ACCEPT = "application/vnd.agent-engine-2026-09-20-preview+json"  # pins API version
```
Re-confirm `API_ACCEPT` against the platform docs for the target agent's platform version. Do not assume it is still current.

### 3.2 Authentication
- OAuth2 `client_credentials`: `POST {token_url}`, HTTP basic auth `(client_id, client_secret)`, form body `grant_type=client_credentials`. Response has `access_token` and `expires_in` (default 3600).
- Cache the token with a monotonic expiry of `expires_in - 60`.
- Guard refresh with an `asyncio.Lock` and re-check the cache after acquiring it (double-checked locking).
- Request headers on every versioned call: `Authorization: Bearer <t>`, `Content-Type: application/json`, `Accept: API_ACCEPT`.
- **401 handling:** invalidate the cached token and retry **once**. Never loop.
- Token endpoint network failure or status ≥ 400 → `AgentUpstreamError` (carry upstream status for HTTP errors).

### 3.3 Streaming invoke
```
POST {base}/projects/{project_id}/workspaces/{workspace_id}/invokeStream
Body:    {"message": "<text>"}
Headers: Authorization, Content-Type, Accept, [X-Session-ID: <id>]
```
Rules:
- **Body is `{"message": ...}` only.** `user_id` is *not* forwarded: the gateway returns 403 when it differs from the API key owner unless end-user delegation is enabled. Re-add `payload["user_id"]` only if the target project has delegation on.
- **Session id travels in headers only**, never in the body.
  - Absent `X-Session-ID` → new conversation.
  - The value must be one the platform issued. An invented id, or the body's `execution_id`, silently opens a new conversation every turn.
  - The platform returns the handle in the `x-session-id` **response** header, available before any tokens.
- **Open the connection before returning.** Use `client.build_request` + `client.send(request, stream=True)` and inspect `status_code` first. If ≥ 400: read the body, close the response and client, log, raise `AgentUpstreamError(status_code=<upstream>)`. This makes an upstream 401/404 surface as that status instead of a 200 with an error body.
- Return `(AsyncIterator[bytes], content_type, session_id)`; `content_type` falls back to `text/event-stream`.
- `_drain()` is an async generator over `response.aiter_bytes()` (**not** `aiter_raw`, which would forward gzip still compressed). Its `finally` closes both the response and the client. This also handles browser disconnect mid-stream.
- On `httpx.HTTPError` while opening: close the client and raise `AgentUpstreamError("Could not reach the agent: …")`.

### 3.4 Non-streaming pass-through (human-in-the-loop)
Implement only if the target agent uses suspend/resume.
- `POST {base}/projects/{p}/executions/{execution_id}/resume?workspace_id={w}` with `{"decision": "approved"|"denied"}`.
- `GET {base}/projects/{p}/executions/{execution_id}?workspace_id={w}`.
- `_passthrough()` returns `(status, body_bytes, content_type)` untouched, with the same retry-on-401-once logic. The backend never interprets the execution record.

## 4. Routes

Prefix everything with `/api` (set in `include_router(..., prefix="/api")`).

### 4.1 Chat proxy: `POST /api/chat`
- Request (`ChatRequest`): `message: str (min 1)`, `sessionId?: str`, `userId?: str`. camelCase is our API; the platform's snake_case stays inside the service.
- Response: `StreamingResponse(stream, media_type=content_type, headers=…)` with:
  - `x-session-id: <id>` (only if present)
  - `Cache-Control: no-cache`
  - `X-Accel-Buffering: no` (stops nginx/ingress buffering the SSE)
- Optional HITL: `POST /api/chat/resume` (`{execution_id, decision: approved|denied}`) and `GET /api/chat/status/{execution_id}`, both returning the upstream body verbatim.

### 4.2 Task endpoints (one per agent task)
Pattern, using "assess a claim" as the worked example; substitute your domain's entity and tasks:
- `POST /api/<task>/{entity_id}`, optional body `{sessionId?, userId?, focus?, triggeredBy?}`.
  1. **Pre-validate** the entity exists (→ `NotFoundError` 404). Agent runs cost 15–30 s and shared capacity, and a typo'd id would otherwise get a plausible answer about nothing.
  2. Build the instruction from a module-level template constant.
  3. Call `invoke_stream` and return the same `StreamingResponse` shape as §4.1.
- `POST /api/<task>/{entity_id}/decision` (closing/commit turn), body `{decision, reviewedBy, dismissReason?, siuReferred?, sessionId?, userId?}`.
  - Validate: decision in the allowed set (400); required reason for the negative outcome (400); entity exists (404).
  - Compose a message that names the **exact agent tool** to call with literal arguments (see §5).
  - Reuse the task's `sessionId` when provided so the agent keeps its context; it must also work without one, because the agent's prior output is already persisted.

### 4.3 Queue routes (`/api/assessment-queue`, optional but recommended for long runs)
- `GET ""` → list jobs (visible ones, with counts).
- `POST ""` (201) `{claimId, requestedBy}` → enqueue; 404 if entity missing; **409** if already active.
- `GET /{job_id}` → job incl. `steps` and `report` so far.
- `DELETE /{job_id}` → only WAITING (cancel) or FAILED (dismiss); otherwise 409.
- `POST /{job_id}/decision` (**202**) `{decision, reviewedBy, reason (min 1), siuReferred}` → returns immediately `{jobId, decisionStatus: "RECORDING"}`.

## 5. Instruction design (the part most likely to need re-writing)

Source: `ASSESSMENT_INSTRUCTION` and `DECISION_INSTRUCTION` in `fraud_assessment_service.py`. For the new agent, write equivalents following these rules:

1. **Phrase as a task, not a question**, so the agent runs tools instead of describing what it would do.
2. **Numbered, ordered steps** naming the agent's actual tools (they must match the target agent's `@app.tool` names).
3. **State the persistence tool and its mandatory arguments explicitly**, e.g. `triggered_by="{triggered_by}"`.
4. **State what *not* to do** (the assessment turn forbids recording the human decision).
5. **Decision turn: pass values literally**, as tool arguments, not prose.
   - Spell booleans as the tool's literal (`"true"`/`"false"`), never leave them to the model to map.
   - Escape `"` in free text (`replace('"', "'")`) before interpolating into a quoted argument.
   - Forbid the bypass (`Do not set fields by hand with update_claim`).
   - Require an honest confirmation: "If the tool returns an error, say so plainly; do not report success for a write that did not happen."
6. **Default initiator.** The agent cannot ask questions in a non-interactive run, so supply a default (`analyst:claims-portal`) when the caller omits one.
7. Keep every template in one module constant per instruction ("one instruction, one place to edit").

**Agent-side prerequisites** (verify in the target agent repo; the backend depends on them):
- Dedicated write tools that are the *only* path to mutate the domain state, with the generic update tool rejecting those fields.
- The persistence tool returns an id (e.g. `traceId`) the agent reports back.
- System prompt agrees with the instructions (otherwise they fight).
- Tool names/signatures in the instruction match the deployed agent exactly.

## 6. Errors (`core/exceptions.py` + one handler in `main.py`)

| Exception | HTTP | `error` code |
|---|---|---|
| `NotFoundError` | 404 | `not_found` |
| `ValidationError` | 400 | `validation_error` |
| `ConflictError` | 409 | `conflict` |
| `AgentNotConfiguredError` | 503 | `agent_not_configured` |
| `AgentUpstreamError` | **upstream status** (default 502) | `agent_upstream_error` |

Handler returns `{"error": code, "message": msg, "details": {...}}`. `AgentUpstreamError` carries the upstream status through so a stale-credential 401 is distinguishable from an outage.

## 7. Background queue (implement if runs are long or must survive page close)

**Design:** the backend owns the queue; the agent does not know it exists. The worker invokes the agent once per job with the same `stream_assessment` used by the interactive path.

**Job document** (`assessment_jobs` collection; rename for the domain): `jobId` (`AJ-` + 10 hex), `claimId`, `status`, `active`, `requestedBy`, `enqueuedAt/startedAt/finishedAt/decidedAt/dismissedAt`, `sessionId`, `decisionStatus/decisionRequest/decisionReply/decisionError`, `steps[]`, `report`, `error`.

**Lifecycle:**
```
WAITING → PROCESSING → READY_FOR_REVIEW → DECIDED
                    ↘ FAILED
WAITING → CANCELLED
```
`active` is true for WAITING / PROCESSING / READY_FOR_REVIEW.

**Indexes (`ensure_indexes` at startup):**
- unique `jobId`
- **partial unique** on `claimId` where `active: true`, named `one_active_job_per_claim`. This is what guarantees one live job per entity even under concurrent requests. Catch `DuplicateKeyError` → `DuplicateActiveJobError` → 409.
- compound `(status, enqueuedAt)`

**Worker (`AssessmentQueueWorker`):**
- Started in the FastAPI `lifespan`; `shutdown()` cancels its tasks.
- On `start()`: `fail_interrupted()` marks PROCESSING jobs FAILED ("interrupted by restart") and RECORDING decisions FAILED so they can be retried. Never silently re-run.
- Loop: if `count_processing() < MAX_CONCURRENT` (1), atomically `claim_next()` (`find_one_and_update` WAITING→PROCESSING, oldest first), process it, `continue`; otherwise wait on an `asyncio.Event` with a 5 s timeout (the timeout covers missed wake-ups, e.g. another replica enqueued).
- **Thread/loop bridging:** sync FastAPI handlers run in a threadpool, not on the worker's loop. Every entry point (`wake`, `record_decision`) must go through `loop.call_soon_threadsafe`. All blocking Mongo calls inside the worker use `asyncio.to_thread`.
- The loop body catches all exceptions except `CancelledError`, logs, and sleeps. One bad job must not kill the worker.
- **Frame parsing** (`_apply_frame`), mirroring the browser:
  - Buffer by `\n`, hold back the trailing partial line.
  - Skip blanks and `data: [DONE]`; strip `data: ` prefix; `json.loads`.
  - Non-JSON → treat as bare text content.
  - `chunk_type == "progress"`: append label if non-empty and different from the last (collapse repeats).
  - `"text"`: append to report.
  - `"error"`: return message (job becomes FAILED).
  - Ignore `metadata` and `done`.
- Persist progress (`steps`, `report`) at most once per second (`FLUSH_INTERVAL_SECONDS = 1.0`).
- Store `x-session-id` on the job as soon as the stream opens (`set_session`).
- Finish: status `FAILED` if any error else `READY_FOR_REVIEW`; `finish()` filters on `status == PROCESSING`.
- Always `await stream.aclose()` in a `finally`.

**Decision turn (background):**
- `start_decision` is an atomic `find_one_and_update` requiring `status == READY_FOR_REVIEW` and `decisionStatus != RECORDING`; otherwise 409. Returns 202 at once.
- Runs as a separate `asyncio.Task` (held in a set so it isn't garbage-collected) on the job's `sessionId`, so it never waits behind assessments.
- **Verify by read-back, not by the reply.** After the stream ends, read the entity and check the expected fields really landed (source: `fraud.fraudFlag` set, `fraud.reviewedAt` set, `claimStatus == "CLOSED"`). Landed → `mark_decided`; else `fail_decision` with the agent's reply and an error. The job stays READY_FOR_REVIEW so the reviewer can retry.
- **Define the equivalent "landed" predicate for the new domain.** This is the most important adaptation point.

## 8. Wire protocol: SSE frames from the platform

Lines are `data: {json}`. Fields used:

| `chunk_type` | Meaning | Handling |
|---|---|---|
| `text` | Answer tokens in `content` | append / render |
| `progress` | Step label in `content` (empty frames occur between steps) | show, collapse repeats |
| `metadata` | Per-run tracing, carries `execution_id` | ignore |
| `error` | `content` / `error` / `message` | surface; provider errors may be Python-repr strings (regex `'message':\s*"([^"]*)"` extracts the text, best-effort) |
| `done` | End of run. `metadata.status == "suspended"` plus `suspend_reason` / `suspend_context` (JSON *string*, parse defensively) means awaiting human review; `execution_id` is on the frame | finish, or open the review UI |
| sentinel `data: [DONE]` | Stream over | skip |

Rules: bare non-JSON lines are content; a chunk can split mid-line (hold the remainder); `execution_id` identifies a run, **never** a session.

## 9. Browser client (reference: `frontend/lib/api/agentChat.js`)

One shared `streamAgentEndpoint(url, body, signal, handlers)`: `fetch` POST JSON; non-OK → parse JSON `{message|error}` and throw; read `x-session-id` header **before** parsing frames and call `onSessionId`; read via `response.body.getReader()` + `TextDecoder({stream:true})`; dispatch per §8. Handlers: `onText, onProgress, onSuspend, onDone, onSessionId, onStreamError`. In-stream errors are returned as `errorReason`, not thrown. Omit `sessionId` on turn 1 (never send `null`).

Session handle write-once rule lives in the React hook: store the first `x-session-id` and reuse it; don't overwrite from later frames.

## 10. Wiring

- `core/dependencies.py`: `get_agent_chat_service(settings) → AgentChatService`; `get_assessment_service(claims_repo, agent) → FraudAssessmentService`; typed `Annotated[..., Depends(...)]` aliases.
- `main.py` lifespan: create DB connector → `jobs.ensure_indexes()` → build `AssessmentQueueWorker(jobs, FraudAssessmentService(claims, AgentChatService(settings)), claims)` → `worker.start()` → on shutdown `await worker.shutdown()` then close the DB.
- `AgentChatService` instances hold the token cache; the lifespan's instance and the per-request DI instances each keep their own cache. That is acceptable, but a singleton is cleaner if you prefer.
- Deployment: if behind nginx/ingress, `X-Accel-Buffering: no` must reach the proxy and the route must not be gzip-buffered.
- Known source-repo caveat: CORS is `allow_origins=["*"]` with credentials. Tighten for production.

## 11. Implementation checklist for the target repo

1. Inventory the target agent: deployed project/workspace ids, tool names + signatures, which tools write state, whether it suspends for HITL, what its system prompt tells it to do per task.
2. Add settings + `AgentNotConfiguredError` + `AgentUpstreamError` (§2, §6).
3. Port `AgentChatService` (§3). Confirm `API_ACCEPT` and the endpoint paths against the platform docs for the target.
4. Add `/api/chat` (§4.1).
5. Per task: write the instruction constant(s) (§5), the service method, schema, and route (§4.2).
6. If tasks are long: jobs repo + indexes, worker, queue routes, lifespan wiring (§7, §10).
7. Define the domain's "write landed" read-back predicate (§7).
8. Frontend: port `streamAgentEndpoint` and the session write-once hook (§9).
9. Tests (below).

## 12. Acceptance tests

Unit (mock `httpx` with `respx` or `httpx.MockTransport`, no network):
- Missing any env var → 503 `agent_not_configured` with names in `details.missing`.
- Token is fetched once and reused across calls; refreshed after expiry; concurrent calls produce one token request.
- Upstream 401 on invoke → token invalidated, one retry, success. Two consecutive 401s → `AgentUpstreamError(401)`, no third attempt.
- Upstream 404 on invoke → our response status is 404 (not 200 with an error body).
- Request body is exactly `{"message": ...}`; `X-Session-ID` present only when a session id is supplied; `userId` never forwarded.
- Response carries `x-session-id` when upstream does; always carries `Cache-Control: no-cache` and `X-Accel-Buffering: no`.
- `_drain` closes the upstream response and client when the consumer stops early.
- Instruction builders: `focus` is appended and the required steps are still present; quotes in a dismissal reason are neutralised; booleans render as `true`/`false`; blank `triggeredBy` falls back to the default.
- Decision route: bad decision → 400; dismissal without reason → 400; unknown entity → 404 and **no** agent call made.
- `_apply_frame`: split frames, `[DONE]`, bare text, repeated progress labels collapse, `error` returns a message.
- Queue: second enqueue of an active entity → 409; `claim_next` is atomic (two concurrent claims yield one job); `fail_interrupted` on startup; a decision whose read-back fails ends `FAILED` and the job stays READY_FOR_REVIEW.

Manual / live:
- Chat turn 1 returns an `x-session-id`; turn 2 with it continues the same conversation (agent recalls turn 1). Turn 2 *without* it starts fresh.
- Run a task end to end; verify in the database that the agent (not the backend) wrote the state.
- Kill the backend mid-job and restart: the job becomes FAILED, not stuck PROCESSING.
- Close the browser during a queued run: the job still reaches READY_FOR_REVIEW with a report.

## 13. Pitfalls this design already learned (do not regress)

- Using `execution_id` as a session id → a new conversation every turn.
- Putting the session id in the body → ignored.
- Forwarding `user_id` → 403 without delegation.
- `aiter_raw` → compressed bytes under `text/event-stream`.
- Returning the `StreamingResponse` before the upstream status is known → 200 wrapping an error.
- Trusting the agent's "done" message → check the database.
- Sync routes calling into an asyncio worker directly → must use `call_soon_threadsafe`.
- Agent without the write tools will happily *say* it recorded something.
- Read timeout on the stream → kills long runs; bound only the connect.

## 14. Out of scope here

The agent's own implementation (LangGraph graph, tools, system prompt, deployment via the `agentengine` CLI) lives in `agents/insurance-fraud-agent/` of the source repo. This spec only requires that the target agent satisfies the prerequisites in §5.
