"""Base HTTP adapter: one GET, strict classification into AgencyResult.

Rules (CLAUDE.md): unavailable is never invalid; bad JSON or schema is MALFORMED, never a fake OK.
  2xx + valid envelope + valid data -> OK
  404                               -> NOT_FOUND
  timeout, connection error, 5xx    -> UNAVAILABLE
  bad JSON, bad schema, other 4xx   -> MALFORMED
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote

import httpx
from pydantic import ValidationError

from backend import config

from .models import AgencyResult, Envelope, Outcome


def path_segment(value: str) -> str:
    """Quote a value for use as ONE path segment ('/', '..', '?' cannot escape it)."""
    return quote(value, safe="")


class BaseAdapter:
    agency: str = ""
    prefix: str = ""

    def __init__(
        self,
        base_url: str | None = None,
        client: httpx.AsyncClient | None = None,
        timeout_s: float = config.DEFAULT_CONNECTOR_TIMEOUT_S,
    ) -> None:
        self.base_url = (base_url or config.sandbox_url()).rstrip("/")
        self.client = client
        self.timeout_s = timeout_s

    async def _fetch(self, path: str, params: dict[str, str] | None, parse: Callable[[Any], Any]) -> AgencyResult:
        url = f"{self.base_url}/{self.prefix}{path}"
        start = time.perf_counter()

        def result(outcome: Outcome, data: Any = None, error: str | None = None,
                   env: Envelope | None = None) -> AgencyResult:
            return AgencyResult(
                agency=self.agency, outcome=outcome, data=data, error=error,
                latency_ms=round((time.perf_counter() - start) * 1000),
                retrieved_at=datetime.now(timezone.utc),
                source=env.source if env else None, record_ref=env.record_ref if env else None,
            )

        try:
            # wait_for enforces the timeout even on transports that ignore httpx timeouts (ASGI in tests).
            response = await asyncio.wait_for(self._get(url, params), timeout=self.timeout_s)
        except (asyncio.TimeoutError, httpx.TimeoutException):
            return result(Outcome.UNAVAILABLE, error=f"timeout after {self.timeout_s:g}s")
        except httpx.HTTPError as exc:
            return result(Outcome.UNAVAILABLE, error=f"connection error: {type(exc).__name__}")

        if response.status_code == 404:
            return result(Outcome.NOT_FOUND, error="record not found")
        if response.status_code >= 500:
            return result(Outcome.UNAVAILABLE, error=f"HTTP {response.status_code}")
        if response.status_code >= 400:
            return result(Outcome.MALFORMED, error=f"unexpected HTTP {response.status_code}")

        try:
            env = Envelope.model_validate(response.json())
        except ValueError as exc:  # JSONDecodeError and ValidationError are both ValueErrors
            return result(Outcome.MALFORMED, error=f"invalid envelope: {type(exc).__name__}")
        try:
            data = parse(env.data)
        except (ValidationError, TypeError, ValueError) as exc:
            return result(Outcome.MALFORMED, error=f"invalid {self.agency} payload: {type(exc).__name__}", env=env)
        if data is None or data == []:
            return result(Outcome.NOT_FOUND, error="no matching records", env=env)
        return result(Outcome.OK, data=data, env=env)

    async def _get(self, url: str, params: dict[str, str] | None) -> httpx.Response:
        if self.client is not None:
            return await self.client.get(url, params=params, timeout=self.timeout_s)
        async with httpx.AsyncClient(timeout=self.timeout_s) as client:
            return await client.get(url, params=params)
