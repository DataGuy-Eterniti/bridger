"""Scripted stand-in for openai.AsyncOpenAI. Tests the LOOP, not a model.

Each script item is a ChatCompletion, an exception to raise, or a callable(kwargs) -> either.
Records every request so tests can assert on models used and messages sent.
"""

from __future__ import annotations

import copy
import itertools
import json
from types import SimpleNamespace
from typing import Any

import httpx2
import openai
from openai.types.chat import ChatCompletion

_ids = itertools.count(1)


def tool_calls(*calls: tuple[str, dict[str, Any] | str], prompt_tokens: int = 100,
               completion_tokens: int = 20) -> ChatCompletion:
    return ChatCompletion.model_validate({
        "id": f"gen-{next(_ids)}", "object": "chat.completion", "created": 0, "model": "scripted",
        "choices": [{"index": 0, "finish_reason": "tool_calls", "message": {
            "role": "assistant", "content": None,
            "tool_calls": [{"id": f"call_{next(_ids)}", "type": "function",
                            "function": {"name": name, "arguments": args if isinstance(args, str)
                                         else json.dumps(args)}} for name, args in calls]}}],
        "usage": {"prompt_tokens": prompt_tokens, "completion_tokens": completion_tokens,
                  "total_tokens": prompt_tokens + completion_tokens},
    })


def text(content: str = "Done.") -> ChatCompletion:
    return ChatCompletion.model_validate({
        "id": f"gen-{next(_ids)}", "object": "chat.completion", "created": 0, "model": "scripted",
        "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": content}}],
        "usage": {"prompt_tokens": 50, "completion_tokens": 5, "total_tokens": 55},
    })


def http_error(status: int) -> openai.APIStatusError:
    request = httpx2.Request("POST", "https://openrouter.ai/api/v1/chat/completions")
    response = httpx2.Response(status, request=request)
    cls = {400: openai.BadRequestError, 401: openai.AuthenticationError, 403: openai.PermissionDeniedError,
           404: openai.NotFoundError, 429: openai.RateLimitError, 500: openai.InternalServerError,
           503: openai.InternalServerError}.get(status, openai.APIStatusError)
    return cls(f"HTTP {status}", response=response, body=None)


def report(status: str, agency: str, action: str = "See evidence.", refs: list[str] | None = None,
           summary: str = "Scripted verdict.") -> tuple[str, dict[str, Any]]:
    return ("generate_report", {"status": status, "blocking_agency": agency, "recommended_action": action,
                                "evidence_refs": refs or [], "summary": summary})


class FakeLLM:
    def __init__(self, script: list[Any]):
        self.script = list(script)
        self.requests: list[dict[str, Any]] = []
        self.chat = SimpleNamespace(completions=self)

    async def create(self, **kwargs: Any) -> Any:
        self.requests.append(copy.deepcopy(kwargs))  # snapshot: the loop keeps mutating messages
        if not self.script:
            raise AssertionError("FakeLLM script exhausted")
        item = self.script.pop(0)
        if callable(item) and not isinstance(item, (ChatCompletion, BaseException)):
            item = item(kwargs)
        if isinstance(item, BaseException):
            raise item
        return item

    @property
    def models_used(self) -> list[str]:
        return [r["model"] for r in self.requests]
