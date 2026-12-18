"""Claims agent: turns a photo description into a claim for a human handler (Atlas Agent Engine)."""

from __future__ import annotations

import logging
import os
import time
from datetime import date
from typing import Any, Literal

from dotenv import load_dotenv
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from langchain_core.utils.function_calling import convert_to_openai_tool
from langgraph.graph import END, START, StateGraph
from langgraph.graph.state import CompiledStateGraph
from langgraph.prebuilt import ToolNode
from agent_engine_sdk_langgraph import App

from agent_claim_creation_agent.llm import MODEL, build_llm
from agent_claim_creation_agent.run_context import (
    build_evidence,
    looks_like_submission,
    make_run_key,
    messages_since,
    message_text,
    parse_input,
    validate_input,
)
from agent_claim_creation_agent.state import ClaimState
from agent_claim_creation_agent.system_message import SYSTEM_PROMPT
from agent_claim_creation_agent.tools import INJECTED_CREATE_CLAIM_ARGS, register

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)-8s | %(message)s")
logger = logging.getLogger(__name__)
load_dotenv()

app = App(app_name="Claim Creation Agent")

register(app)


def _model_tool_schemas() -> list[dict[str, Any]]:
    """Tool schemas for the model, without the arguments the system fills in itself."""
    schemas = []
    for tool in app.get_tool_schemas():
        schema = convert_to_openai_tool(tool)
        if tool.name == "create_claim":
            params = schema["function"]["parameters"]
            for name in INJECTED_CREATE_CLAIM_ARGS:
                params.get("properties", {}).pop(name, None)
            params["required"] = [r for r in params.get("required", []) if r not in INJECTED_CREATE_CLAIM_ARGS]
        schemas.append(schema)
    return schemas


@app.entrypoint
def build_agent() -> CompiledStateGraph:
    """Build the LangGraph agent."""
    logger.info("Building Claim Creation Agent graph")
    runtime_llm = app.llm(build_llm())
    tools = app.get_tools()
    llm_with_tools = runtime_llm.bind_tools(_model_tool_schemas())

    def intake(state: ClaimState) -> dict:
        """If the latest user message is a claim submission, parse and validate it.

        Any other message (a question, a greeting) is left alone: the agent just answers it.
        A new submission starts a new run, so its context and step log replace the old ones.
        """
        last = next((m for m in reversed(state["messages"]) if isinstance(m, HumanMessage)), None)
        text = message_text(last) if last else ""
        if not last or not looks_like_submission(text):
            return {"intake_error": ""}
        parsed = parse_input(text)
        error = validate_input(parsed)
        update: dict[str, Any] = {
            **parsed,
            "run_key": make_run_key(last.id, text),
            "started_at": time.time(),
            "intake_error": error or "",
        }
        if error:
            logger.warning("Rejected input: %s", error)
            update["messages"] = [AIMessage(content=f"ERROR: {error} No claim was created.")]
        return update

    def agent_node(state: ClaimState) -> dict:
        messages = state["messages"]
        started = state.get("started_at") or time.time()
        run_key = state.get("run_key", "")
        run_messages = messages_since(messages, run_key)
        at_ms = lambda: int((time.time() - started) * 1000)  # noqa: E731

        # Log tool results that arrived since the last model call.
        logged = {s.get("tool_call_id") for s in state.get("steps", []) if s["kind"] == "tool_result"}
        new_steps: list[dict[str, Any]] = [
            {"kind": "tool_result", "name": m.name, "tool_call_id": m.tool_call_id, "run_key": run_key, "at_ms": at_ms()}
            for m in messages
            if isinstance(m, ToolMessage) and m.tool_call_id not in logged
        ]

        prompt_messages = [SystemMessage(content=SYSTEM_PROMPT.replace("{today}", date.today().isoformat()))] + [
            m for m in messages if not isinstance(m, SystemMessage)
        ]
        response = llm_with_tools.invoke(prompt_messages)

        for call in response.tool_calls:
            new_steps.append(
                {"kind": "tool_call", "name": call["name"], "tool_call_id": call["id"], "run_key": run_key, "at_ms": at_ms()}
            )
            if call["name"] != "create_claim":
                continue
            # The run context and the evidence come from the caller and from real tool
            # results, never from the model. Overwrite anything the model sent.
            all_steps = [
                s for s in list(state.get("steps", [])) + new_steps if s.get("run_key") == run_key
            ]
            injected = {
                "policy_id": state.get("policy_id", ""),
                "image_description": state.get("image_description", ""),
                "image_filename": state.get("image_filename", ""),
                "run_key": run_key,
                "evidence": build_evidence(run_messages),
                "agent_run": {
                    "visionModel": os.environ.get("VISION_MODEL", "claude-sonnet"),
                    "agentModel": MODEL,
                    "toolCalls": sum(1 for s in all_steps if s["kind"] == "tool_call"),
                    "durationMs": at_ms(),
                    "steps": [
                        {"kind": s["kind"], "name": s["name"], "at_ms": s["at_ms"]} for s in all_steps
                    ],
                },
            }
            call["args"].update(injected)
            if isinstance(response.content, list):  # Anthropic keeps a copy in the tool_use blocks
                for block in response.content:
                    if isinstance(block, dict) and block.get("type") == "tool_use" and block.get("id") == call["id"]:
                        block["input"] = dict(call["args"])

        return {"messages": [response], "steps": new_steps}

    def after_intake(state: ClaimState) -> Literal["agent", "end"]:
        return "end" if state.get("intake_error") else "agent"

    def should_continue(state: ClaimState) -> Literal["tools", "end"]:
        last = state["messages"][-1]
        return "tools" if getattr(last, "tool_calls", None) else "end"

    builder = StateGraph(ClaimState)
    builder.add_node("intake", intake)
    builder.add_node("agent", agent_node)
    builder.add_node("tools", ToolNode(tools))
    builder.add_edge(START, "intake")
    builder.add_conditional_edges("intake", after_intake, {"agent": "agent", "end": END})
    builder.add_conditional_edges("agent", should_continue, {"tools": "tools", "end": END})
    builder.add_edge("tools", "agent")
    graph = builder.compile(checkpointer=app.checkpointer())
    # The loop is 2 supersteps per tool round; five tools plus retries can exceed the default 25.
    try:
        graph.config = {**(graph.config or {}), "recursion_limit": 60}
    except Exception:  # pragma: no cover - a platform-supplied limit still applies
        logger.warning("Could not raise the recursion limit")
    return graph


def main() -> None:
    """Run the claims agent."""
    app.run()


if __name__ == "__main__":
    main()
