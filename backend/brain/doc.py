"""The study doc and its animated visual."""
from __future__ import annotations

import logging
import os
import re
from typing import Any

from backend import failures
from backend.contract import Material, Scene, Session, Source, Visual
from backend.grill.llm import LLMError, ask_json
from backend.grill.real import _object

log = logging.getLogger(__name__)

STRING = {"type": "string"}
SECTION = _object(heading=STRING, body=STRING)
DOC_SCHEMA = _object(title=STRING, intro=STRING, s1=SECTION, s2=SECTION, s3=SECTION, s4=SECTION, say_it_back=STRING)

SITES = {"wikipedia.org": "Wikipedia", "github.io": "GitHub", "youtube.com": "YouTube", "britannica.com": "Britannica",
         "khanacademy.org": "Khan Academy", "developer.mozilla.org": "MDN", "stanford.edu": "Stanford", "mit.edu": "MIT"}


def site(url: str) -> str:
    host = re.sub(r"^https?://(www\.)?", "", url).split("/")[0].lower()
    return next((name for end, name in SITES.items() if host == end or host.endswith("." + end)), host)


def material_sources(materials: list[Material]) -> list[Source]:
    out = []
    for item in materials:
        if item.kind == "link":
            out.append(Source(title=item.name, url=item.url, detail=f"{site(item.url)} · your link", kind="link"))
        else:
            extra = item.detail.split(" · ")[-1]
            pages = f" · {extra}" if "page" in extra else ""
            out.append(Source(title=item.name, detail=f"Your upload{pages}", kind="upload"))
    return out


def has_model() -> bool:
    return bool(os.getenv("GROQ_API_KEY" if "/" in model() else "SARVAM_API_KEY", "").strip())


def model() -> str:
    return os.getenv("LIVE_LLM") or "sarvam-105b-conversations"


def _cites(text: str, count: int) -> str:
    """Drop citations that point at a source that does not exist."""
    text = re.sub(r"\[(\d+(?:\s*,\s*\d+)+)\]", lambda m: "".join(f"[{n.strip()}]" for n in m[1].split(",")), text)
    return re.sub(r"\s?\[(\d+)\]", lambda m: m[0] if 1 <= int(m[1]) <= count else "", text)


async def write(session: Session, evidence: str) -> str | None:
    """The doc as Markdown, or None if no model could write it."""
    if not has_model():
        return None
    start = session.starting_point
    known = "; ".join(start.solid) if start else ""
    gaps = "; ".join(start.fuzzy + start.unheard) if start else ""
    said = " / ".join(x.text for x in session.transcript if x.role == "learner" and x.phase == "pretest")
    system = """You write short study docs in the spirit of the Feynman Technique.
Plain words, short sentences, concrete pictures. Explain any technical word the moment you use it.
Never pad. Never praise. Write to one reader as "you"."""
    user = f"""Sources, numbered:
{evidence or "None. Use well established knowledge, and cite nothing."}

Topic: {session.topic}
Their goal: {session.goal}
What they said they know: {re.sub(r"[<>]", "", said) or "nothing yet"}
Already solid: {known or "unknown"}
Gaps to fill: {gaps or "unknown, so cover the core idea, how it works, and one example"}

Reply in JSON:
- "title": at most 6 words, ending in ", plainly".
- "intro": two sentences. What they already had right, if anything, and which gaps this doc fills.
- "s1" to "s4": four sections that build on each other. Start with one everyday picture that carries the whole idea.
  "heading": 2 to 6 plain words. "body": 60 to 110 words of Markdown in one or two paragraphs. Use a short list only for real steps.
  After a sentence that rests on a source, put its number in brackets, like [1].
- "say_it_back": one thing for them to explain out loud, starting with a verb such as "explain why"."""

    def check(data: dict[str, Any], last_attempt: bool) -> str:
        parts = [f"# {str(data['title']).strip()}", str(data["intro"]).strip()]
        for key in ("s1", "s2", "s3", "s4"):
            heading = str(data[key]["heading"]).strip("# \n")
            body = re.sub(r"^#+ .*$", "", str(data[key]["body"]), flags=re.M).strip()
            if not heading or len(body.split()) < 20:
                raise ValueError(f"{key} is too thin")
            parts += [f"## {heading}", body]
        parts += ["## Say it back", f"> **Try saying it back:** {str(data['say_it_back']).strip()}"]
        count = len(session.brief.sources) if session.brief else 0
        return _cites("\n\n".join(parts), count) + "\n"

    try:
        return await ask_json(model(), system, user, DOC_SCHEMA, check, timeout=45, max_tokens=2200)
    except LLMError as error:
        if failures.blocks(error):
            raise
        log.warning("no study doc: %s", error)
        return None


