"""OpenRouter calls with the error policy from CLAUDE.md (LLM section).

- 401 / 403 / missing key      -> ModelAccessError("MODEL_ACCESS_DENIED")     (no retry; run goes deterministic)
- 402                          -> ModelAccessError("MODEL_CREDIT_EXHAUSTED")  (no retry; run goes deterministic)
- 429 / 5xx / network          -> back off 2/4/8 s (max 3 retries), then try the fallback model
- model error (404, 400 model) -> try the fallback model
- everything exhausted         -> ModelUnavailable("MODEL_UNAVAILABLE")       (run goes deterministic)
OpenRouter can also return HTTP 200 with an `error` object and no choices; that is classified the same way.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable, Sequence
from typing import Any

import openai

from backend import config


class ModelAccessError(Exception):
    def __init__(self, code: str, detail: str):
        super().__init__(f"{code}: {detail}")
        self.code, self.detail = code, detail


class ModelUnavailable(Exception):
    def __init__(self, code: str, detail: str):
        super().__init__(f"{code}: {detail}")
        self.code, self.detail = code, detail


class _Retryable(Exception):
    pass


class _ModelError(Exception):
    pass


def make_client() -> Any:
    """Real OpenRouter client. Caller must have checked config.api_key()."""
    return openai.AsyncOpenAI(
        base_url=config.OPENROUTER_BASE_URL,
        api_key=config.api_key(),
        default_headers={"HTTP-Referer": config.http_referer(), "X-Title": "Bridger"},
        max_retries=0,
        timeout=30,
    )


def _classify_status(status: int, detail: str) -> Exception:
    if status in (401, 403):
        return ModelAccessError("MODEL_ACCESS_DENIED", f"HTTP {status}")
    if status == 402:
        return ModelAccessError("MODEL_CREDIT_EXHAUSTED", "HTTP 402")
    if status == 429 or status >= 500 or status == 408:
        return _Retryable(f"HTTP {status}")
    if status == 404 or (status == 400 and "model" in detail.lower()):
        return _ModelError(f"HTTP {status}")
    return ModelUnavailable("MODEL_ERROR", f"HTTP {status}")


ErrorHook = Callable[[str, str, int], None]  # (model, short error, attempt)


class ModelCaller:
    def __init__(self, client: Any, models: Sequence[str], backoff: Sequence[float] = (2, 4, 8),
                 sleep: Callable[[float], Awaitable[None]] = asyncio.sleep, on_error: ErrorHook | None = None):
        self.client = client
        self.models = [m for m in dict.fromkeys(models) if m in config.ALLOWED_MODELS]
        if not self.models:
            raise ModelUnavailable("MODEL_NOT_ALLOWED", "no configured model is in the allowed list")
        self.backoff = tuple(backoff)
        self.sleep = sleep
        self.on_error = on_error or (lambda *_: None)
        self.current = self.models[0]

    async def complete(self, deadline: float, **kwargs: Any) -> tuple[Any, str, int]:
        """Return (response, model_used, latency_ms). Sticks to the fallback once switched."""
        start_index = self.models.index(self.current)
        for model in self.models[start_index:]:
            for attempt in range(len(self.backoff) + 1):
                remaining = deadline - time.monotonic()
                if remaining <= 1:
                    raise ModelUnavailable("TIME_LIMIT", "investigation time limit reached")
                t0 = time.monotonic()
                try:
                    response = await self._create(model, min(remaining, 30), kwargs)
                    self.current = model
                    return response, model, round((time.monotonic() - t0) * 1000)
                except ModelAccessError:
                    raise
                except _ModelError as exc:
                    self.on_error(model, f"model error {exc}", attempt + 1)
                    break  # next model
                except _Retryable as exc:
                    self.on_error(model, str(exc), attempt + 1)
                    if attempt < len(self.backoff):
                        delay = self.backoff[attempt]
                        if time.monotonic() + delay >= deadline - 1:
                            break
                        await self.sleep(delay)
                        continue
                    break  # retries exhausted -> next model
        raise ModelUnavailable("MODEL_UNAVAILABLE", f"all models failed ({', '.join(self.models)})")

    async def _create(self, model: str, timeout: float, kwargs: dict[str, Any]) -> Any:
        try:
            response = await self.client.chat.completions.create(model=model, timeout=timeout, **kwargs)
        except openai.APIStatusError as exc:
            raise _classify_status(exc.status_code, str(exc)) from None
        except (openai.APIConnectionError, asyncio.TimeoutError) as exc:  # includes APITimeoutError
            raise _Retryable(type(exc).__name__) from None
        if not getattr(response, "choices", None):
            err = (getattr(response, "model_extra", None) or {}).get("error") or {}
            code = err.get("code") if isinstance(err, dict) else None
            raise _classify_status(int(code) if str(code).isdigit() else 502, str(err.get("message", ""))
                                   if isinstance(err, dict) else "")
        return response
