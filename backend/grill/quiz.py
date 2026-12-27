"""Question cards: understanding a spoken choice, and marking it."""
import re
from difflib import SequenceMatcher

from backend.contract import Question

LETTERS = "abcd"
COUNT = ["None", "One", "Two", "Three", "Four"]
ORDINALS = {"first": 0, "second": 1, "third": 2, "fourth": 3, "last": -1}
STOP = {"the", "a", "an", "it", "you", "to", "of", "and", "is", "are", "i", "think", "or", "that", "in"}


def _words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9']+", text.lower())


def pick(question: Question, spoken: str) -> list[int]:
    """The options the learner named out loud, or an empty list if it is unclear."""
    words = _words(spoken)
    if question.kind == "tf":
        # "Not true" is the only negation people really use here.
        text = re.sub(r"\bnot true\b", "false", " ".join(words))
        found = re.search(r"\b(true|false)\b", text)
        return [0 if found[1] == "true" else 1] if found else []
    size, found = len(question.options), set()
    for i, word in enumerate(words):
        named = i and words[i - 1] in ("option", "letter", "answer", "number")
        # "a" is usually the article, so it only counts in a short answer or after "option".
        if word in LETTERS[:size] and (word != "a" or named or len([w for w in words if w not in STOP]) <= 2):
            found.add(LETTERS.index(word))
        elif word in ORDINALS and len(words) <= 8:
            found.add(ORDINALS[word] % size)
    if "all" in words and question.kind == "multi" and len(words) <= 5:
        found = set(range(size))
    if not found:  # they may have read the option out
        said = [w for w in words if w not in STOP]
        scores = []
        for i, option in enumerate(question.options):
            wanted = [w for w in _words(option) if w not in STOP]
            blocks = SequenceMatcher(None, wanted, said, autojunk=False).get_matching_blocks()
            scores.append((sum(b.size for b in blocks) / max(1, len(wanted)), i))
        found = {i for ratio, i in scores if ratio >= 0.6}
    if question.kind == "single" and len(found) != 1:
        return []
    return sorted(found)


def mark(question: Question, chosen: list[int]) -> tuple[float, str, str]:
    """(value from 0 to 1, headline, one sentence of feedback)."""
    right = set(question.correct)
    picked = {i for i in chosen if 0 <= i < len(question.options)}
    hits, wrong = len(picked & right), len(picked - right)
    if picked == right:
        return 1.0, "All of them" if question.kind == "multi" else "Right", question.why
    if question.kind != "multi":
        return 0.0, "Not this one", question.why
    missed = [question.options[i] for i in sorted(right - picked)]
    feedback = question.why
    if missed:
        feedback += " You missed: " + "; ".join(m[0].lower() + m[1:] for m in missed) + "."
    return max(0.0, (hits - wrong) / len(right)), f"{COUNT[hits]} of {COUNT[len(right)].lower()} right", feedback.strip()
