"""Sarvam realtime speech-to-text and streaming text-to-speech.

Every turn opens its own sockets. Connecting takes well under 0.3s, and closing the socket
is the only way to cancel speech. One speech-to-text socket lasts a whole answer, across its
pauses. turns.py decides when the answer is over.
"""
import asyncio
import base64
import json
import logging
import os
from collections.abc import AsyncIterator
from contextlib import suppress
from urllib.parse import urlencode

import httpx
from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import ConnectionClosed, WebSocketException

from backend.failures import ServiceError
from backend.voice.turns import PAUSE, Heard

log = logging.getLogger(__name__)

STT_URL = os.getenv("SARVAM_STT_URL", "wss://api.sarvam.ai/speech-to-text-realtime/ws")
TTS_URL = os.getenv("SARVAM_TTS_URL", "wss://api.sarvam.ai/text-to-speech/ws")
TTS_REST = os.getenv("SARVAM_TTS_REST_URL", "https://api.sarvam.ai/text-to-speech")
TTS_MODEL = "bulbul:v4-flash"
VOICES = {"calm": "aparna_en_edtech", "warm": "shubh_en_narration_gentle", "bright": "simran_en_edtech",
          "steady": "kalpit_en_edtech"}
OUT_RATE = 24000

DICTATION_MS = 1500  # silence that ends the topic, which has no one to judge it
FRAME_MS = 100
SILENT_FRAME = b"\0" * 3200  # 100 ms of 16 kHz PCM

REPLY_TIMEOUT = 10  # seconds without any message from the voice while it should be talking
FINAL_TIMEOUT = 1.5  # seconds to wait for a final transcript after the learner stops
DONE_TIMEOUT = 3  # seconds to wait for the final transcript after "I'm done"
NO_SPEECH_TIMEOUT = 120  # give up on a silent learner, so an abandoned tab stops costing credits


class SpeechError(ServiceError):
    pass


async def narrate(text: str, voice: str) -> bytes:
    """One finished WAV, for reading a doc aloud. Live turns stream over the WebSocket instead."""
    async with httpx.AsyncClient(timeout=40) as client:
        reply = await client.post(TTS_REST, headers={"api-subscription-key": os.getenv("SARVAM_API_KEY", "")}, json={
            "text": text, "language_code": "en-IN", "speaker": VOICES[voice], "model": TTS_MODEL,
            "speech_sample_rate": OUT_RATE})
        reply.raise_for_status()
        return base64.b64decode(reply.json()["audios"][0])


def _connect(url: str, params: dict):
    key = os.getenv("SARVAM_API_KEY", "")
    return connect(f"{url}?{urlencode(params)}", additional_headers={"api-subscription-key": key},
                   max_size=None, open_timeout=8, close_timeout=1)


