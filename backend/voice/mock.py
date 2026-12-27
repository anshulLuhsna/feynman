"""Scripted speech for VOICE_MOCK=1. Needs no microphone, network or API keys."""
import asyncio
import io
import math
import struct
import wave
from collections.abc import AsyncIterator

from backend.voice.turns import Heard

RATE = 24000

ANSWERS = {
    "topic": ["How HTTPS keeps a login safe. I want to explain it to my little brother."],
    "pretest": [
        "Maybe the password is hidden somehow.",
        "From anyone on the same wifi. I think it gets encrypted on the way.",
        "I am not sure. Maybe they agree on it at the start?",
    ],
    "recall": ["So basically it uses encryption, and that keeps the password safe."],
    "probe": [
        "It means the message is scrambled, so only the two sides can read it.",
        "I am not sure. I think it just knows.",
        "Like a locked box where only you and your friend have the key.",
    ],
    "quiz": ["The connection is private.", "A and D", "False, a bad site can still have the lock."],
    "explain": ["Because otherwise you could be handing your password to someone pretending to be the site."],
    "repair": ["The site shows a kind of ID card, and the browser checks who signed it."],
}


def _hum(seconds: float) -> bytes:
    """A quiet tone, so that playback can be heard and measured."""
    n = int(RATE * seconds)
    return struct.pack(f"<{n}h", *(int(900 * math.sin(2 * math.pi * 180 * i / RATE)) for i in range(n)))


def hum_wav(text: str, speed: float = 1) -> bytes:
    """Stands in for a finished narration, at about the length it would have."""
    out = io.BytesIO()
    with wave.open(out, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(RATE)
        file.writeframes(_hum(max(0.5, len(text.split()) * 0.4) / speed))
    return out.getvalue()


class MockSpeech:
    def __init__(self, speed: float = 1.0) -> None:
        self.speed = speed  # tests run faster than real time
        self.used: dict[str, int] = {}

    async def speak(self, text: str) -> AsyncIterator[bytes]:
        chunk = _hum(0.2 / self.speed)
        for _ in range(max(1, len(text.split()) * 2)):  # about 0.4s a word
            await asyncio.sleep(0.02 / self.speed)
            yield chunk

    async def listen(self, phase: str, audio: asyncio.Queue, done: asyncio.Event) -> AsyncIterator[Heard]:
        """Speaks a scripted answer, and stops early on "I'm done"."""
        answers = ANSWERS[phase]
        words = answers[self.used.get(phase, 0) % len(answers)].split()
        self.used[phase] = self.used.get(phase, 0) + 1
        for i in range(1, len(words) + 1):
            try:
                await asyncio.wait_for(done.wait(), 0.3 / self.speed)
                break
            except asyncio.TimeoutError:
                yield Heard("words", " ".join(words[:i]))
        yield Heard("end", " ".join(words))

    async def close(self) -> None:
        pass
