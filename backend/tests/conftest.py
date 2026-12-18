import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

import pytest


@pytest.fixture(autouse=True)
def agent_env(monkeypatch):
    for k, v in {
        "AGENT_PROJECT_ID": "p1",
        "AGENT_WORKSPACE_ID": "w1",
        "AAE_CLIENT_ID": "cid",
        "AAE_CLIENT_SECRET": "sec",
        "AGENT_BASE_URL": "https://agent.example.com",
    }.items():
        monkeypatch.setenv(k, v)
