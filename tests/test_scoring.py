import pytest

from backend.contract import Claim, JargonEvent, Line, Question, Result, Rubric, Session, Settings
from backend.grill import quiz, scoring


def session(**settings):
    s = Session(topic="Locks", goal="Explain", settings=Settings(**settings))
    s.rubric = Rubric(claims=[Claim(id="c1", text="a"), Claim(id="c2", text="b")])
    s.transcript = [Line(role="learner", phase="recall", text="The key lifts the pins.")]
    s.answers, s.explained = {0: "clear", 1: "clear"}, ["c1", "c2"]
    s.verdicts = {"c1": "explained", "c2": "explained"}
    return s


def test_a_failed_gate_stays_below_the_line():
    s = session(strictness="low")
    assert scoring.score(s, False).total == 69
    assert scoring.score(s, True).total == 100
    assert scoring.score(s).total < 70  # nor during the test


def test_a_passed_gate_can_still_fall_short():
    s = session(strictness="hard")
    s.marks, s.quiz = {"q": 0.0}, [Question(id="q", kind="multi", prompt="?")]
    result = Result(mastery="mastered", covered=["c1", "c2"], analogy="a diary",
                    jargon_events=[JargonEvent(phrase="tumbler"), JargonEvent(phrase="shear line")])
    done = scoring.finish(s, result)
    assert done.score.total < 90 and done.mastery == "shaky"


def test_weights_change_the_score():
    even = session()
    even.answers = {0: "clear", 1: "stuck"}
    followups = session(weights={"accuracy": 0, "plain": 0, "completeness": 0, "followups": 100})
    followups.answers = {0: "clear", 1: "stuck"}
    assert scoring.score(followups, True).total == 0 < scoring.score(even, True).total


SINGLE = Question(id="s", kind="single", prompt="?", options=["Bigger steps", "Smaller steps", "The same steps"], correct=[1], why="w")
MULTI = Question(id="m", kind="multi", prompt="?", options=["One", "Two", "Three", "Four"], correct=[0, 2, 3], why="w")
TF = Question(id="t", kind="tf", prompt="?", options=["True", "False"], correct=[1], why="w")


@pytest.mark.parametrize("question,spoken,chosen", [
    (SINGLE, "b", [1]), (SINGLE, "Option A.", [0]), (SINGLE, "I think a smaller steps thing", [1]),
    (SINGLE, "the second one", [1]), (SINGLE, "a or b", []), (SINGLE, "no idea", []),
    (MULTI, "A, C and D", [0, 2, 3]), (MULTI, "all of them", [0, 1, 2, 3]),
    (TF, "That is not true", [1]), (TF, "True", [0]), (TF, "hmm", []),
])
def test_pick(question, spoken, chosen):
    assert quiz.pick(question, spoken) == chosen


def test_mark():
    assert quiz.mark(MULTI, [0, 2, 3])[:2] == (1.0, "All of them")
    value, headline, feedback = quiz.mark(MULTI, [0, 3])
    assert (round(value, 2), headline) == (0.67, "Two of three right") and "three" in feedback
    assert quiz.mark(MULTI, [1])[0] == 0
    assert quiz.mark(SINGLE, [])[0] == 0
