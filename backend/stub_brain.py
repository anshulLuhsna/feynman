"""Canned brain. Used in mock mode, and until backend/brain exists.

backend/brain needs the same four functions: prepare, file_note, read_note, graph.
"""
import asyncio

from backend.contract import Brief, Claim, Pretest, Rubric, Session, Source, save

SEEDS = {
    "public-key-cryptography": ("Public key cryptography", "Security", "mastered", ["https"]),
    "https": ("HTTPS", "Security", "shaky", ["public-key-cryptography", "dns"]),
    "dns": ("DNS", "Networking", "learning", ["https"]),
}
_filed: dict[str, Session] = {}


async def prepare(session: Session) -> None:
    """Fill the pretest question, sources, rubric and brief, in that order."""
    session.pretest = Pretest(question="Before we start: what do you think stops a stranger reading your password?")
    save(session)
    await asyncio.sleep(1)
    session.brief = Brief(
        sources=[Source(title="What is HTTPS?", url="https://developer.mozilla.org/en-US/docs/Glossary/HTTPS")],
        cached=True,
    )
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
    session.brief.markdown = (
        "## How HTTPS keeps a login safe\n\n"
        "1. Your browser checks that it reached the real site.\n"
        "2. The two sides agree on a secret key.\n"
        "3. Every message is locked with that key.\n"
    )
    save(session)


async def file_note(session: Session) -> str:
    slug = session.note_slug or "how-https-keeps-a-login-safe"
    _filed[slug] = session
    return slug


async def read_note(slug: str) -> dict | None:
    if slug in _filed:
        session = _filed[slug]
        title, cluster, links = session.topic, "Security", ["https", "public-key-cryptography"]
        mastery = session.result.mastery if session.result else "learning"
    elif slug in SEEDS:
        title, cluster, mastery, links = SEEDS[slug]
    else:
        return None
    frontmatter = {"title": title, "cluster": cluster, "tags": [], "mastery": mastery,
                   "last_reviewed": "2026-12-26", "next_review": "2026-12-27", "sources": []}
    body = f"A sample note about {title}.\n\nRelated: " + ", ".join(f"[[{s}]]" for s in links)
    return {"slug": slug, "frontmatter": frontmatter, "markdown": body}


async def graph() -> dict:
    nodes, links = [], []
    for slug in {**SEEDS, **_filed}:
        note = await read_note(slug)
        meta = note["frontmatter"]
        nodes.append({"slug": slug, **{k: meta[k] for k in ("title", "cluster", "mastery", "next_review")}})
    for slug, seed in SEEDS.items():
        links += [{"source": slug, "target": target} for target in seed[3]]
    for slug in _filed:
        links += [{"source": slug, "target": target} for target in ("https", "public-key-cryptography")]
    return {"nodes": nodes, "links": links}
