"""Reseed all sandbox agencies and clear faults via the running app.

Usage (PowerShell, repo root, app running):  python -m scripts.reset_demo
Calls POST {SANDBOX_URL}/admin/reset over HTTP.
"""

from __future__ import annotations

import sys

import httpx

from backend import config


def main(client: httpx.Client | None = None) -> int:
    url = f"{config.sandbox_url()}/admin/reset"
    try:
        if client is None:
            with httpx.Client(timeout=10) as own:
                response = own.post(url)
        else:
            response = client.post(url)
    except httpx.HTTPError as exc:
        print(f"ERROR: could not reach {url} ({type(exc).__name__}). Is the app running?")
        return 1
    if response.status_code != 200:
        print(f"ERROR: {url} returned HTTP {response.status_code}")
        return 1
    body = response.json()
    print(f"reset ok: seeded {body['seeded']}; faults cleared")
    return 0


if __name__ == "__main__":
    sys.exit(main())
