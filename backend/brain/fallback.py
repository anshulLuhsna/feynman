"""Local brief, rubric, pretest and note text when keys or models are missing."""
from __future__ import annotations

from backend.contract import Claim, Rubric, Session, Source


def pretest_question(topic: str, goal: str) -> str:
    return (
        f"Before I research anything, I want to hear what you already know. "
        f"The topic is {topic[:1].lower() + topic[1:] if topic[1:2].islower() else topic}. In your own words, what do you think is going on there?"
    )


def fallback_sources(topic: str) -> list[Source]:
    return [Source(title=f"Background on {topic}", url="https://en.wikipedia.org/wiki/Main_Page")]


def fallback_pack(session: Session, source_text: str | None, hits: list[dict]) -> tuple[str, Rubric, str, list[str]]:
    topic, goal = session.topic, session.goal
    evidence = source_text.strip() if source_text else _hits_text(hits)
    brief = (
        f"# {topic}\n\n"
        "Read this once, then we hide it.\n\n"
        "## What to look for\n\n"
        "1. Name the core idea in plain words a 12-year-old could follow.\n"
        "2. Say how it actually works, step by step, without hiding behind a label.\n"
        "3. Give one concrete everyday example.\n"
    )
    if evidence:
        brief += "\n## What the material says\n\n" + evidence[:1800].strip() + "\n"
    rubric = Rubric(
        claims=[
            Claim(id="c1", text=f"The core idea of {topic} can be stated in plain language"),
            Claim(id="c2", text=f"The mechanism behind {topic} can be walked through step by step"),
            Claim(id="c3", text=f"One concrete example shows {topic} in ordinary life"),
        ],
        misconceptions=[f"Using the right words for {topic} is the same as understanding it"],
        jargon=_guess_jargon(topic, evidence),
        analogy_targets=["An everyday object or chore that works the same way"],
    )
    cluster = topic.split()[0].title() if topic.split() else "General"
    tags = [part.lower() for part in topic.replace("/", " ").split()[:4] if part.isalnum()]
    return brief, rubric, cluster, tags or ["learning"]


def fallback_note(session: Session, links: list[str]) -> str:
    claims = session.rubric.claims if session.rubric else []
    lines = [f"{session.topic}, in plain words.", "", "## The points that matter", ""]
    lines += [f"- {claim.text}." if claim.text[-1:] not in ".!?" else f"- {claim.text}" for claim in claims] \
        or [f"- {session.goal}"]
    if links:
        lines += ["", "Related: " + ", ".join(f"[[{slug}]]" for slug in links)]
    return "\n".join(lines) + "\n"


def _hits_text(hits: list[dict]) -> str:
    chunks = []
    for hit in hits:
        bits = " ".join(hit.get("highlights") or [])
        chunks.append(f"- {hit.get('title')}: {bits}".strip())
    return "\n".join(chunks)


def _guess_jargon(topic: str, evidence: str) -> list[str]:
    words = []
    for raw in (topic + " " + evidence).replace("/", " ").split():
        token = "".join(ch for ch in raw if ch.isalnum())
        if len(token) >= 4 and token[0].isupper() and token.lower() not in {w.lower() for w in words}:
            words.append(token)
        if len(words) >= 8:
            break
    return words[:12]
