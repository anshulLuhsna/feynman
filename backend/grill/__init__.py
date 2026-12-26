"""Grill policy: what Feynman asks next, and how the session is graded.

This is the scripted version for mock mode. The real one (T6) keeps the same functions.
"""
from backend.contract import Gap, JargonEvent, Line, Result, Session, Turn

MAX_PROBES = 3

OPENER = Turn(text="Explain it to me from scratch. No notes.", kind="question")
SCRIPT = [
    Turn(text="You said encryption. What does that mean in plain words?",
         kind="skeptical", avatar="skeptical", jargon="encryption"),
    Turn(text="Better. So how does your browser know it reached the real site?"),
    Turn(text="Now give me one everyday thing that works the same way."),
]
GAP = Gap(id="c2", prompt="How does your browser know it reached the real site?")


def _said(session: Session, phase: str) -> list[Line]:
    return [line for line in session.transcript if line.role == "learner" and line.phase == phase]


async def next_turn(session: Session) -> Turn | None:
    """The next probe, or None when the grill is over."""
    asked = len(_said(session, "probe"))
    if asked >= MAX_PROBES:
        return None
    turn = SCRIPT[asked]
    if turn.jargon and not any(e.phrase == turn.jargon for e in session.jargon_events):
        session.jargon_events.append(JargonEvent(phrase=turn.jargon))
    return turn


async def check_repair(session: Session, gap: Gap, answer: str) -> bool:
    """Whether the learner's restatement closes the gap."""
    return bool(answer.strip())


async def grade(session: Session) -> Result:
    """Called after the grill and again after repair."""
    gaps = session.result.gaps if session.result else [GAP.model_copy()]
    final = all(gap.status != "open" for gap in gaps)
    repaired = all(gap.status == "repaired" for gap in gaps)
    enough = len(_said(session, "probe")) >= MAX_PROBES
    for event in session.jargon_events:
        event.resolved = enough
    return Result(
        mastery="mastered" if final and repaired and enough else "shaky",
        final=final,
        covered=["c1", "c3"] + ["c2"] * repaired,
        gaps=gaps,
        jargon_events=session.jargon_events,
        analogy="Like a locked box that only two people can open" if enough else None,
        transcript=session.transcript,
    )
