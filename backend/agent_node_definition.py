
import functools
from langchain_core.messages import AIMessage, ToolMessage

from langgraph.prebuilt import ToolNode
from agent_definition import chatbot_agent
from agent_tools import tools

import logging

from bson import ObjectId

def serialize_object(obj):
    """Recursively serialize ObjectId in a dictionary or list."""
    if isinstance(obj, dict):
        return {key: serialize_object(value) for key, value in obj.items()}
    elif isinstance(obj, list):
        return [serialize_object(item) for item in obj]
    elif isinstance(obj, ObjectId):
        return str(obj)
    return obj

# Helper function to create a node for a given agent
def agent_node(state, agent, name):
    result = agent.invoke(state)

    # Keep the model's AIMessage as-is (preserves tool_calls); just tag the sender
    if isinstance(result, AIMessage):
        result.name = name

    return {
        "messages": [result],
        "sender": name,
    }


chatbot_node = functools.partial(agent_node, agent=chatbot_agent, name="Claim adjuster helper")
tool_node = ToolNode(tools, name="tools")