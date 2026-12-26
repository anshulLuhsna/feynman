"""Obsidian-compatible Markdown notes under KNOWLEDGE_DIR."""
from __future__ import annotations

import os
import re
from datetime import date, timedelta
from pathlib import Path

import yaml

from backend.contract import Session

SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
WIKI_RE = re.compile(r"\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]")
MAX_LINKS = 3

SEEDS = {
    "public-key-cryptography": {
        "title": "Public key cryptography",
        "cluster": "Security",
        "tags": ["crypto", "keys"],
        "mastery": "mastered",
        "links": ["https"],
        "body": (
            "Two keys work as a pair. One key can lock a message. Only the matching key can open it.\n\n"
            "You can share the locking key with the world. You keep the opening key private.\n\n"
            "Related: [[https]]\n"
        ),
    },
    "https": {
        "title": "HTTPS",
        "cluster": "Security",
        "tags": ["https", "web"],
        "mastery": "shaky",
        "links": ["public-key-cryptography", "dns"],
        "body": (
            "HTTPS is ordinary web traffic inside a locked channel. The browser first checks that it "
            "reached the real site, then both sides agree on a secret key, then every message is scrambled "
            "with that key.\n\n"
            "Related: [[public-key-cryptography]], [[dns]]\n"
        ),
    },
    "dns": {
        "title": "DNS",
        "cluster": "Networking",
        "tags": ["dns", "networking"],
        "mastery": "learning",
        "links": ["https"],
        "body": (
            "DNS is the internet's phone book. A name like example.com is turned into a numeric address "
            "so the browser knows which machine to call.\n\n"
            "Related: [[https]]\n"
        ),
    },
}


def knowledge_dir() -> Path:
    raw = os.getenv("KNOWLEDGE_DIR", "knowledge").strip() or "knowledge"
    path = Path(raw)
    if not path.is_absolute():
        path = Path(__file__).resolve().parents[2] / path
    path.mkdir(parents=True, exist_ok=True)
    return path.resolve()


def slugify(title: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    return slug or "note"


def safe_slug(slug: str) -> str | None:
    value = (slug or "").strip().lower()
    if not SLUG_RE.fullmatch(value):
        return None
    root = knowledge_dir()
    path = (root / f"{value}.md").resolve()
    try:
        path.relative_to(root)
    except ValueError:
        return None
    return value


def _today() -> date:
    return date.today()


def _frontmatter(meta: dict) -> str:
    dumped = yaml.safe_dump(meta, sort_keys=False, allow_unicode=True).strip()
    return f"---\n{dumped}\n---\n"


def parse_note(text: str) -> tuple[dict, str]:
    if text.startswith("---"):
        parts = text.split("---", 2)
        if len(parts) >= 3:
            meta = yaml.safe_load(parts[1]) or {}
            if not isinstance(meta, dict):
                meta = {}
            return meta, parts[2].lstrip("\n")
    return {}, text


def note_path(slug: str) -> Path | None:
    safe = safe_slug(slug)
    if safe is None:
        return None
    return knowledge_dir() / f"{safe}.md"


def write_note(slug: str, meta: dict, body: str) -> None:
    path = note_path(slug)
    if path is None:
        raise ValueError("unsafe slug")
    path.write_text(_frontmatter(meta) + body.rstrip() + "\n", encoding="utf-8")


def read_raw(slug: str) -> tuple[dict, str] | None:
    path = note_path(slug)
    if path is None or not path.is_file():
        return None
    return parse_note(path.read_text(encoding="utf-8"))


def list_slugs() -> list[str]:
    root = knowledge_dir()
    slugs = []
    for path in sorted(root.glob("*.md")):
        slug = safe_slug(path.stem)
        if slug:
            slugs.append(slug)
    return slugs


def ensure_seeds() -> None:
    today = _today().isoformat()
    tomorrow = (_today() + timedelta(days=1)).isoformat()
    for slug, seed in SEEDS.items():
        if read_raw(slug):
            continue
        meta = {
            "title": seed["title"],
            "cluster": seed["cluster"],
            "tags": seed["tags"],
            "mastery": seed["mastery"],
            "last_reviewed": today,
            "next_review": tomorrow if seed["mastery"] != "mastered" else (_today() + timedelta(days=7)).isoformat(),
            "sources": [],
        }
        write_note(slug, meta, seed["body"])


def unique_slug(title: str, keep: str | None = None) -> str:
    base = slugify(title)
    if keep and safe_slug(keep) == keep:
        return keep
    candidate, n = base, 2
    existing = set(list_slugs())
    while candidate in existing:
        candidate = f"{base}-{n}"
        n += 1
    return candidate


def related_links(title: str, topic: str, cluster: str, exclude: str) -> list[str]:
    ensure_seeds()
    scored: list[tuple[int, str]] = []
    hay = f"{title} {topic} {cluster}".lower()
    for slug in list_slugs():
        if slug == exclude:
            continue
        raw = read_raw(slug)
        if not raw:
            continue
        meta, body = raw
        score = 0
        other_cluster = str(meta.get("cluster") or "")
        other_title = str(meta.get("title") or slug)
        if other_cluster and other_cluster.lower() == cluster.lower():
            score += 3
        for token in re.findall(r"[a-z0-9]{3,}", f"{other_title} {slug} {body}".lower()):
            if token in hay:
                score += 1
        if score:
            scored.append((score, slug))
    scored.sort(key=lambda item: (-item[0], item[1]))
    return [slug for _, slug in scored[:MAX_LINKS]]


def next_review_for(mastery: str, previous: str | None = None) -> str:
    today = _today()
    if mastery == "mastered":
        gap = 21 if previous and previous >= (today + timedelta(days=7)).isoformat() else 7
        if previous is None:
            gap = 7
        return (today + timedelta(days=gap)).isoformat()
    return (today + timedelta(days=1)).isoformat()


def wiki_targets(markdown: str) -> list[str]:
    found = []
    titles = {}
    for slug in list_slugs():
        raw = read_raw(slug)
        if raw:
            titles[str(raw[0].get("title") or slug).strip().lower()] = slug
            titles[slug] = slug
    for match in WIKI_RE.findall(markdown):
        key = match.strip().lower()
        slug = titles.get(key) or slugify(match)
        if slug not in found:
            found.append(slug)
    return found


def session_sources(session: Session) -> list[str]:
    if session.brief and session.brief.sources:
        return [source.url for source in session.brief.sources]
    return []
