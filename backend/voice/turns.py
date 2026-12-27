"""Decides whether the learner has finished, or has only stopped to think.

A silence never ends an answer by itself. It starts a check: Smart Turn hears how they
stopped, and Prism reads what they said. Until both think it is over, we keep listening.
"""
import asyncio
import logging
import re
import time
from contextlib import aclosing
from dataclasses import dataclass
from typing import Literal, NamedTuple

from backend.voice import smart_turn
from backend.voice.prism import Prism

log = logging.getLogger(__name__)


class Heard(NamedTuple):
    """What a speech provider's listen() yields. `text` is the whole answer so far."""
    kind: Literal["speech",  # they started making a sound
                  "words",  # the live transcript changed
                  "quiet",  # they stopped making a sound
                  "pause",  # the transcript up to this silence is final
                  "end"]  # "I'm done" was pressed, or nobody spoke for a long time
    text: str = ""


class Patience(NamedTuple):
    """Seconds of silence: the least before a reply, and the most before we stop waiting."""
    least: float
    most: float
    answer: str  # what kind of answer to expect


PATIENCE = {
    "pretest": Patience(1.2, 6, "one or a few sentences"),
    "recall": Patience(2.2, 12, "a full explanation in many sentences"),
    "probe": Patience(1.2, 6, "one or a few sentences"),
    "quiz": Patience(1.2, 2.5, "a short choice, such as a letter, or true or false"),
    "explain": Patience(1.5, 10, "one or a few sentences"),
    "repair": Patience(1.5, 10, "an explanation in a few sentences"),
}

PAUSE = 0.8  # seconds of silence before the check starts. The provider reports a pause after this long.
TAIL = 0.3  # seconds of that silence that Smart Turn hears
SOUND_DELAY = 1.5  # the sound alone can hold a reply back for this long, since it is often wrong
RECHECK = 1.5  # ask Prism again after this much more silence
TICK = 0.05
BYTES_PER_SECOND = 32000
KEEP = 12 * BYTES_PER_SECOND  # Smart Turn hears 8 seconds, and the silence after them is cut off

# Used when Prism cannot say. Only what is clearly unfinished.
DANGLING = re.compile(r"\b(and|but|or|so|because|then|if|when|which|that|the|a|an|of|to|for|with|like|is|are|um+|uh+|er+|hmm+)$")
HOLDING = re.compile(r"\b(let me think|hold on|one (sec|second|moment)|(give|just) (me )?a (sec|second|minute|moment)|"
                     r"how do i (put|say) (this|it))$")


@dataclass
class Opinion:
    sound: float | None  # how finished it sounds
    words: float | None  # how finished it reads
    holding: bool  # they asked for time

    def finished(self, quiet: float, patience: Patience) -> bool:
        """Whether to reply after this much silence. Less certainty is needed as it grows."""
        late = quiet - patience.least
        if late < 0 or self.holding:
            return False
        if self.sound is not None and self.sound < 0.5 * (1 - late / SOUND_DELAY):
            return False
        if self.words is not None:
            return self.words >= 0.5 - 0.1 * min(1, late / (patience.most - patience.least))
        # Nobody read the words, so wait longer, most of all where long pauses are normal.
        return late >= (patience.most - patience.least) * (0.5 if self.sound is None else 0.25)


def _plain(text: str) -> str:
    return " ".join(re.findall(r"[a-z]+", text.lower()))


