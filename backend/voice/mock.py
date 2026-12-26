"""Scripted speech for VOICE_MOCK=1. Needs no microphone, network or API keys."""
import asyncio
import math
import struct
from collections.abc import AsyncIterator

RATE = 24000

ANSWERS = {
    "pretest": ["Maybe the password is hidden somehow."],
    "recall": ["So basically it uses encryption, and that keeps the password safe."],
    "probe": [
        "It means the message is scrambled, so only the two sides can read it.",
        "I am not sure. I think it just knows.",
        "Like a locked box where only you and your friend have the key.",
    ],
    "repair": ["The site shows a kind of ID card, and the browser checks who signed it."],
}


def _hum(seconds: float) -> bytes:
    """A quiet tone, so that playback can be heard and measured."""
    n = int(RATE * seconds)
    return struct.pack(f"<{n}h", *(int(900 * math.sin(2 * math.pi * 180 * i / RATE)) for i in range(n)))


class MockSpeech:
    def __init__(self, speed: float = 1.0) -> None:
        self.speed = speed  # tests run faster than real time
        self.used: dict[str, int] = {}

    async def speak(self, text: str) -> AsyncIterator[bytes]:
        chunk = _hum(0.2)
        for _ in range(max(1, len(text.split()) * 2)):  # about 0.4s a word
            await asyncio.sleep(0.02 / self.speed)
            yield chunk

    async def listen(self, phase: str, audio: asyncio.Queue, done: asyncio.Event) -> AsyncIterator[tuple[str, bool]]:
        """Yield (text, final). Speaks a scripted answer, and stops early on "I'm done"."""
        answers = ANSWERS[phase]
        words = answers[self.used.get(phase, 0) % len(answers)].split()
        self.used[phase] = self.used.get(phase, 0) + 1
        for i in range(1, len(words) + 1):
            try:
                await asyncio.wait_for(done.wait(), 0.3 / self.speed)
                break
            except asyncio.TimeoutError:
                yield " ".join(words[:i]), False
        yield " ".join(words), True

    async def close(self) -> None:
        pass
