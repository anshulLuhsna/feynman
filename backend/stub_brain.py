"""Canned brain for mock mode. No files, no models. Same functions as backend/brain."""
import asyncio
from datetime import date, timedelta

from backend.contract import Brief, Claim, Pretest, Rubric, Scene, Session, Source, Visual, save

SEEDS = {
    "public-key-cryptography": ("Public key cryptography", "Cryptography", "mastered", 91, ["https"]),
    "hash-functions": ("Hash functions", "Cryptography", "shaky", 74, ["public-key-cryptography"]),
    "https": ("HTTPS", "Networking", "shaky", 72, ["public-key-cryptography", "dns", "certificates"]),
    "dns": ("DNS", "Networking", "learning", 58, ["https", "caching"]),
}
DOC = """# How HTTPS keeps a login safe, plainly

You already had the key idea: the password gets hidden on the way. This note fills the two gaps you mentioned, who it is hidden from and how both sides get the same key.

## The locked box picture

Picture sending a letter through a room full of strangers. Anyone can hold it, and anyone can read it. HTTPS puts the letter in a locked box first, so the strangers can still carry it but they cannot look inside.[1]

The “strangers” are every machine between you and the site: the café wifi, your internet provider, and a dozen others.

## Checking who is there

A lock is no use if you hand the box to the wrong person. So before anything is sent, the site shows an ID card. Your browser checks who signed it, and only carries on if it trusts the signer.[1]

## Agreeing on a key

The two sides then agree on a secret key that nobody listening can work out. Every message after that is scrambled with it.

`message + key = scrambled message`

1. Check the ID card.
2. Agree on a key.
3. Lock every message with it.

## Say it back

> **Try saying it back:** explain why checking the ID card has to come before sending the password.
"""
_filed: dict[str, Session] = {}


async def prepare(session: Session) -> None:
    """Fill the pretest question, sources and rubric, in that order."""
    session.pretest = Pretest(question="Before I research anything, I want to hear what you already know. "
                                       "What do you think stops a stranger reading your password?")
    save(session)
    await asyncio.sleep(1)
    from backend.brain.doc import material_sources
    session.brief = Brief(cached=True, sources=material_sources(session.materials) + [
        Source(title="What is HTTPS?", url="https://developer.mozilla.org/en-US/docs/Glossary/HTTPS", detail="MDN")])
    save(session)
    await asyncio.sleep(1)
    session.rubric = Rubric(
        claims=[
            Claim(id="c1", text="Messages are scrambled so that people in between cannot read them"),
            Claim(id="c2", text="A certificate shows the browser that it reached the real site"),
            Claim(id="c3", text="Both sides agree on a shared secret key first"),
        ],
        misconceptions=["HTTPS means the site itself is trustworthy"],
        jargon=["encryption", "certificate", "TLS", "public key"],
        analogy_targets=["A locked box that only two people can open"],
    )
    save(session)


async def write_doc(session: Session) -> None:
    session.brief.markdown = DOC
    save(session)


async def make_visual(session: Session) -> None:
    session.visual = Visual(kind="flow", title="A locked box", labels=["Your browser", "ID check", "Shared key", "The site"], scenes=[
        Scene(title="You press log in", before="Your password starts", key="in your browser,", after="as plain words.", focus=0),
        Scene(title="Who is there?", before="First, the browser", key="checks the site’s ID card.", focus=1),
        Scene(title="Agree on a key", before="Then both sides", key="agree on one secret key", after="that nobody else has.", focus=2),
        Scene(title="Locked and sent", before="Now the password travels", key="inside a locked box,", after="all the way there.", focus=3),
    ])
    save(session)


def _slug(session: Session) -> str:
    return session.note_slug or "how-https-keeps-a-login-safe"


async def save_doc(session: Session) -> str:
    session.note_slug = _slug(session)
    _filed[_slug(session)] = session
    return _slug(session)


async def file_note(session: Session) -> str:
    return await save_doc(session)


def _parts(slug: str) -> tuple | None:
    """(title, cluster, mastery, score, links, session)"""
    if slug in _filed:
        session = _filed[slug]
        result = session.result
        return (session.topic, "Networking", result.mastery if result else "learning",
                result.score.total if result and result.score else None,
                ["https", "public-key-cryptography", "certificates"], session)
    return (*SEEDS[slug], None) if slug in SEEDS else None


async def read_note(slug: str) -> dict | None:
    parts = _parts(slug)
    if parts is None:
        return None
    title, cluster, mastery, score, links, session = parts
    today = date.today()
    frontmatter = {"title": title, "cluster": cluster, "tags": [], "mastery": mastery,
                   "last_reviewed": today.isoformat(), "sources": [],
                   "next_review": (today + timedelta(days=7 if mastery == "mastered" else 1)).isoformat()}
    if score is not None:
        frontmatter |= {"score": score, "strictness": session.settings.strictness if session else "medium"}
    if mastery == "mastered":
        frontmatter["mastered"] = today.isoformat()
    body = (f"{title} means strangers can carry your message but not read it.\n\n## The picture\n\n"
            f"A locked box moves through a crowd. See [[{links[0]}]] for the lock itself.\n\n## What to remember\n\n"
            + "\n".join(f"- It leans on [[{x}]]." for x in links) + "\n")
    if session and session.result and session.result.clearest:
        body += f"\n> **In my words:** {session.result.clearest}\n"
    body += "\n## Sources\n\n1. [What is HTTPS?](https://developer.mozilla.org/en-US/docs/Glossary/HTTPS) · MDN\n"
    whole = await graph()
    names = {n["slug"]: {k: n[k] for k in ("slug", "title", "stub")} for n in whole["nodes"]}
    return {"slug": slug, "frontmatter": frontmatter, "markdown": body, "path": f"{cluster.lower()}/{slug}.md",
            "visual": session.visual.model_dump() if session and session.visual else None,
            "links_to": [names[x["target"]] for x in whole["links"] if x["source"] == slug],
            "linked_from": [names[x["source"]] for x in whole["links"] if x["target"] == slug]}


async def graph() -> dict:
    nodes, links = {}, []
    for slug in {**SEEDS, **_filed}:
        title, cluster, mastery, score, targets, _ = _parts(slug)
        nodes[slug] = {"slug": slug, "title": title, "cluster": cluster, "mastery": mastery, "score": score, "stub": False,
                       "path": f"{cluster.lower()}/{slug}.md", "next_review": (date.today() + timedelta(days=1)).isoformat()}
        links += [{"source": slug, "target": target} for target in targets]
    for link in links:
        nodes.setdefault(link["target"], {
            "slug": link["target"], "title": link["target"].replace("-", " ").capitalize(), "mastery": "learning",
            "cluster": nodes[link["source"]]["cluster"], "score": None, "stub": True, "path": "", "next_review": ""})
    return {"nodes": list(nodes.values()), "links": links}


async def export() -> list[tuple[str, str]]:
    found = [await read_note(slug) for slug in {**SEEDS, **_filed}]
    return [(note["path"], note["markdown"]) for note in found]
