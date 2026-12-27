"""Sarvam-first JSON chat client, with Groq as the fallback."""
from __future__ import annotations

import json
import logging
import os
import re
from typing import Any

import httpx

from backend import failures

log = logging.getLogger(__name__)

SARVAM_CHAT_URL = "https://api.sarvam.ai/v1/chat/completions"
DEFAULT_BRAIN_LLM = "sarvam-105b"
GROQ_FALLBACK_MODEL = "openai/gpt-oss-120b"
TIMEOUT = 30.0


def _extract_json(text: str) -> dict[str, Any]:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, re.S)
        if not match:
            raise
        data = json.loads(match.group(0))
    if not isinstance(data, dict):
        raise ValueError("LLM JSON was not an object")
    return data


def _message_text(payload: dict[str, Any]) -> str:
    choices = payload.get("choices") or []
    if not choices:
        raise ValueError("LLM response had no choices")
    message = choices[0].get("message") or {}
    content = message.get("content")
    if isinstance(content, list):
        content = "".join(part.get("text", "") if isinstance(part, dict) else str(part) for part in content)
    if not content:
        raise ValueError("LLM response had empty content")
    return str(content)


async def _post(url: str, headers: dict[str, str], body: dict[str, Any]) -> dict[str, Any]:
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        response = await client.post(url, headers=headers, json=body)
        response.raise_for_status()
        return response.json()


def _schema_format(name: str, schema: dict[str, Any]) -> dict[str, Any]:
    return {"type": "json_schema", "json_schema": {"name": name, "strict": True, "schema": schema}}


async def _sarvam(messages: list[dict[str, str]], name: str, schema: dict[str, Any]) -> dict[str, Any]:
    key = os.getenv("SARVAM_API_KEY", "").strip()
    if not key:
        raise RuntimeError("SARVAM_API_KEY is unset")
    model = os.getenv("BRAIN_LLM", DEFAULT_BRAIN_LLM).strip() or DEFAULT_BRAIN_LLM
    if "/" in model:
        model = DEFAULT_BRAIN_LLM
    body = {
        "model": model,
        "messages": messages,
        "temperature": 0.2,
        "reasoning_effort": "low",
        "max_tokens": 2048,
        "response_format": _schema_format(name, schema),
    }
    headers = {
        "Content-Type": "application/json",
        "api-subscription-key": key,
        "Authorization": f"Bearer {key}",
    }
    return _extract_json(_message_text(await _post(SARVAM_CHAT_URL, headers, body)))


async def _groq(messages: list[dict[str, str]], name: str, schema: dict[str, Any]) -> dict[str, Any]:
    key = os.getenv("GROQ_API_KEY", "").strip()
    if not key:
        raise RuntimeError("GROQ_API_KEY is unset")
    base = os.getenv("GROQ_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/")
    model = os.getenv("BRAIN_LLM", GROQ_FALLBACK_MODEL).strip() or GROQ_FALLBACK_MODEL
    if "/" not in model:
        model = GROQ_FALLBACK_MODEL
    body = {
        "model": model,
        "messages": messages,
        "temperature": 0.2,
        "max_tokens": 2048,
        "response_format": _schema_format(name, schema),
    }
    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {key}"}
    try:
        return _extract_json(_message_text(await _post(f"{base}/chat/completions", headers, body)))
    except Exception:
        body["response_format"] = {"type": "json_object"}
        return _extract_json(_message_text(await _post(f"{base}/chat/completions", headers, body)))


async def complete_json(
    messages: list[dict[str, str]],
    *,
    name: str,
    schema: dict[str, Any],
) -> dict[str, Any] | None:
    """Return parsed JSON, or None if every configured provider fails.

    Being out of credits, over the limit or without a working key is raised instead: the caller's
    fallback would hide it, and the rest of the session would fail anyway.
    """
    errors: list[str] = []
    blocked: Exception | None = None
    if os.getenv("SARVAM_API_KEY", "").strip():
        try:
            return await _sarvam(messages, name, schema)
        except Exception as exc:
            errors.append(f"sarvam: {exc}")
            blocked = exc if failures.blocks(exc) else None
            log.warning("Sarvam brain call failed: %s", exc)
    if os.getenv("GROQ_API_KEY", "").strip():
        try:
            return await _groq(messages, name, schema)
        except Exception as exc:
            errors.append(f"groq: {exc}")
            log.warning("Groq brain call failed: %s", exc)
    if errors:
        log.warning("Brain LLM unavailable (%s)", "; ".join(errors))
    if blocked:
        raise blocked
    return None