class SarvamSpeech:
    def __init__(self, voice: str = "calm", pace: float = 1.0) -> None:
        self.speaker, self.pace = VOICES[voice], pace
        self._next_voice: asyncio.Task[ClientConnection] | None = None

    # ---------- text to speech ----------

    async def _open_voice(self) -> ClientConnection:
        ws = await _connect(TTS_URL, {"model": TTS_MODEL, "send_completion_event": "true"})
        await ws.send(json.dumps({"type": "config", "data": {
            "language_code": "en-IN", "speaker": self.speaker, "pace": self.pace, "output_audio_codec": "linear16",
            "speech_sample_rate": OUT_RATE, "min_buffer_size": 30}}))
        return ws

    def _warm_up(self) -> None:
        """Connect the voice as soon as the learner stops, while the reply is being written."""
        if self._next_voice is None:
            self._next_voice = asyncio.create_task(self._open_voice())

    async def _take_voice(self) -> ClientConnection:
        task, self._next_voice = self._next_voice, None
        if task:
            try:
                return await task
            except (OSError, WebSocketException) as error:
                log.warning("early voice connection failed, trying again: %s", type(error).__name__)
        return await self._open_voice()

    async def speak(self, text: str) -> AsyncIterator[bytes]:
        """Yield 24 kHz PCM. Stopping early closes the socket, which cancels the rest."""
        for attempt in (1, 2):
            started = False
            ws = await self._take_voice()
            try:
                await ws.send(json.dumps({"type": "text", "data": {"text": text}}))
                await ws.send(json.dumps({"type": "flush"}))
                while True:
                    message = json.loads(await asyncio.wait_for(ws.recv(), REPLY_TIMEOUT))
                    data = message.get("data") or {}
                    if message["type"] == "audio":
                        started = True
                        yield base64.b64decode(data["audio"])
                    elif message["type"] == "error":
                        raise SpeechError(f"voice error {data.get('code')}: {data.get('message')}",
                                          code=data.get("message"), status=data.get("code"))
                    elif data.get("event_type") == "final":
                        if not started:
                            raise SpeechError("the voice sent no audio")
                        return
            except ConnectionClosed:
                # An idle early connection may have been dropped. Repeating is safe only if nothing was heard.
                if started or attempt == 2:
                    raise
            finally:
                await ws.close()

    # ---------- speech to text ----------

    async def listen(self, phase: str, audio: asyncio.Queue, done: asyncio.Event) -> AsyncIterator[Heard]:
        """Report what the learner says, across pauses, until the caller stops asking.

        It ends by itself only after "I'm done" or a long time without speech.
        """
        silence = DICTATION_MS if phase == "topic" else round(PAUSE * 1000)
        clock = asyncio.get_running_loop().time
        async with _connect(STT_URL, {
            "model": "saaras:v4", "language_code": "en-IN", "mode": "transcribe", "stream_type": "fast",
            "encoding": "linear16", "sample_rate": 16000, "endpointing": "vad", "threshold": 0.3,
            "min_speech_duration_ms": 250, "silence_duration_ms": silence,
        }) as ws:
            sender = asyncio.create_task(self._send_audio(ws, audio, done, silence))
            parts: list[str] = []  # each one ended with a pause
            text, speaking = "", False  # the part being said now
            quiet_since = clock()
            pressed_at: float | None = None
            final_due: float | None = None
            receive = asyncio.ensure_future(ws.recv())
            pressed = asyncio.create_task(done.wait())

            def said() -> str:
                return " ".join([*parts, text] if text else parts)

            try:
                while True:
                    waits = {receive} if pressed_at is not None else {receive, pressed}
                    await asyncio.wait(waits, timeout=0.5, return_when=asyncio.FIRST_COMPLETED)
                    if pressed_at is None and pressed.done():
                        pressed_at = clock()
                    if not receive.done():
                        if sender.done():
                            sender.result()  # raise if sending failed
                        waited = pressed_at is not None and clock() - pressed_at
                        if waited and (waited > DONE_TIMEOUT or (waited > 0.5 and not speaking and not text)):
                            yield Heard("end", said())
                            return
                        if not speaking and clock() - quiet_since > NO_SPEECH_TIMEOUT:
                            yield Heard("end", said())
                            return
                        if final_due and clock() > final_due:  # it never came, so go by the live words
                            final_due = None
                            if text:
                                parts.append(text)
                                text = ""
                            if parts:
                                yield Heard("pause", said())
                        continue
                    event = json.loads(receive.result())
                    receive = asyncio.ensure_future(ws.recv())
                    kind = event.get("event")
                    if kind == "vad.speech_start":
                        speaking, final_due = True, None
                        yield Heard("speech")
                    elif kind == "transcript.partial":
                        text = event.get("text") or text
                        yield Heard("words", said())
                    elif kind == "vad.speech_end":
                        speaking, quiet_since = False, clock()
                        final_due = quiet_since + FINAL_TIMEOUT
                        self._warm_up()
                        yield Heard("quiet")
                    elif kind == "transcript.final":
                        final_due = None
                        if words := (event.get("text") or "").strip():
                            parts.append(words)
                        text = ""
                        if pressed_at is not None:
                            yield Heard("end", said())
                            return
                        if parts:  # otherwise it was a cough or a click
                            yield Heard("pause", said())
                    elif kind == "error":
                        log.warning("speech-to-text error %s: %s", event.get("code"), event.get("message"))
                        if event.get("is_fatal"):
                            raise SpeechError(f"speech-to-text error {event.get('code')}",
                                              code=event.get("code"), status=event.get("status_code"))
                    elif kind == "session.end":
                        raise SpeechError("speech-to-text ended early")
            finally:
                for task in (sender, receive, pressed):
                    task.cancel()
                await asyncio.gather(sender, receive, pressed, return_exceptions=True)

    async def _send_audio(self, ws: ClientConnection, audio: asyncio.Queue, done: asyncio.Event, silence: int) -> None:
        idle = 0
        while not done.is_set():
            try:
                frame = await asyncio.wait_for(audio.get(), 0.1)
            except asyncio.TimeoutError:
                idle += 1
                if idle % 200 == 0:  # 20s without audio. Sarvam hangs up after 60.
                    await ws.send(json.dumps({"event": "ping"}))
                continue
            idle = 0
            await ws.send(frame)
        # "I'm done": send what was already recorded, then enough silence to close the turn at once.
        while not audio.empty():
            await ws.send(audio.get_nowait())
        for _ in range(silence // FRAME_MS + 5):
            await ws.send(SILENT_FRAME)

    async def close(self) -> None:
        task, self._next_voice = self._next_voice, None
        if task:
            with suppress(Exception):
                await (await task).close()
