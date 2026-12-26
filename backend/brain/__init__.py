"""Brain pipeline: pretest, research, brief, rubric, notes, graph.

Public functions match backend/stub_brain.py: prepare, file_note, read_note, graph.
"""
from __future__ import annotations

import logging
from datetime import date
from typing import Any

from backend.brain import fallback, llm, notes, research
from backend.contract import Brief, Claim, Pretest, Rubric, Session, Source, save

log = logging.getLogger(__name__)

PREPARE_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["brief_markdown", "claims", "misconceptions", "jargon", "analogy_targets", "cluster", "tags"],
    "properties": {
        "brief_markdown": {"type": "string"},
        "claims": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["id", "text"],
                "properties": {"id": {"type": "string"}, "text": {"type": "string"}},
            },
        },
        "misconceptions": {"type": "array", "items": {"type": "string"}},
        "jargon": {"type": "array", "items": {"type": "string"}},
        "analogy_targets": {"type": "array", "items": {"type": "string"}},
        "cluster": {"type": "string"},
        "tags": {"type": "array", "items": {"type": "string"}},
    },
}

NOTE_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["markdown", "cluster", "tags"],
    "properties": {
        "markdown": {"type": "string"},
        "cluster": {"type": "string"},
        "tags": {"type": "array", "items": {"type": "string"}},
    },
}

_source_text: dict[str, str] = {}
_session_meta: dict[str, dict[str, Any]] = {}


def remember_source_text(session_id: str, text: str | None) -> None:
    """Hold Bring Your Own Material until prepare runs. Optional REST wiring can call this."""
    if text and text.strip():
        _source_text[session_id] = text.strip()
    else:
        _source_text.pop(session_id, None)


def source_text_of(session: Session) -> str | None:
    value = getattr(session, "source_text", None)
    if isinstance(value, str) and value.strip():
        return value.strip()
    stored = _source_text.get(session.id)
    return stored.strip() if stored else None


def _claims(raw: list[Any]) -> list[Claim]:
    claims = []
    for i, item in enumerate(raw[:8], start=1):
        if isinstance(item, dict) and item.get("text"):
            claims.append(Claim(id=str(item.get("id") or f"c{i}"), text=str(item["text"])))
        elif isinstance(item, str) and item.strip():
            claims.append(Claim(id=f"c{i}", text=item.strip()))
    return claims or [Claim(id="c1", text="The core idea can be stated in plain language")]


def _rubric_from(data: dict[str, Any], fallback_rubric: Rubric) -> Rubric:
    jargon = [str(term).strip() for term in data.get("jargon") or [] if str(term).strip()][:12]
    return Rubric(
        claims=_claims(data.get("claims") or []),
        misconceptions=[str(x) for x in (data.get("misconceptions") or [])][:8] or fallback_rubric.misconceptions,
        jargon=jargon or fallback_rubric.jargon,
        analogy_targets=[str(x) for x in (data.get("analogy_targets") or [])][:6] or fallback_rubric.analogy_targets,
    )


async def prepare(session: Session) -> None:
    """Fill the pretest question, sources, rubric and brief, in that order."""
    notes.ensure_seeds()
    session.pretest = Pretest(question=fallback.pretest_question(session.topic, session.goal))
    save(session)

    material = source_text_of(session)
    sources: list[Source] = []
    hits: list[dict[str, Any]] = []
    cached = False
    if material:
        session.brief = Brief(sources=[], cached=False)
        save(session)
    else:
        sources, hits, cached = await research.search(session.topic, session.goal)
        if not sources:
            sources = fallback.fallback_sources(session.topic)
            cached = True
        session.brief = Brief(sources=sources, cached=cached)
        save(session)

    brief_md, rubric, cluster, tags = fallback.fallback_pack(session, material, hits)
    prompt = _prepare_prompt(session, material, hits)
    data = await llm.complete_json(prompt, name="feynman_prepare", schema=PREPARE_SCHEMA)
    if data:
        brief_md = str(data.get("brief_markdown") or brief_md)
        rubric = _rubric_from(data, rubric)
        cluster = str(data.get("cluster") or cluster)
        tags = [str(tag) for tag in (data.get("tags") or tags)][:8]

    if material:
        brief_md = (
            "You brought your own material. Feynman will not teach it back to you. "
            "The notes stay hidden. Explain it from memory.\n"
        )
        session.brief = Brief(markdown=brief_md, sources=[], cached=False)
    else:
        session.brief = Brief(markdown=brief_md, sources=sources, cached=cached)
    session.rubric = rubric
    _session_meta[session.id] = {"cluster": cluster, "tags": tags, "source_text": material}
    save(session)


