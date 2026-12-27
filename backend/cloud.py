"""What changes on Vercel, where each request can reach another server and none of them keeps its files.

Sessions and materials go to Vercel's Runtime Cache for a day. Notes also go to a private Blob store,
which keeps them. Anywhere else, `ON` is false and nothing here does anything.
"""
import asyncio
import json
import logging
import os
from collections.abc import Coroutine
from pathlib import Path

log = logging.getLogger(__name__)

ON = bool(os.getenv("VERCEL"))
VOICE_SECONDS = 285  # Vercel cuts every connection after 300 on the Hobby plan
DAY = 86400
_running: set[asyncio.Task] = set()


def spawn(work: Coroutine) -> None:
    """Run work in the background. On Vercel, ask for the server to stay up until it is done."""
    task = asyncio.create_task(work)
    _running.add(task)
    task.add_done_callback(_running.discard)
    if ON:
        from vercel.functions import wait_until

        async def finished() -> None:
            await asyncio.wait({task})

        try:
            wait_until(finished())
        except Exception:
            log.warning("no wait_until here, so this work may be cut short", exc_info=True)


# ---------- short-lived: sessions and materials ----------

def _cache():
    from vercel.functions import RuntimeCache

    # On the Hobby plan every project shares one cache, so the namespace matters. strict: raise, never fall back
    # to this server's own memory.
    return RuntimeCache(namespace="feynman", strict=True)


async def get(key: str):
    return await asyncio.to_thread(lambda: _cache().get(key))


async def put(key: str, value) -> None:
    await asyncio.to_thread(lambda: _cache().set(key, value, {"ttl": DAY}))


# ---------- kept: notes ----------

_seen: dict[str, str] = {}  # the notes as this server last saw them in the store


def _blob_name() -> str:
    return f"notes/{os.getenv('VERCEL_ENV', 'development')}.json"


async def _stored_notes() -> dict[str, str]:
    from vercel import blob

    try:
        found = await get(_blob_name())
        if found:
            return found
    except Exception:
        log.exception("the cache did not return the notes")
    try:
        return json.loads((await blob.get_blob(_blob_name(), access="private")).body)
    except blob.BlobNotFoundError:
        return {}


def _on_disk(root: Path) -> dict[str, str]:
    return {path.relative_to(root).as_posix(): path.read_text(encoding="utf-8")
            for path in root.rglob("*") if path.is_file()}


async def pull_notes(root: Path) -> None:
    """Bring this server's notes folder up to date. Call it before reading notes."""
    global _seen
    if not ON:
        return
    stored = await _stored_notes()
    for name, text in stored.items():
        if _seen.get(name) != text:
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
    _seen = stored


async def push_notes(root: Path) -> None:
    """Store the notes that changed here. Notes that another server added meanwhile are kept."""
    global _seen
    if not ON:
        return
    from vercel import blob

    changed = {name: text for name, text in _on_disk(root).items() if _seen.get(name) != text}
    if not changed:
        return
    merged = {**await _stored_notes(), **changed}
    await blob.put_blob(_blob_name(), json.dumps(merged).encode(), access="private",
                        content_type="application/json", allow_overwrite=True, cache_control_max_age=60)
    _seen = merged
    try:
        await put(_blob_name(), merged)
    except Exception:
        log.exception("the cache did not take the notes")
