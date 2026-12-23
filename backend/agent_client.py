"""Transport to the hosted claims agent on Atlas Agent Engine.

The backend sends one natural-language message and reads the SSE stream. It never calls the
LLM or the agent's tools itself, and the credentials stay on the server.

Env vars (all read per request, so the API boots without an agent configured):
    AGENT_PROJECT_ID, AGENT_WORKSPACE_ID, AAE_CLIENT_ID, AAE_CLIENT_SECRET, AGENT_BASE_URL
    optional: AGENT_TOKEN_URL (default {base}/oauth/token), AGENT_API_ACCEPT (contract pin)
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

logger = logging.getLogger(__name__)

STREAM_TIMEOUT = httpx.Timeout(connect=15.0, read=None, write=30.0, pool=15.0)  # no read timeout
REQUEST_TIMEOUT = httpx.Timeout(30.0)
TOKEN_REFRESH_MARGIN = 60.0
SESSION_HEADER = "x-session-id"
DEFAULT_API_ACCEPT = "application/vnd.agent-engine-2026-09-20-preview+json"


class AgentNotConfiguredError(Exception):
    def __init__(self, missing: list[str]):
        super().__init__("Agent is not configured. Missing: " + ", ".join(missing))
        self.missing = missing


class AgentUpstreamError(Exception):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


class AgentSettings:
    """Agent settings, read from the environment when a request is made."""

    def __init__(self) -> None:
        env = os.environ.get
        self.project_id = env("AGENT_PROJECT_ID")
        self.workspace_id = env("AGENT_WORKSPACE_ID")
        self.client_id = env("AAE_CLIENT_ID")
        self.client_secret = env("AAE_CLIENT_SECRET")
        base = (env("AGENT_BASE_URL") or "").rstrip("/")
        # Accept either the host or the full API root.
        if base and not base.endswith("/api/v1"):
            base += "/api/v1"
        self.base_url = base
        self.token_url = env("AGENT_TOKEN_URL") or (f"{base}/oauth/token" if base else None)
        self.accept = env("AGENT_API_ACCEPT") or DEFAULT_API_ACCEPT

    def require(self) -> None:
        names = {
            "AGENT_PROJECT_ID": self.project_id,
            "AGENT_WORKSPACE_ID": self.workspace_id,
            "AAE_CLIENT_ID": self.client_id,
            "AAE_CLIENT_SECRET": self.client_secret,
            "AGENT_BASE_URL": self.base_url,
        }
        missing = [k for k, v in names.items() if not v]
        if missing:
            raise AgentNotConfiguredError(missing)


class AgentClient:
    """OAuth client-credentials auth plus `invokeStream`. One instance keeps the token cache."""

    def __init__(self, settings: AgentSettings | None = None, transport: httpx.AsyncBaseTransport | None = None):
        self._settings = settings
        self._transport = transport  # tests inject httpx.MockTransport
        self._token: str | None = None
        self._expires_at = 0.0
        self._lock = asyncio.Lock()

    @property
    def settings(self) -> AgentSettings:
        return self._settings or AgentSettings()

    def _client(self, timeout: httpx.Timeout) -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=timeout, transport=self._transport)

    async def _get_token(self, settings: AgentSettings) -> str:
        if self._token and time.monotonic() < self._expires_at:
            return self._token
        async with self._lock:
            if self._token and time.monotonic() < self._expires_at:  # re-check after the lock
                return self._token
            try:
                async with self._client(REQUEST_TIMEOUT) as client:
                    response = await client.post(
                        settings.token_url,
                        auth=(settings.client_id, settings.client_secret),
                        data={"grant_type": "client_credentials"},
                    )
            except httpx.HTTPError as exc:
                raise AgentUpstreamError(f"Could not reach the agent token endpoint: {exc}") from exc
            if response.status_code >= 400:
                raise AgentUpstreamError(
                    f"Agent token request failed ({response.status_code})", status_code=response.status_code
                )
            body = response.json()
            self._token = body["access_token"]
            self._expires_at = time.monotonic() + float(body.get("expires_in", 3600)) - TOKEN_REFRESH_MARGIN
            return self._token

    def _invalidate_token(self) -> None:
        self._token = None
        self._expires_at = 0.0

    async def invoke_stream(self, message: str) -> tuple[AsyncIterator[bytes], str, str | None]:
        """Open the stream and return (byte iterator, content type, session id).

        The upstream status is checked before returning, so a 401/404 surfaces as that
        status and not as a 200 wrapping an error. Each call starts a new conversation:
        no session id is sent and `user_id` is never forwarded.
        """
        settings = self.settings
        settings.require()
        url = f"{settings.base_url}/projects/{settings.project_id}/workspaces/{settings.workspace_id}/invokeStream"

        for attempt in (1, 2):  # a 401 invalidates the token and retries once, never more
            token = await self._get_token(settings)
            headers = {
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
                "Accept": settings.accept,
            }
            client = self._client(STREAM_TIMEOUT)
            try:
                request = client.build_request("POST", url, json={"message": message}, headers=headers)
                response = await client.send(request, stream=True)
            except httpx.HTTPError as exc:
                await client.aclose()
                raise AgentUpstreamError(f"Could not reach the agent: {exc}") from exc

            if response.status_code == 401 and attempt == 1:
                await response.aread()
                await response.aclose()
                await client.aclose()
                self._invalidate_token()
                continue
            if response.status_code >= 400:
                body = (await response.aread()).decode("utf-8", "replace")[:500]
                await response.aclose()
                await client.aclose()
                logger.error("Agent invoke failed: %s %s", response.status_code, body)
                raise AgentUpstreamError(
                    f"Agent returned {response.status_code}: {body}", status_code=response.status_code
                )
            content_type = response.headers.get("content-type", "text/event-stream")
            return self._drain(response, client), content_type, response.headers.get(SESSION_HEADER)

        raise AgentUpstreamError("Agent rejected the credentials (401)", status_code=401)  # pragma: no cover

    @staticmethod
    async def _drain(response: httpx.Response, client: httpx.AsyncClient) -> AsyncIterator[bytes]:
        """Yield decoded bytes (aiter_bytes, not aiter_raw) and always close the upstream."""
        try:
            async for chunk in response.aiter_bytes():
                yield chunk
        finally:
            await response.aclose()
            await client.aclose()


class FrameParser:
    """Turns SSE bytes into frames. A chunk can split mid-line, so the tail is held back."""

    def __init__(self) -> None:
        self._buffer = ""

    def feed(self, data: bytes) -> list[dict[str, Any]]:
        import json

        self._buffer += data.decode("utf-8", "replace")
        *lines, self._buffer = self._buffer.split("\n")
        frames: list[dict[str, Any]] = []
        for line in lines:
            line = line.strip()
            if not line or line == "data: [DONE]" or line.startswith(":"):
                continue
            if line.startswith("data:"):
                line = line[5:].strip()
            if not line or line == "[DONE]":
                continue
            try:
                frame = json.loads(line)
            except ValueError:
                frames.append({"chunk_type": "text", "content": line})  # bare text is content
                continue
            if isinstance(frame, dict):
                frames.append(frame)
        return frames

    def flush(self) -> list[dict[str, Any]]:
        rest, self._buffer = self._buffer, ""
        return self.feed((rest + "\n").encode()) if rest.strip() else []
