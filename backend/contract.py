"""Shared types and session store. Must match docs/CONTRACT.md."""
import asyncio
import json
import logging
import secrets
import time
from collections import defaultdict
from collections.abc import Callable
from typing import Literal

from pydantic import BaseModel, Field, model_validator
from pydantic_core import to_json

from backend import cloud

log = logging.getLogger(__name__)

Stage = Literal["pretest", "research", "brief", "gap", "grill", "repair", "filed"]
Phase = Literal["pretest", "recall", "probe", "quiz", "explain", "repair"]
Mastery = Literal["learning", "shaky", "mastered"]
Avatar = Literal["idle", "listening", "thinking", "skeptical", "probing", "impressed", "mastered"]
Strictness = Literal["low", "medium", "hard"]
Verdict = Literal["clear", "partial", "wrong", "stuck"]
SpeechKind = Literal["question", "probe", "skeptical", "praise", "close", "go_on"]


class Pretest(BaseModel):
    question: str | None = None
    answer: str | None = None


class Source(BaseModel):
    title: str
    url: str = ""  # empty for an uploaded file
    detail: str = ""  # shown after the title, such as "Wikipedia" or "Your upload · 18 pages"
    kind: Literal["web", "upload", "link"] = "web"


class Weights(BaseModel):
    accuracy: int = Field(default=35, ge=0, le=100)
    plain: int = Field(default=25, ge=0, le=100)
    completeness: int = Field(default=25, ge=0, le=100)
    followups: int = Field(default=15, ge=0, le=100)

    @model_validator(mode="after")
    def whole(self):
        if self.accuracy + self.plain + self.completeness + self.followups != 100:
            raise ValueError("The weights must add up to 100")
        return self


class Settings(BaseModel):
    """Chosen on the Settings page and sent with each new session."""

    strictness: Strictness = "medium"
    weights: Weights = Field(default_factory=Weights)
    voice: Literal["calm", "warm", "bright", "steady"] = "calm"
    pace: float = Field(default=1.0, ge=0.5, le=2.0)


class Material(BaseModel):
    """Something the learner added: a file, an image or a link."""

    id: str = Field(default_factory=lambda: "m_" + secrets.token_urlsafe(9))
    name: str
    kind: Literal["pdf", "text", "image", "link"]
    detail: str
    url: str = ""
    text: str = Field(default="", exclude=True)


class StartingPoint(BaseModel):
    """What the learner already knows, as short topic labels. Never the answers."""

    solid: list[str] = []
    fuzzy: list[str] = []
    unheard: list[str] = []
    terms: list[str] = []  # words the learner used in the last answer without explaining them
    goal_clear: bool = False


class Scene(BaseModel):
    title: str
    before: str = ""
    key: str  # the highlighted words of the caption
    after: str = ""
    focus: int = 0  # which label is lit, or which valley picture is shown


class Visual(BaseModel):
    kind: Literal["valley", "flow", "cycle"]
    title: str
    labels: list[str] = []
    scenes: list[Scene]


class Question(BaseModel):
    """A question card. Only public() may reach the browser before it is answered."""

    id: str
    kind: Literal["single", "multi", "tf", "explain"]
    prompt: str
    options: list[str] = []
    correct: list[int] = []
    why: str = ""

    def public(self) -> dict:
        return self.model_dump(include={"id", "kind", "prompt", "options"})


class Brief(BaseModel):
    markdown: str | None = None
    sources: list[Source] = []
    cached: bool = False
    search_failed: bool = False  # the web search broke, so the doc does without it


class Claim(BaseModel):
    id: str
    text: str
    required: bool = True


class Rubric(BaseModel):
    claims: list[Claim] = []
    misconceptions: list[str] = []
    jargon: list[str] = Field(default=[], max_length=12)
    analogy_targets: list[str] = []


class Line(BaseModel):
    role: Literal["learner", "feynman"]
    phase: Phase
    text: str


class Gap(BaseModel):
    id: str
    prompt: str
    status: Literal["open", "repaired", "skipped"] = "open"


class JargonEvent(BaseModel):
    phrase: str
    resolved: bool = False


class Score(BaseModel):
    """Weighted understanding from 0 to 100. See backend/grill/scoring.py."""

    total: int = 0
    line: int = 80  # the mastery line
    strictness: Strictness = "medium"
    parts: dict[str, int] = {}
    weights: Weights = Field(default_factory=Weights)


