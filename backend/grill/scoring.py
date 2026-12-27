"""The Understanding score. Models judge single answers, and this turns them into a number.

The score can never contradict the mastery gate: until the gate passes, it stays below the line.
"""
from backend.contract import Result, Score, Session

LINES = {"low": 70, "medium": 80, "hard": 90}
PLAN = ("recall", "probe", "single", "multi", "tf", "probe", "probe", "explain")

ACCURACY = {"clear": 1.0, "partial": 0.7, "wrong": 0.0}  # being stuck is not the same as being wrong
FOLLOW_UP = {"clear": 1.0, "partial": 0.6, "wrong": 0.2, "stuck": 0.0}
POINT = {"explained": 1.0, "partial": 0.6, "wrong": 0.0}


def _mean(values: list[float]) -> float | None:
    return sum(values) / len(values) if values else None


def parts(session: Session) -> dict[str, float | None]:
    """Each part from 0 to 1, or None while there is nothing to judge it on."""
    result = session.result
    kinds = {q.id: q.kind for q in session.quiz or []}
    cards = [mark for id_, mark in session.marks.items() if kinds.get(id_) in ("single", "multi", "tf")]
    explains = [mark for id_, mark in session.marks.items() if kinds.get(id_) == "explain"]
    needed = [c.id for c in session.rubric.claims if c.required] if session.rubric else []
    covered = result.covered if result else session.explained
    points = {**session.verdicts, **{c: "explained" for c in covered if c in session.verdicts}}

    spoken = [POINT[v] for v in points.values() if v in POINT] \
        or [ACCURACY[v] for v in session.answers.values() if v in ACCURACY]
    heard = any(x.role == "learner" and x.text.strip() and x.phase != "pretest" for x in session.transcript)
    events = result.jargon_events if result else session.jargon_events
    plain = None
    if heard:
        analogy = not result or bool(result.analogy)
        plain = max(0.0, 1.0 - 0.15 * (not analogy) - sum(0.05 if e.resolved else 0.3 for e in events))
        plain = _mean([plain, *explains])
    repairs = [{"repaired": 0.8, "skipped": 0.0}[g.status] for g in result.gaps if g.status != "open"] if result else []
    return {
        "accuracy": _mean(spoken + cards),
        "plain": plain,
        "completeness": sum(1.0 if c in covered else 0.5 * (points.get(c) == "partial") for c in needed) / len(needed)
        if needed and heard else None,
        "followups": _mean([FOLLOW_UP[v] for i, v in session.answers.items() if i] + explains + repairs),
    }


def score(session: Session, passed_gate: bool | None = None) -> Score:
    """The current score. passed_gate is None during the test, when there is no gate to compare with yet."""
    weights, line = session.settings.weights, LINES[session.settings.strictness]
    found = parts(session)
    known = {k: v for k, v in found.items() if v is not None}
    # A part that was never tested should not drag down a finished test, but it earns nothing during one.
    weight = 100 if passed_gate is None else sum(getattr(weights, k) for k in known)
    total = round(100 * sum(getattr(weights, k) * v for k, v in known.items()) / weight) if weight else 0
    if not passed_gate:
        total = min(total, line - 1)
    return Score(total=total, line=line, strictness=session.settings.strictness, weights=weights,
                 parts={k: round(100 * (v or 0)) for k, v in found.items()})


def finish(session: Session, result: Result) -> Result:
    """Fill in the numbers on a result whose claims, gaps and gate are already decided."""
    before, session.result = session.result, result
    try:
        gate = result.mastery == "mastered"
        result.score = score(session, gate)
    finally:
        session.result = before
    if gate and result.score.total < result.score.line:
        result.mastery = "shaky"
    result.questions = max(0, session.step - session.dropped)
    return result


def progress(session: Session) -> dict:
    """What the Understanding card shows during the test."""
    missing = 0
    if session.quiz is not None:
        have = {q.kind for q in session.quiz}
        missing = sum(kind not in have for kind in PLAN[session.step:] if kind not in ("recall", "probe"))
    total = max(1, len(PLAN) - session.dropped - missing)
    return {**score(session).model_dump(), "n": min(session.step - session.dropped + 1, total), "of": total,
            "answered": max(0, session.step - session.dropped)}
