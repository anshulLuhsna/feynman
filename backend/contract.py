"""Shared types and session store. Must match docs/CONTRACT.md."""
import asyncio
import secrets
from collections.abc import Callable
from typing import Literal

from pydantic import BaseModel, Field

Stage = Literal["pretest", "research", "brief", "gap", "grill", "repair", "filed"]
Phase = Literal["pretest", "recall", "probe", "repair"]
Mastery = Literal["learning", "shaky", "mastered"]
Avatar = Literal["idle", "listening", "thinking", "skeptical", "probing", "impressed", "mastered"]
SpeechKind = Literal["question", "probe", "skeptical", "praise", "close"]


class Pretest(BaseModel):
    question: str | None = None
    answer: str | None = None


class Source(BaseModel):
    title: str
    url: str


class Brief(BaseModel):
    markdown: str | None = None
    sources: list[Source] = []
    cached: bool = False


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


class Result(BaseModel):
    mastery: Mastery = "learning"
    final: bool = False
    covered: list[str] = []
    gaps: list[Gap] = []
    jargon_events: list[JargonEvent] = []
    analogy: str | None = None
    transcript: list[Line] = []


class ErrorInfo(BaseModel):
    code: str
    message: str
    retryable: bool = False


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

    # Server only. exclude=True keeps these out of every response.
    rubric: Rubric | None = Field(default=None, exclude=True)
    source_text: str | None = Field(default=None, exclude=True)  # the learner's own material, if they pasted any
    transcript: list[Line] = Field(default_factory=list, exclude=True)
    jargon_events: list[JargonEvent] = Field(default_factory=list, exclude=True)


class Turn(BaseModel):
    """One thing for Feynman to say."""

    text: str
    kind: SpeechKind = "probe"
    avatar: Avatar = "probing"
    jargon: str | None = None


_sessions: dict[str, Session] = {}
_listeners: dict[str, list[Callable[[Stage], None]]] = {}


def get(session_id: str) -> Session | None:
    return _sessions.get(session_id)


def save(session: Session) -> None:
    _sessions[session.id] = session


def set_stage(session: Session, stage: Stage) -> None:
    """The only way to change a stage. Tells the open voice socket too."""
    if session.stage == stage:
        return
    session.stage = stage
    save(session)
    for listener in list(_listeners.get(session.id, [])):
        listener(stage)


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