class Result(BaseModel):
    mastery: Mastery = "learning"
    final: bool = False
    covered: list[str] = []
    gaps: list[Gap] = []
    jargon_events: list[JargonEvent] = []
    analogy: str | None = None
    transcript: list[Line] = []
    score: Score | None = None
    clearest: str | None = None  # the learner's best line, word for word
    questions: int = 0
    minutes: int = 0


class ErrorInfo(BaseModel):
    code: str
    message: str
    retryable: bool = False
    retry_after: float | None = None  # seconds, when the service asked us to slow down


class Turn(BaseModel):
    """One thing for Feynman to say."""

    text: str
    kind: SpeechKind = "probe"
    avatar: Avatar = "probing"
    jargon: str | None = None


class Held(BaseModel):
    """A question in progress when the voice connection moved to a new one."""

    phase: Phase
    turn: Turn
    said: str = ""  # the answer so far. Empty if the question was not asked yet.


class Session(BaseModel):
    id: str = Field(default_factory=lambda: "s_" + secrets.token_urlsafe(9))
    topic: str
    goal: str
    stage: Stage = "pretest"
    pretest: Pretest = Field(default_factory=Pretest)
    brief: Brief | None = None
    result: Result | None = None
    note_slug: str | None = None
    error: ErrorInfo | None = None
    settings: Settings = Field(default_factory=Settings)
    materials: list[Material] = []
    starting_point: StartingPoint | None = None
    visual: Visual | None = None
    doc_saved: bool = False
    created_at: float = Field(default_factory=time.time)

    # Server only. exclude=True keeps these out of every response.
    rubric: Rubric | None = Field(default=None, exclude=True)
    source_text: str | None = Field(default=None, exclude=True)  # the learner's own material, if they pasted any
    transcript: list[Line] = Field(default_factory=list, exclude=True)
    jargon_events: list[JargonEvent] = Field(default_factory=list, exclude=True)
    quiz: list[Question] | None = Field(default=None, exclude=True)  # None until it is written
    visual_shown: bool = Field(default=False, exclude=True)  # it plays by itself once
    step: int = Field(default=0, exclude=True)  # how far into the test we are
    dropped: int = Field(default=0, exclude=True)  # steps that turned out not to be needed
    explained: list[str] = Field(default_factory=list, exclude=True)  # claim ids heard so far
    answers: dict[int, Verdict] = Field(default_factory=dict, exclude=True)  # 0 is the recall, then the probes
    marks: dict[str, float] = Field(default_factory=dict, exclude=True)  # question id to 0-1
    verdicts: dict[str, str] = Field(default_factory=dict, exclude=True)  # claim id to the grader's verdict
    pack: dict = Field(default_factory=dict, exclude=True)  # what the research found: evidence, hits, cluster, tags
    jobs: dict[str, float] = Field(default_factory=dict, exclude=True)  # background work, and until when it is taken
    gap_ends: float = Field(default=0, exclude=True)
    held: Held | None = Field(default=None, exclude=True)
    voice: float = Field(default=0, exclude=True)  # when the current voice connection was opened


_sessions: dict[str, Session] = {}
_listeners: dict[str, list[Callable[[Stage], None]]] = {}


def get(session_id: str) -> Session | None:
    return _sessions.get(session_id)


def save(session: Session) -> None:
    _sessions[session.id] = session
    if cloud.ON and session.id not in _queued:
        _queued.add(session.id)
        cloud.spawn(_flush(session.id))


# ---------- sharing sessions between servers, on Vercel only ----------

# The store has no transactions, so a session is kept in parts that are rarely written by two servers at once.
PARTS = {
    "start": ("id", "topic", "goal", "settings", "materials", "source_text", "created_at"),
    "stage": ("stage", "gap_ends"),
    "pretest": ("pretest",),
    "research": ("brief", "rubric", "pack"),
    "quiz": ("quiz",),
    "visual": ("visual",),
    "jobs": ("jobs", "error"),
    "note": ("note_slug", "doc_saved"),
    "voice": ("voice",),
    "talk": ("starting_point", "transcript", "jargon_events", "visual_shown", "step", "dropped", "explained",
             "answers", "marks", "verdicts", "result", "held"),
}


