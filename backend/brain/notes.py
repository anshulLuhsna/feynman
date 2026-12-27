"""Obsidian-compatible Markdown notes under KNOWLEDGE_DIR."""
from __future__ import annotations

import json
import os
import re
from datetime import date, timedelta
from pathlib import Path

import yaml

from backend import cloud
from backend.contract import Visual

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


CHOICE = Path(__file__).resolve().parents[2] / ".feynman.json"  # the folder picked on the Settings page


def _chosen() -> str:
    try:
        return str(json.loads(CHOICE.read_text(encoding="utf-8")).get("knowledge_dir") or "")
    except (OSError, ValueError, AttributeError):
        return ""


def set_knowledge_dir(raw: str) -> Path:
    """Point at another folder inside the home folder. Notes are not moved."""
    path = Path(raw.strip()).expanduser()
    if not raw.strip() or not path.is_absolute():
        raise ValueError("Give a full path, such as ~/Feynman/knowledge.")
    path = path.resolve()
    if Path.home().resolve() not in path.parents:
        raise ValueError("Choose a folder inside your home folder.")
    if any(part.startswith(".") for part in path.relative_to(Path.home().resolve()).parts):
        raise ValueError("Choose a folder that is not hidden.")
    try:
        path.mkdir(parents=True, exist_ok=True)
        CHOICE.write_text(json.dumps({"knowledge_dir": str(path)}), encoding="utf-8")
    except OSError:
        raise ValueError("That folder could not be opened.") from None
    return path


def shown_dir() -> str:
    path, home = str(knowledge_dir()), str(Path.home())
    return "~" + path[len(home):] if path.startswith(home + os.sep) else path


def knowledge_dir() -> Path:
    # Vercel only lets a server write to /tmp. backend/cloud.py keeps that copy up to date.
    raw = "/tmp/knowledge" if cloud.ON else _chosen() or os.getenv("KNOWLEDGE_DIR", "knowledge").strip() or "knowledge"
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


def _files() -> dict[str, Path]:
    """Every note by slug. Notes sit in one folder per cluster, or at the top for older ones."""
    root, found = knowledge_dir(), {}
    for path in sorted(root.rglob("*.md")):
        inside = path.relative_to(root)
        if SLUG_RE.fullmatch(path.stem) and not any(part.startswith(".") for part in inside.parts) \
                and root in path.resolve().parents:
            found.setdefault(path.stem, path)
    return found


def note_path(slug: str) -> Path | None:
    safe = safe_slug(slug)
    return _files().get(safe) if safe else None


def relative_path(slug: str) -> str:
    path = note_path(slug)
    return path.relative_to(knowledge_dir()).as_posix() if path else ""


def write_note(slug: str, meta: dict, body: str) -> None:
    safe = safe_slug(slug)
    if safe is None:
        raise ValueError("unsafe slug")
    path = note_path(safe) or knowledge_dir() / slugify(str(meta.get("cluster") or "General")) / f"{safe}.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(_frontmatter(meta) + body.rstrip() + "\n", encoding="utf-8")


def _visual_path(slug: str) -> Path:
    return knowledge_dir() / ".visuals" / f"{slug}.json"  # hidden, so Obsidian ignores it


def write_visual(slug: str, visual: Visual | None) -> None:
    if visual and safe_slug(slug):
        path = _visual_path(slug)
        path.parent.mkdir(exist_ok=True)
        path.write_text(visual.model_dump_json(), encoding="utf-8")


def read_visual(slug: str) -> dict | None:
    try:
        return Visual.model_validate_json(_visual_path(slug).read_text(encoding="utf-8")).model_dump()
    except (OSError, ValueError):
        return None


def read_raw(slug: str) -> tuple[dict, str] | None:
    path = note_path(slug)
    if path is None or not path.is_file():
        return None
    return parse_note(path.read_text(encoding="utf-8"))


def list_slugs() -> list[str]:
    return list(_files())


def tidy_body(markdown: str, existing: list[str], new_links: int = 3) -> str:
    """Clean a model's note: no title, no sources, slug links only, and at most a few links to new topics."""
    body = re.sub(r"\A\s*(---.*?---\s*)?(# .*\n+)?", "", markdown.replace("\r", ""), flags=re.S)
    body = re.split(r"^#+ *(?:sources|references)\b", body, flags=re.M | re.I)[0]
    allowed, fresh = set(existing) | set(list_slugs()), []

    def link(match: re.Match) -> str:
        slug = slugify(match[1])
        if slug not in allowed and slug not in fresh:
            if len(fresh) >= new_links:
                return match[1]
            fresh.append(slug)
        return f"[[{slug}]]"

    return WIKI_RE.sub(link, body).strip() + "\n"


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


def wiki_targets(markdown: str, titles: dict[str, str]) -> list[str]:
    """Linked slugs, in order. titles maps a lowercase note title to its slug."""
    found = []
    for match in WIKI_RE.findall(markdown):
        slug = titles.get(match.strip().lower()) or slugify(match)
        if slug not in found:
            found.append(slug)
    return found
