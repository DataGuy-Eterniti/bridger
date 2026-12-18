"""One minimal OpenRouter tool-calling smoke test.

Usage (PowerShell, repo root, venv active):
    python -m scripts.check_model
    python -m scripts.check_model --model qwen/qwen3-coder

Prints only: model id, tool_call true/false, prompt+completion tokens, latency ms.
Never prints the API key.
"""

from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path

from dotenv import load_dotenv

REPO_ROOT = Path(__file__).resolve().parent.parent
BASE_URL = "https://openrouter.ai/api/v1"
HEADERS = {"HTTP-Referer": "http://localhost:8000", "X-Title": "Bridger"}
ALLOWED_MODELS = (
    "qwen/qwen3-coder",
    "qwen/qwen3-coder-next",
    "moonshotai/kimi-k2.7-code",
    "anthropic/claude-haiku-5.5",
    "anthropic/claude-sonnet-5.5",
)
DEFAULT_MODEL = "anthropic/claude-haiku-5.5"

GET_TIME_TOOL = {
    "type": "function",
    "function": {
        "name": "get_time",
        "description": "Return the current local time.",
        "parameters": {"type": "object", "properties": {}, "required": []},
    },
}

STATUS_MESSAGES = {
    401: "401 Unauthorized: the key was rejected (wrong, revoked or expired). Check OPENROUTER_API_KEY in .env.",
    402: "402 Payment Required: the key's credit/spend limit is exhausted. Bridger would use DETERMINISTIC FALLBACK.",
    403: "403 Forbidden: the key is not allowed to use this model (or is blocked). Try an allowed model id.",
    429: "429 Too Many Requests: rate limited. Wait a few seconds and retry, or try the fallback model.",
}


def main(argv: list[str] | None = None) -> int:
    load_dotenv(REPO_ROOT / ".env")

    parser = argparse.ArgumentParser(description="OpenRouter tool-call smoke test for Bridger.")
    parser.add_argument("--model", default=None, help="Model id (default: OPENROUTER_MODEL from .env)")
    args = parser.parse_args(argv)

    model = args.model or os.getenv("OPENROUTER_MODEL") or DEFAULT_MODEL
    if model not in ALLOWED_MODELS:
        print(f"ERROR: model '{model}' is not in the allowed list: {', '.join(ALLOWED_MODELS)}")
        return 2

    api_key = os.getenv("OPENROUTER_API_KEY", "").strip()
    if not api_key or api_key == "your-key-here":
        print("ERROR: OPENROUTER_API_KEY is missing. Copy .env.example to .env and set the key there.")
        return 2

    # Imported here so a missing key is reported even if the SDK import is slow.
    import openai
    from openai import OpenAI

    client = OpenAI(base_url=BASE_URL, api_key=api_key, default_headers=HEADERS, max_retries=0, timeout=60)

    start = time.perf_counter()
    try:
        response = client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": "What time is it? Use the tool."}],
            tools=[GET_TIME_TOOL],
            tool_choice="auto",
            max_tokens=200,
        )
    except openai.APIStatusError as exc:
        status = exc.status_code
        print(f"model: {model}")
        print("ERROR: " + STATUS_MESSAGES.get(status, f"HTTP {status} from OpenRouter."))
        return 1
    except openai.APIConnectionError:
        print(f"model: {model}")
        print("ERROR: could not reach openrouter.ai (network/timeout).")
        return 1
    latency_ms = round((time.perf_counter() - start) * 1000)

    choice = response.choices[0] if response.choices else None
    tool_call = bool(choice and choice.message and choice.message.tool_calls)
    usage = response.usage
    prompt_tokens = usage.prompt_tokens if usage else None
    completion_tokens = usage.completion_tokens if usage else None

    print(f"model: {response.model or model}")
    print(f"tool_call: {str(tool_call).lower()}")
    print(f"tokens: prompt={prompt_tokens} completion={completion_tokens}")
    print(f"latency_ms: {latency_ms}")
    return 0 if tool_call else 3


if __name__ == "__main__":
    sys.exit(main())