class Ear:
    """Listens to one answer until it is over. It stays open after that, in case the learner goes on."""

    def __init__(self, listen, prism: Prism, phase: str, question: str, done: asyncio.Event) -> None:
        self._listen, self._prism, self._question, self._done = listen, prism, question, done
        self.patience = PATIENCE[phase]
        self.text = ""
        self.speaking = False
        self.resumed = asyncio.Event()  # new words after answer() said it was over
        self.opinion: Opinion | None = None
        self.quiet = 0.0  # seconds of silence when answer() returned
        self.stt_ms = 0  # from the end of the speech being noticed to its final transcript
        self._quiet_since: float | None = None
        self._stopped = 0.0
        self._sound = bytearray()
        self._speech_end = 0
        self._over = False
        self._news = asyncio.Event()
        self._task = asyncio.create_task(self._pump())

    def feed(self, frame: bytes) -> None:
        self._sound += frame
        extra = len(self._sound) - KEEP
        if extra > 0:
            del self._sound[:extra]
            self._speech_end = max(0, self._speech_end - extra)

    async def _pump(self) -> None:
        async with aclosing(self._listen) as stream:
            async for kind, text in stream:
                now = time.monotonic()
                if kind == "speech":
                    self.speaking, self._quiet_since = True, None
                elif kind == "words":
                    if text != self.text:
                        self.text, self.speaking, self._quiet_since = text, True, None
                        self.resumed.set()
                elif kind == "quiet":
                    self.speaking, self._stopped = False, now
                    self._speech_end = max(0, len(self._sound) - int((PAUSE - TAIL) * BYTES_PER_SECOND) // 2 * 2)
                elif kind == "pause":
                    stopped = now if self.speaking else self._stopped or now
                    self.stt_ms = round((now - stopped) * 1000)
                    self.text, self.speaking, self._quiet_since = text or self.text, False, stopped - PAUSE
                else:
                    self.text, self.speaking, self._over = text or self.text, False, True
                self._news.set()
        self._over = True
        self._news.set()

    async def answer(self, on_words, give_up: float | None = None) -> Literal["done", "stuck", "silent"]:
        """Wait for the answer. "stuck" is a long silence in the middle of a thought.

        "silent" means that nothing was said, for give_up seconds if that is set.
        """
        shown = None
        self.resumed.clear()
        while True:
            self._news.clear()
            if self._task.done():
                self._task.result()  # raise if listening failed
            if self.text != shown:
                shown = self.text
                if shown:
                    await on_words(shown)
            if self._over:
                return self._end("done" if self.text or self._done.is_set() else "silent")
            if self._quiet_since is None or not self.text:
                waiting = give_up if not self.text and not self.speaking else None
                if not await self._wait_for_news(waiting):
                    return self._end("silent")
                continue
            result = await self._settle(self._quiet_since)
            if result:
                return self._end(result)

    def _end(self, result):
        self.quiet = time.monotonic() - self._quiet_since if self._quiet_since else 0.0
        self.resumed.clear()
        log.info("answer %s after %.1fs of silence, %s", result, self.quiet, self.opinion)
        return result

    async def _wait_for_news(self, timeout: float | None = None) -> bool:
        """True if something was heard, or listening failed."""
        news = asyncio.create_task(self._news.wait())
        try:
            finished, _ = await asyncio.wait({news, self._task} if not self._task.done() else {news}, timeout=timeout,
                                             return_when=asyncio.FIRST_COMPLETED)
            return bool(finished)
        finally:
            news.cancel()

    async def _settle(self, since: float) -> str | None:
        """Judge one silence. None if they went on."""
        self.opinion, asked = None, 0.0
        sound = asyncio.create_task(asyncio.to_thread(smart_turn.finished, bytes(self._sound[:self._speech_end])))
        judging = asyncio.create_task(self._judge(sound, time.monotonic() - since))
        try:
            while True:
                if self._news.is_set():
                    return None
                quiet = time.monotonic() - since
                if judging.done():
                    if self.opinion is None or judging.result() is not self.opinion:
                        self.opinion, asked = judging.result(), quiet
                    elif quiet - asked >= RECHECK and self._prism.key:
                        judging = asyncio.create_task(self._judge(sound, quiet))
                if self.opinion and self.opinion.finished(quiet, self.patience):
                    return "done"
                # Someone who asked for time gets twice as much of it.
                if quiet >= self.patience.most * (2 if self.opinion and self.opinion.holding else 1):
                    return "stuck"
                await self._wait_for_news(TICK)
        finally:
            for task in (sound, judging):
                task.cancel()
            await asyncio.gather(sound, judging, return_exceptions=True)

    async def _judge(self, sound: asyncio.Task, quiet: float) -> Opinion:
        async def hear() -> float | None:
            try:
                return await asyncio.shield(sound)
            except Exception:
                log.exception("Smart Turn failed")
                return None

        heard, read = await asyncio.gather(
            hear(), self._prism.read(self._question, self.text, self.patience.answer, quiet))
        if read:
            return Opinion(heard, read[0], read[1] >= 0.5)
        said = _plain(self.text)
        return Opinion(heard, 0.0 if DANGLING.search(said) else None, bool(HOLDING.search(said)))

    async def settled(self, timeout: float = 1.5) -> bool:
        """If they are making a sound, wait to see whether it is words. True if they went on."""
        end = time.monotonic() + timeout
        while self.speaking and not self.resumed.is_set() and time.monotonic() < end:
            self._news.clear()
            await self._wait_for_news(end - time.monotonic())
        return self.resumed.is_set()

    async def close(self) -> None:
        self._task.cancel()
        await asyncio.gather(self._task, return_exceptions=True)
