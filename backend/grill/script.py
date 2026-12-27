"""Scripted grill for mock mode. Same functions as real.py, no models."""
from backend.contract import Gap, JargonEvent, Line, Question, Result, Session, StartingPoint, Turn
from backend.grill import scoring

MAX_PROBES = 3

OPENER = Turn(text="Explain it to me from scratch. No notes.", kind="question")
SCRIPT = [
    Turn(text="You said encryption. What does that mean in plain words?",
         kind="skeptical", avatar="skeptical", jargon="encryption"),
    Turn(text="Better. So how does your browser know it reached the real site?"),
    Turn(text="Now give me one everyday thing that works the same way."),
]
START = [
    (StartingPoint(solid=["The goal: keep the password private"], fuzzy=["How it gets hidden", "Who it is hidden from"],
                   unheard=["How the browser knows the site is real", "Where the shared key comes from"],
                   terms=["password"], goal_clear=True),
     Turn(text="Good start, the password does get hidden. Hidden from whom, though?")),
    (StartingPoint(solid=["The goal: keep the password private", "Someone in between could be reading"],
                   fuzzy=["What “scrambled” means, in plain words"],
                   unheard=["How the browser knows the site is real", "Where the shared key comes from"],
                   terms=["encrypted"], goal_clear=True),
     Turn(text="That is a real picture. You said encrypted, so let us keep that word for later. "
               "One more: how do both sides end up with the same key?")),
    (StartingPoint(solid=["The goal: keep the password private", "Someone in between could be reading"],
                   fuzzy=["What “scrambled” means, in plain words", "Where the shared key comes from"],
                   unheard=["How the browser knows the site is real"], goal_clear=True), None),
]
QUIZ = [
    Question(id="q_single", kind="single", prompt="What does the lock in the address bar tell you?",
             options=["The site is honest", "The connection is private", "The site is fast"], correct=[1],
             why="The lock is about the connection. A dishonest site can have one too."),
    Question(id="q_multi", kind="multi", prompt="What could a stranger do if the login was not scrambled?",
             options=["Read your password", "Make your screen brighter", "Change the page you see", "Log in as you"],
             correct=[0, 2, 3], why="Plain messages can be read and changed by anyone they pass through."),
    Question(id="q_tf", kind="tf", prompt="If a site has the lock, you can trust the people who run it.",
             options=["True", "False"], correct=[1], why="The lock proves which site you reached, not that it is honest."),
    Question(id="q_explain", kind="explain", prompt="In one sentence, why does the browser check the site before it sends "
                                                    "your password?"),
]
GAP = Gap(id="c2", prompt="How does your browser know it reached the real site?")


def _said(session: Session, phase: str) -> list[Line]:
    return [line for line in session.transcript if line.role == "learner" and line.phase == phase]


async def starting_point(session: Session) -> tuple[StartingPoint, Turn | None]:
    asked = len(_said(session, "pretest"))
    return START[min(max(asked, 1), len(START)) - 1]


async def make_quiz(session: Session) -> list[Question]:
    return [q.model_copy() for q in QUIZ]


async def judge_explanation(session: Session, question: Question, answer: str) -> tuple[float, str, str]:
    if not answer.strip():
        return 0.0, "Not yet", "Nothing came through. We will come back to this one."
    return 1.0, "Clear", "Checking who you are talking to first is the whole trick."


async def next_turn(session: Session) -> Turn | None:
    """The next probe, or None when the grill is over."""
    asked = len(_said(session, "probe"))
    if asked >= MAX_PROBES:
        return None
    turn = SCRIPT[asked]
    session.answers[asked] = ["partial", "clear", "stuck"][asked]
    session.explained = ["c1"] if asked else []
    if turn.jargon and not any(e.phrase == turn.jargon for e in session.jargon_events):
        session.jargon_events.append(JargonEvent(phrase=turn.jargon))
    return turn


async def check_repair(session: Session, gap: Gap, answer: str, last_try: bool) -> tuple[bool, Turn | None]:
    """Whether the answer closes the gap, and a second question if it does not."""
    return bool(answer.strip()), None


async def grade(session: Session) -> Result:
    """Called after the grill and again after repair."""
    gaps = session.result.gaps if session.result else [GAP.model_copy()]
    final = all(gap.status != "open" for gap in gaps)
    repaired = all(gap.status == "repaired" for gap in gaps)
    enough = len(_said(session, "probe")) >= MAX_PROBES
    for event in session.jargon_events:
        event.resolved = enough
    return scoring.finish(session, Result(
        mastery="mastered" if final and repaired and enough else "shaky",
        final=final,
        covered=["c1", "c3"] + ["c2"] * repaired,
        gaps=gaps,
        jargon_events=session.jargon_events,
        analogy="Like a locked box that only two people can open" if enough else None,
        transcript=session.transcript,
        clearest="Like a locked box where only you and your friend have the key." if enough else None,
    ))
