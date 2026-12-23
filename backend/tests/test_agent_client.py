import asyncio
import json

import httpx
import pytest

from agent_client import AgentClient, AgentNotConfiguredError, AgentSettings, AgentUpstreamError, FrameParser

ENV = {
    "AGENT_PROJECT_ID": "p1",
    "AGENT_WORKSPACE_ID": "w1",
    "AAE_CLIENT_ID": "cid",
    "AAE_CLIENT_SECRET": "sec",
    "AGENT_BASE_URL": "https://agent.example.com",
}


@pytest.fixture(autouse=True)
def env(monkeypatch):
    for k, v in ENV.items():
        monkeypatch.setenv(k, v)


def make_client(handler):
    return AgentClient(transport=httpx.MockTransport(handler))


async def read_all(stream):
    return b"".join([c async for c in stream])


def test_missing_env_lists_names(monkeypatch):
    monkeypatch.delenv("AAE_CLIENT_SECRET")
    monkeypatch.delenv("AGENT_PROJECT_ID")
    with pytest.raises(AgentNotConfiguredError) as e:
        AgentSettings().require()
    assert set(e.value.missing) == {"AAE_CLIENT_SECRET", "AGENT_PROJECT_ID"}


def test_base_url_gets_api_prefix():
    assert AgentSettings().base_url == "https://agent.example.com/api/v1"
    assert AgentSettings().token_url == "https://agent.example.com/api/v1/oauth/token"


def test_request_shape_and_token_reuse():
    seen = {"tokens": 0, "requests": []}

    def handler(request: httpx.Request):
        if request.url.path.endswith("/oauth/token"):
            seen["tokens"] += 1
            assert request.headers["authorization"].startswith("Basic ")
            return httpx.Response(200, json={"access_token": "T", "expires_in": 3600})
        seen["requests"].append(request)
        return httpx.Response(200, headers={"x-session-id": "s1", "content-type": "text/event-stream"}, content=b"data: x\n")

    async def go():
        client = make_client(handler)
        for _ in range(2):
            stream, ctype, session = await client.invoke_stream("hello")
            await read_all(stream)
        return session, ctype

    session, ctype = asyncio.run(go())
    assert seen["tokens"] == 1
    assert session == "s1" and ctype == "text/event-stream"
    req = seen["requests"][0]
    assert req.url.path == "/api/v1/projects/p1/workspaces/w1/invokeStream"
    assert json.loads(req.content) == {"message": "hello"}
    assert "x-session-id" not in req.headers
    assert req.headers["authorization"] == "Bearer T"
    assert "vnd.agent-engine" in req.headers["accept"]


def test_401_retries_once_then_succeeds():
    calls = {"invoke": 0, "tokens": 0}

    def handler(request):
        if request.url.path.endswith("/oauth/token"):
            calls["tokens"] += 1
            return httpx.Response(200, json={"access_token": f"T{calls['tokens']}", "expires_in": 3600})
        calls["invoke"] += 1
        return httpx.Response(401 if calls["invoke"] == 1 else 200, content=b"data: ok\n")

    async def go():
        stream, _, _ = await make_client(handler).invoke_stream("m")
        return await read_all(stream)

    assert asyncio.run(go()) == b"data: ok\n"
    assert calls == {"invoke": 2, "tokens": 2}


def test_two_401s_raise_without_third_attempt():
    calls = {"invoke": 0}

    def handler(request):
        if request.url.path.endswith("/oauth/token"):
            return httpx.Response(200, json={"access_token": "T", "expires_in": 3600})
        calls["invoke"] += 1
        return httpx.Response(401, content=b"no")

    with pytest.raises(AgentUpstreamError) as e:
        asyncio.run(make_client(handler).invoke_stream("m"))
    assert e.value.status_code == 401 and calls["invoke"] == 2


def test_upstream_404_surfaces_as_404():
    def handler(request):
        if request.url.path.endswith("/oauth/token"):
            return httpx.Response(200, json={"access_token": "T"})
        return httpx.Response(404, content=b"workspace not found")

    with pytest.raises(AgentUpstreamError) as e:
        asyncio.run(make_client(handler).invoke_stream("m"))
    assert e.value.status_code == 404


def test_token_endpoint_failure():
    with pytest.raises(AgentUpstreamError) as e:
        asyncio.run(make_client(lambda r: httpx.Response(403)).invoke_stream("m"))
    assert e.value.status_code == 403


def test_frame_parser_split_done_and_bare_text():
    p = FrameParser()
    out = p.feed(b'data: {"chunk_type": "text", "con')
    assert out == []
    out = p.feed(b'tent": "Hi"}\n\ndata: [DONE]\nplain line\n')
    assert out == [{"chunk_type": "text", "content": "Hi"}, {"chunk_type": "text", "content": "plain line"}]
    assert p.feed(b'data: {"chunk_type": "done"}') == []
    assert p.flush() == [{"chunk_type": "done"}]
