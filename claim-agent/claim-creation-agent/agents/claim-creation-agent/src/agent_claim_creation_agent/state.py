"""Agent state definition for Claim Creation Agent."""

from __future__ import annotations

from typing import Annotated, TypedDict

from langchain_core.messages import AnyMessage
from langgraph.graph.message import add_messages


class HelloWorldState(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]