class _Copy:
    """What this server knows about the stored session."""

    def __init__(self) -> None:
        self.version: str | None = None  # changes after every write, so most checks read only this
        self.parts: dict[str, dict] = {}  # name to {"at": when it was written, "fields": {...}}


_copies: defaultdict[str, _Copy] = defaultdict(_Copy)
_locks: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
_queued: set[str] = set()


async def _flush(session_id: str) -> None:
    _queued.discard(session_id)
    await sync(session_id)


def _fields(session: Session) -> dict:
    """Every field as JSON, also the ones that never reach the browser. Material.text is stored on its own."""
    return {name: json.loads(to_json(getattr(session, name))) for name in Session.model_fields}


async def sync(session_id: str) -> Session | None:
    """The session, after exchanging changes with other servers.

    A field changed here since the last time wins. Every other field takes the newest stored value. The
    Session object stays the same one, so work in progress sees the news.
    """
    if not cloud.ON:
        return get(session_id)
    async with _locks[session_id]:
        key, copy = f"session:{session_id}", _copies[session_id]
        try:
            version, newer = await cloud.get(key), {}
            if version and version != copy.version:
                found = await asyncio.gather(*(cloud.get(f"{key}:{part}") for part in PARTS))
                # A read can be older than what we have, so compare the times.
                newer = {part: x for part, x in zip(PARTS, found)
                         if x and x["at"] > copy.parts.get(part, {"at": 0})["at"]}
        except Exception:
            if session_id not in _sessions:
                raise
            log.exception("could not read session %s from the store", session_id)
            return _sessions[session_id]
        session = _sessions.get(session_id)
        if session is None:
            if "start" not in newer:
                return None
            copy.version, copy.parts = version, newer
            session = _sessions[session_id] = Session.model_validate(
                {name: value for x in newer.values() for name, value in x["fields"].items()})
            return session

        mine, news, writes = _fields(session), {}, {}
        for part, names in PARTS.items():
            before = copy.parts.get(part) if version else None  # with no version, the store forgot the session
            latest = newer.get(part) or before or {"at": 0, "fields": {}}
            changed = {n: mine[n] for n in names if before is None or mine[n] != before["fields"].get(n)}
            if before is None and part in newer:
                changed = {}
            merged = {**{n: mine[n] for n in names}, **latest["fields"], **changed}
            news |= {n: merged[n] for n in names if merged[n] != mine[n]}
            if changed:
                writes[part] = {"at": max(time.time(), latest["at"] + 0.001), "fields": merged}
            elif latest["at"]:
                copy.parts[part] = latest
        if news:
            fresh = Session.model_validate({**mine, **news})
            for name in news:
                setattr(session, name, getattr(fresh, name))
            if "stage" in news:
                _tell(session)
        # Not the version we are about to write: another server may write at the same moment, and we must see that.
        copy.version = version
        if writes:
            try:
                await asyncio.gather(*(cloud.put(f"{key}:{part}", x) for part, x in writes.items()))
                await cloud.put(key, secrets.token_hex(4))
                copy.parts |= writes
            except Exception:
                log.exception("could not store session %s", session_id)  # the next sync tries again
        return session


def _tell(session: Session) -> None:
    for listener in list(_listeners.get(session.id, [])):
        listener(session.stage)


def set_stage(session: Session, stage: Stage) -> None:
    """The only way to change a stage. Tells the open voice socket too."""
    if session.stage == stage:
        return
    session.stage = stage
    save(session)
    _tell(session)


def on_stage(session_id: str, listener: Callable[[Stage], None]) -> Callable[[], None]:
    """Subscribe to stage changes. Returns a function that unsubscribes."""
    _listeners.setdefault(session_id, []).append(listener)

    def off() -> None:
        listeners = _listeners.get(session_id, [])
        if listener in listeners:
            listeners.remove(listener)
        if not listeners:
            _listeners.pop(session_id, None)

    return off


async def wait_for(ready: Callable[[], bool], timeout: float) -> bool:
    """Wait until another task has filled something in on a session."""
    deadline = asyncio.get_running_loop().time() + timeout
    while not ready():
        if asyncio.get_running_loop().time() >= deadline:
            return False
        await asyncio.sleep(0.05)
    return True
