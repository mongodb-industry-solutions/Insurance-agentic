"""Agent state definition for the Claims agent."""

from __future__ import annotations

import operator
from typing import Annotated, Any, TypedDict

from langchain_core.messages import AnyMessage
from langgraph.graph.message import add_messages


class ClaimState(TypedDict, total=False):
    messages: Annotated[list[AnyMessage], add_messages]
    # Run context parsed from the first user message by the `intake` node.
    policy_id: str
    image_filename: str
    image_description: str
    run_key: str
    started_at: float
    intake_error: str
    # Step log for the assessment's agentRun: {kind, name, at_ms, ...}.
    steps: Annotated[list[dict[str, Any]], operator.add]
