"""JSON chat calls for the grill. Sarvam by default, Groq if the model name has a slash."""
import asyncio
import json
import logging
import os
from collections.abc import Callable
from typing import Any

import httpx

log = logging.getLogger(__name__)

SARVAM = "https://api.sarvam.ai/v2"
GROQ = "https://api.groq.com/openai/v1"
ATTEMPTS = 3

_client: tuple[asyncio.AbstractEventLoop, httpx.AsyncClient] | None = None


class LLMError(Exception):
    pass


class Unusable(LLMError):
    """The model answered, but never with anything we could use."""


def _http() -> httpx.AsyncClient:
    """One client per event loop, so that live turns reuse a warm connection."""
    global _client
    loop = asyncio.get_running_loop()
    if _client is None or _client[0] is not loop:
        _client = (loop, httpx.AsyncClient())
    return _client[1]


async def ask_json(model: str, system: str, user: str, schema: dict[str, Any],
                   check: Callable[[dict[str, Any], bool], Any], timeout: float, max_tokens: int) -> Any:
    """Return check(data, last_attempt). It should raise ValueError if the reply is unusable.

    Sarvam sometimes returns broken or thin JSON even with a schema, so every reply
    is checked and retried.
    """
    groq = "/" in model
    base = os.getenv("GROQ_BASE_URL", GROQ) if groq else os.getenv("SARVAM_BASE_URL", SARVAM)
    key = os.getenv("GROQ_API_KEY" if groq else "SARVAM_API_KEY", "")
    body = {
        "model": model, "max_tokens": max_tokens,
        "reasoning_effort": "low" if groq else None,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "response_format": {"type": "json_schema", "json_schema": {"name": "reply", "strict": True, "schema": schema}},
    }
    problem, kind, cause = "", LLMError, None
    for attempt in range(ATTEMPTS):
        try:
            body["temperature"] = 0.3 * attempt  # repeatable at first, varied after a bad reply
            response = await _http().post(f"{base.rstrip('/')}/chat/completions", json=body, timeout=timeout,
                                          headers={"Authorization": f"Bearer {key}"})
            response.raise_for_status()
            text = response.json()["choices"][0]["message"]["content"] or ""
            data = json.loads(text[text.find("{"):text.rfind("}") + 1])
            return check(data, attempt == ATTEMPTS - 1)
        except httpx.HTTPStatusError as error:
            problem, kind, cause = f"HTTP {error.response.status_code}", LLMError, error
            if error.response.status_code in (400, 401, 402, 403):
                break  # trying again will not help
            await asyncio.sleep(0.5 * (attempt + 1))
        except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as error:
            problem, cause = f"{type(error).__name__}: {str(error)[:120]}", error
            kind = LLMError if isinstance(error, httpx.HTTPError) else Unusable
        log.warning("%s reply %d was unusable: %s", model, attempt + 1, problem)
    raise kind(f"{model} failed: {problem}") from cause  # failures.py reads the cause
