import operator
from collections.abc import Sequence
from typing import Annotated, TypedDict
from bson import ObjectId
import json
import time

from langchain_core.messages import BaseMessage, AIMessage
from langgraph.graph import END, StateGraph
from langgraph.prebuilt import tools_condition

from agent_node_definition import chatbot_node, tool_node

import pprint
from typing import Dict, List

from langchain_core.messages import BaseMessage, HumanMessage, ToolMessage


def _text(content) -> str:
    """Claude may return a list of content blocks; flatten to text."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return " ".join(b.get("text", "") for b in content if isinstance(b, dict))
    return str(content)


def serialize_object(obj):
    """Recursively serialize ObjectId in a dictionary or list."""
    if isinstance(obj, dict):
        return {key: serialize_object(value) for key, value in obj.items()}
    elif isinstance(obj, list):
        return [serialize_object(item) for item in obj]
    elif isinstance(obj, ObjectId):
        return str(obj)
    return obj

def insurance_agent(image_description: str):
    """Runs the claims agent. Returns (claim_object_id, trace) where trace is a UI-friendly run summary."""
    # State Definition
    class AgentState(TypedDict):
        messages: Annotated[Sequence[BaseMessage], operator.add]
        sender: str

    # Agentic Workflow Definition
    workflow = StateGraph(AgentState)

    workflow.add_node("chatbot", chatbot_node)
    workflow.add_node("tools", tool_node)

    workflow.set_entry_point("chatbot")
    workflow.add_conditional_edges("chatbot", tools_condition, {
                                "tools": "tools", END: END})

    workflow.add_edge("tools", "chatbot")

    def process_event(event: Dict) -> List[BaseMessage]:
        new_messages = []
        for value in event.values():
            if isinstance(value, dict) and "messages" in value:
                for msg in value["messages"]:
                    if isinstance(msg, BaseMessage):
                        new_messages.append(msg)
                    elif isinstance(msg, dict) and "content" in msg:
                        # Serialize ObjectId in additional_kwargs
                        additional_kwargs = serialize_object(msg.get("additional_kwargs", {}))
                        new_messages.append(
                            AIMessage(
                                content=msg["content"],
                                additional_kwargs=additional_kwargs,
                            )
                        )
                    elif isinstance(msg, str):
                        new_messages.append(ToolMessage(content=msg))
        return new_messages

    # Graph Compilation and visualization
    graph = workflow.compile()
    # Process and View Response
    object_ids = []  # Collect ObjectIds here
    events = graph.stream(
        {
            "messages": [
                HumanMessage(
                    content="This is the description of the accident: " + str(image_description),
                )
            ]
        },
        {"recursion_limit": 15},
    )

    last_ai = ""
    new_messages = []  # Initialize new_messages to collect processed messages
    trace_steps = []
    retrieval = None
    t0 = time.perf_counter()

    for event in events:
        try:
            # Serialize the event to handle ObjectId
            serialized_event = serialize_object(event)
            
            print("Event:")
            pprint.pprint(serialized_event)
            print("---")

            # Process the event and extract messages
            processed_messages = process_event(serialized_event)
            new_messages.extend(processed_messages)
            for m in processed_messages:
                if isinstance(m, AIMessage):
                    last_ai = _text(m.content)[:500]

            at_ms = int((time.perf_counter() - t0) * 1000)
            for m in processed_messages:
                if isinstance(m, AIMessage):
                    for tc in getattr(m, "tool_calls", None) or []:
                        trace_steps.append({"kind": "tool_call", "name": tc.get("name"), "args": tc.get("args"), "at_ms": at_ms})
                elif isinstance(m, ToolMessage):
                    trace_steps.append({"kind": "tool_result", "name": m.name, "content": _text(m.content)[:500], "at_ms": at_ms})
                    art = getattr(m, "artifact", None)
                    if isinstance(art, dict) and "score" in art:
                        retrieval = art

            # Extract ObjectId from ToolMessage content if present
            for m in processed_messages:
                if isinstance(m, ToolMessage) and m.name == "persist_data":
                    try:
                        tool_content = json.loads(_text(m.content))
                        if isinstance(tool_content, dict) and "object_id" in tool_content:
                            object_ids.append(tool_content["object_id"])
                    except (json.JSONDecodeError, TypeError):
                        print(f"Failed to parse persist_data result: {m.content!r}")

        except TypeError:
            import traceback
            traceback.print_exc()
            raise

    if not object_ids:
        raise RuntimeError(
            "Agent finished without persisting a claim (persist_data returned no object_id). "
            "Tool steps seen: " + ", ".join(f"{t['kind']}:{t.get('name')}" for t in trace_steps)
            + f" | Messages processed: {len(new_messages)} | Last model reply: {last_ai!r}"
        )
    print("ObjectId:")
    print(str(object_ids[0]))
    trace = {
        "total_ms": int((time.perf_counter() - t0) * 1000),
        "retrieval": retrieval,
        "steps": trace_steps,
    }
    return str(object_ids[0]), trace