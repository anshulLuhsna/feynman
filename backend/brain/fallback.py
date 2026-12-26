"""Local brief, rubric, pretest and note text when keys or models are missing."""
from __future__ import annotations

from backend.contract import Claim, Rubric, Session, Source


def pretest_question(topic: str, goal: str) -> str:
    return (
        f"Before we start: what do you already think {topic} is, in your own words? "
        f"Aim at this goal: {goal}."
    )


def fallback_sources(topic: str) -> list[Source]:
    return [Source(title=f"Background on {topic}", url="https://en.wikipedia.org/wiki/Main_Page")]


def fallback_pack(session: Session, source_text: str | None, hits: list[dict]) -> tuple[str, Rubric, str, list[str]]:
    topic, goal = session.topic, session.goal
    evidence = source_text.strip() if source_text else _hits_text(hits)
    brief = (
        f"## {topic}\n\n"
        f"Goal: {goal}.\n\n"
        "Read this once, then we hide it.\n\n"
        "1. Name the core idea in plain words a 12-year-old could follow.\n"
        "2. Say how it actually works, step by step, without hiding behind a label.\n"
        "3. Give one concrete everyday example.\n"
    )
    if evidence:
        brief += "\n### What the material actually says\n\n" + evidence[:1800].strip() + "\n"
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


def fallback_note(session: Session, cluster: str, links: list[str], sources: list[str]) -> str:
    result = session.result
    mastery = result.mastery if result else "learning"
    gaps = result.gaps if result else []
    repaired = [gap.prompt for gap in gaps if gap.status == "repaired"]
    open_gaps = [gap.prompt for gap in gaps if gap.status != "repaired"]
    analogy = (result.analogy if result else None) or "No analogy was locked in this session."
    lines = [
        f"{session.topic} is something you should be able to teach in plain language.",
        "",
        f"Goal for this session: {session.goal}.",
        "",
        f"Mastery after the grill: {mastery}.",
        "",
        "## Plain-language explanation",
        "",
        analogy,
        "",
        "## Gaps repaired in this session",
        "",
    ]
    lines += [f"- {item}" for item in repaired] or ["- None recorded."]
    lines += ["", "## Open questions", ""]
    lines += [f"- {item}" for item in open_gaps] or ["- None. Recheck on the next review."]
    if links:
        lines += ["", "## Related", "", ", ".join(f"[[{slug}]]" for slug in links)]
    if sources:
        lines += ["", "## Sources", ""] + [f"- {url}" for url in sources]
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