# ---------- visual ----------

SCENE = _object(title=STRING, before=STRING, key=STRING, after=STRING, focus={"type": "integer"})
VISUAL_SCHEMA = _object(
    kind={"type": "string", "enum": ["flow", "cycle"]}, title=STRING,
    label_1=STRING, label_2=STRING, label_3=STRING, label_4=STRING,
    scene_1=SCENE, scene_2=SCENE, scene_3=SCENE, scene_4=SCENE)

VALLEY = Visual(kind="valley", title="Rolling downhill", scenes=[
    Scene(title="The valley", before="Every setting of the model has a height.", key="Low ground", after="means fewer mistakes.", focus=0),
    Scene(title="Feel the slope", before="The slope points uphill,", key="so you step the other way.", focus=1),
    Scene(title="Steps shrink", before="Each step goes downhill, and", key="the steps shrink", after="as the ground flattens out.", focus=2),
    Scene(title="Too big a step", before="A huge step", key="jumps right over the bottom,", after="again and again.", focus=3),
    Scene(title="Rest at the bottom", before="When the ground is flat,", key="there’s nowhere lower to go.", focus=4),
])


async def draw(session: Session) -> Visual | None:
    """A few scenes the browser can draw and animate, or None."""
    if re.search(r"gradient descent", session.topic, re.I):
        return VALLEY.model_copy(deep=True)
    if not has_model() or not session.rubric:
        return None
    system = "You plan very simple animated diagrams for learners. Plain words a 12-year-old knows."
    user = f"""Topic: {session.topic}
Points it should show:
{chr(10).join(c.text for c in session.rubric.claims)}

Reply in JSON:
- "kind": "cycle" if the last stage leads back to the first, otherwise "flow".
- "title": 2 to 4 words.
- "label_1" to "label_4": the four things or stages a token moves through, in order. 1 to 3 words each.
- "scene_1" to "scene_4": one moment each, in order.
  "title": 2 to 4 words. "focus": which label is lit, 1 to 4.
  "before", "key", "after": the three pieces of ONE spoken sentence of at most 18 words. "key" holds the 2 to 5 words that matter most. "before" or "after" may be empty."""

    def check(data: dict[str, Any], last_attempt: bool) -> Visual:
        labels = [str(data[f"label_{i}"]).strip()[:28] for i in range(1, 5)]
        if not all(labels) or len({x.lower() for x in labels}) < 4:
            raise ValueError("labels repeat")
        scenes = []
        for i in range(1, 5):
            raw = data[f"scene_{i}"]
            scene = Scene(title=str(raw["title"]).strip(), before=str(raw["before"]).strip(), key=str(raw["key"]).strip(),
                          after=str(raw["after"]).strip(), focus=min(3, max(0, int(raw["focus"]) - 1)))
            if not scene.key or len(f"{scene.before} {scene.key} {scene.after}".split()) > 32:
                raise ValueError("bad caption")
            scenes.append(scene)
        return Visual(kind="cycle" if data["kind"] == "cycle" else "flow", title=str(data["title"]).strip()[:40],
                      labels=labels, scenes=scenes)

    try:
        return await ask_json(model(), system, user, VISUAL_SCHEMA, check, timeout=25, max_tokens=900)
    except LLMError as error:
        log.warning("no visual: %s", error)
        return None
