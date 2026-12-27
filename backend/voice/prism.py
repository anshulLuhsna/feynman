"""Sarvam Prism: do these words finish the answer, or is the learner in the middle of a thought?

A decision model that returns probabilities instead of text, in about 0.1 seconds. It reads the
live transcript, not the audio. When it fails, turns.py goes by the sound and waits longer.
https://docs.sarvam.ai/api/token-factory/decisions-api
"""
import logging
import os
import re

import httpx

log = logging.getLogger(__name__)

URL = "https://api.sarvam.ai/v2/systemone"
TIMEOUT = 1.0  # seconds. A late opinion is worth less than none.

NOTES = ("A spoken lesson. Feynman, a teacher, asked a question, and the learner is answering out loud. The text comes "
         "from live speech recognition: punctuation is guessed and is not evidence that they finished. Learners stop "
         "for several seconds to think in the middle of an explanation.")
QUESTIONS = {
    "finished": {
        "type": "noul",
        "instructions": "Has the learner finished this answer, so that Feynman should reply now? If he replies too early, "
                        "he cuts off their thought.",
        "criteria": {
            "true": "The answer is a complete thought that responds to the question, and nothing suggests that more is "
                    "coming. Short answers count, such as 'I don't know', 'yes', 'option B' or 'that's it'.",
            "false": "They are in the middle of a thought: the last sentence is unfinished, it ends on a connector such as "
                     "and, but, so, because or then, on a filler such as um, or it announces something they have not "
                     "said yet.",
        },
    },
    "holding": {
        "type": "noul",
        "instructions": "Look only at last_words, the last thing the learner said. Is it a request for time to think?",
        "criteria": {
            "true": "last_words asks for time, such as 'let me think', 'hold on', 'give me a second' or 'how do I put "
                    "this'.",
            "false": "last_words says something about the topic, or answers the question.",
        },
    },
}


class Prism:
    """One per voice connection."""

    def __init__(self) -> None:
        self.key = os.getenv("SARVAM_API_KEY", "")
        self._http = httpx.AsyncClient(timeout=TIMEOUT) if self.key else None

    async def read(self, question: str, answer: str, length: str, quiet: float) -> tuple[float, float] | None:
        """The chances that the answer is finished, and that they asked for time. None if Prism cannot say."""
        if not self.key or self._http is None:
            return None
        try:
            reply = await self._http.post(URL, headers={"api-subscription-key": self.key}, json={
                "model": "sarvam-prism", "questions": QUESTIONS,
                "state": {"situation": NOTES, "feynman_asked": question, "answer_expected": length,
                          "learner_said_so_far": answer,
                          "last_words": re.split(r"(?<=[.?!])\s+", answer.strip())[-1],
                          "seconds_of_silence_since": round(quiet, 1)}})
            reply.raise_for_status()
            answers = reply.json()["answers"]
            return float(answers["finished"]["noul"]), float(answers["holding"]["noul"])
        except httpx.HTTPStatusError as error:
            status = error.response.status_code
            log.warning("Prism answered HTTP %d", status)
            if status in (401, 402, 403):
                self.key = ""  # asking again will not help
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
            log.warning("Prism did not answer: %s", type(error).__name__)
        return None

    async def close(self) -> None:
        if self._http:
            await self._http.aclose()