async def file_note(session: Session) -> str:
    notes.ensure_seeds()
    meta_hint = _session_meta.get(session.id) or {}
    cluster = str(meta_hint.get("cluster") or (session.topic.split()[0].title() if session.topic else "General"))
    tags = list(meta_hint.get("tags") or [])
    mastery = session.result.mastery if session.result else "learning"
    slug = notes.unique_slug(session.topic, keep=session.note_slug)
    previous = None
    existing = notes.read_raw(slug)
    if existing:
        previous = str(existing[0].get("next_review") or "") or None
        cluster = str(existing[0].get("cluster") or cluster)
        tags = list(existing[0].get("tags") or tags)
    links = notes.related_links(session.topic, session.topic, cluster, exclude=slug)
    sources = notes.session_sources(session)
    body = fallback.fallback_note(session, cluster, links, sources)
    packed = await llm.complete_json(
        _note_prompt(session, cluster, links, sources),
        name="feynman_note",
        schema=NOTE_SCHEMA,
    )
    if packed:
        body = str(packed.get("markdown") or body)
        cluster = str(packed.get("cluster") or cluster)
        tags = [str(tag) for tag in (packed.get("tags") or tags)][:8]
        if links and "[[" not in body:
            body = body.rstrip() + "\n\nRelated: " + ", ".join(f"[[{item}]]" for item in links) + "\n"
    today = date.today().isoformat()
    frontmatter = {
        "title": session.topic,
        "cluster": cluster,
        "tags": tags,
        "mastery": mastery,
        "last_reviewed": today,
        "next_review": notes.next_review_for(mastery, previous),
        "sources": sources,
    }
    notes.write_note(slug, frontmatter, body)
    session.note_slug = slug
    save(session)
    return slug


async def read_note(slug: str) -> dict | None:
    notes.ensure_seeds()
    raw = notes.read_raw(slug)
    if raw is None:
        return None
    meta, body = raw
    safe = notes.safe_slug(slug)
    return {"slug": safe, "frontmatter": meta, "markdown": body}


async def graph() -> dict:
    notes.ensure_seeds()
    nodes, links = [], []
    known = set(notes.list_slugs())
    for slug in notes.list_slugs():
        raw = notes.read_raw(slug)
        if not raw:
            continue
        meta, body = raw
        nodes.append({
            "slug": slug,
            "title": meta.get("title") or slug,
            "cluster": meta.get("cluster") or "General",
            "mastery": meta.get("mastery") or "learning",
            "next_review": str(meta.get("next_review") or ""),
        })
        for target in notes.wiki_targets(body):
            if target in known and target != slug:
                links.append({"source": slug, "target": target})
    return {"nodes": nodes, "links": links}


def _prepare_prompt(session: Session, material: str | None, hits: list[dict[str, Any]]) -> list[dict[str, str]]:
    if material:
        evidence = material[:8000]
        task = (
            "The learner pasted their own notes or an AI answer. Do not write a teaching brief. "
            "Build a hidden grading rubric from that material only."
        )
    else:
        evidence = "\n\n".join(
            f"{hit['title']} ({hit['url']}): {' '.join(hit.get('highlights') or [])}" for hit in hits
        ) or "No live sources were available. Use reliable first-principles knowledge."
        task = "Write a short reading brief a learner can finish in about a minute, then a hidden rubric."
    system = (
        "You prepare a Feynman Technique session. The rubric is hidden from the learner. "
        "Claims must be checkable in plain language. Jargon has at most 12 terms. "
        "Return JSON only."
    )
    user = (
        f"Topic: {session.topic}\nGoal: {session.goal}\n{task}\n\nMaterial:\n{evidence}\n\n"
        "brief_markdown should be concise Markdown. If the learner brought their own material, "
        "brief_markdown may be a one-line hide notice."
    )
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


def _note_prompt(session: Session, cluster: str, links: list[str], sources: list[str]) -> list[dict[str, str]]:
    result = session.result.model_dump() if session.result else {}
    system = (
        "Write an Obsidian-compatible Markdown note body. No YAML frontmatter. "
        "Plain-language explanation first. Then gaps repaired, open questions, wiki-links, sources. "
        "Use [[slug]] links only from the provided list. Return JSON only."
    )
    user = (
        f"Title: {session.topic}\nGoal: {session.goal}\nCluster hint: {cluster}\n"
        f"Allowed wiki-links: {links}\nSources: {sources}\nResult: {result}"
    )
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]
