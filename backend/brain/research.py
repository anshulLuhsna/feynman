"""Exa web research, with a clean empty fallback when the key is missing."""
from __future__ import annotations

import logging
import os
from typing import Any

import httpx

from backend.contract import Source

log = logging.getLogger(__name__)

EXA_URL = "https://api.exa.ai/search"
TIMEOUT = 12.0


def has_key() -> bool:
    return bool(os.getenv("EXA_API_KEY", "").strip())


async def search(topic: str, goal: str) -> tuple[list[Source], list[dict[str, Any]], bool]:
    """Return (sources, raw hits, used_fallback)."""
    key = os.getenv("EXA_API_KEY", "").strip()
    if not key:
        log.info("EXA_API_KEY unset; skipping live research")
        return [], [], True
    query = f"{topic}. Goal: {goal}. Explain the core idea, the mechanism, and one concrete example."
    body = {"query": query, "type": "auto", "numResults": 5, "contents": {"highlights": True}}
    headers = {"Content-Type": "application/json", "x-api-key": key}
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            response = await client.post(EXA_URL, headers=headers, json=body)
            response.raise_for_status()
            payload = response.json()
    except Exception as exc:
        log.warning("Exa search failed: %s", exc)
        return [], [], True

    sources: list[Source] = []
    hits: list[dict[str, Any]] = []
    for item in payload.get("results") or []:
        url = str(item.get("url") or "").strip()
        title = str(item.get("title") or url or "Source").strip()
        if not url:
            continue
        highlights = item.get("highlights") or []
        if isinstance(highlights, str):
            highlights = [highlights]
        sources.append(Source(title=title, url=url))
        hits.append({"title": title, "url": url, "highlights": [str(h) for h in highlights][:4]})
    return sources, hits, False
