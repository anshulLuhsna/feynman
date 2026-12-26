"""Sarvam speech against a local stand-in, for the cases that are hard to cause on the real one."""
import asyncio
import base64
import json
from contextlib import aclosing
from urllib.parse import parse_qs, urlsplit

import pytest
from websockets.asyncio.server import serve

from backend.voice import sarvam
from backend.voice.sarvam import SarvamSpeech, SpeechError

VOICE = b"\1\0" * 2400


def run(monkeypatch, handler, scenario, timeout=8):
    async def main():
        async with serve(handler, "127.0.0.1", 0) as server:
            url = f"ws://127.0.0.1:{server.sockets[0].getsockname()[1]}"
            monkeypatch.setattr(sarvam, "STT_URL", url + "/stt")
            monkeypatch.setattr(sarvam, "TTS_URL", url + "/tts")
            speech = SarvamSpeech()
            try:
                return await scenario(speech)
            finally:
                await speech.close()

    return asyncio.run(asyncio.wait_for(main(), timeout))


async def drain(ws):
    """Keep reading until the client leaves, as the real server does."""
    async for _ in ws:
        pass


async def hear(speech, phase="probe", frames=3, done=False):
    audio, pressed = asyncio.Queue(), asyncio.Event()
    for _ in range(frames):
        audio.put_nowait(b"\1" * 3200)
    if done:
        pressed.set()
    async with aclosing(speech.listen(phase, audio, pressed)) as words:
        return [w async for w in words]


def events(*items):
    """A speech-to-text server that sends these events after the first audio."""
    async def handler(ws):
        await ws.recv()
        for item in items:
            await ws.send(json.dumps(item))
        await drain(ws)
    return handler


async def voice(ws):
    """A well-behaved text-to-speech server."""
    assert json.loads(await ws.recv())["type"] == "config"
    async for raw in ws:
        if json.loads(raw)["type"] == "flush":
            for _ in range(2):
                await ws.send(json.dumps({"type": "audio", "data": {"audio": base64.b64encode(VOICE).decode()}}))
            await ws.send(json.dumps({"type": "event", "data": {"event_type": "final"}}))


START, END = {"event": "vad.speech_start"}, {"event": "vad.speech_end"}


def partial(text):
    return {"event": "transcript.partial", "text": text}


def final(text):
    return {"event": "transcript.final", "text": text}


def test_words_arrive_then_one_final(monkeypatch):
    server = events(START, partial("a locked"), END, final("A locked box."))
    assert run(monkeypatch, server, hear) == [
        ("a locked", False), ("a locked", False), ("A locked box.", True)]


@pytest.mark.parametrize("phase,ms", [("recall", "2200"), ("probe", "1200")])
def test_each_phase_has_its_own_silence_window(monkeypatch, phase, ms):
    seen = []

    async def server(ws):
        seen.append(parse_qs(urlsplit(ws.request.path).query)["silence_duration_ms"][0])
        await events(final("ok"))(ws)

    run(monkeypatch, server, lambda s: hear(s, phase))
    assert seen == [ms]


def test_a_cough_does_not_end_the_turn(monkeypatch):
    server = events(START, END, final(""), START, final("Real answer."))
    assert run(monkeypatch, server, hear)[-1] == ("Real answer.", True)


def test_done_sends_recorded_audio_then_silence(monkeypatch):
    got = []

    async def server(ws):
        async for frame in ws:
            got.append(frame)
            if frame == sarvam.SILENT_FRAME and len(got) >= 3 + 12:
                await ws.send(json.dumps(final("Everything.")))

    assert run(monkeypatch, server, lambda s: hear(s, done=True))[-1] == ("Everything.", True)
    assert got[:3] == [b"\1" * 3200] * 3


def test_done_without_speaking_ends_quickly(monkeypatch):
    async def server(ws):
        await drain(ws)

    assert run(monkeypatch, server, lambda s: hear(s, frames=0, done=True), timeout=3) == [("", True)]


def test_done_keeps_the_words_if_the_final_never_comes(monkeypatch):
    monkeypatch.setattr(sarvam, "DONE_TIMEOUT", 0.6)
    assert run(monkeypatch, events(START, partial("half an ans")), lambda s: hear(s, done=True))[-1] == (
        "half an ans", True)


def test_a_silent_learner_times_out(monkeypatch):
    monkeypatch.setattr(sarvam, "NO_SPEECH_TIMEOUT", 0.5)

    async def server(ws):
        await drain(ws)

    assert run(monkeypatch, server, hear) == [("", True)]


def test_a_fatal_error_fails_the_turn(monkeypatch):
    with pytest.raises(SpeechError):
        run(monkeypatch, events({"event": "error", "code": "quota", "is_fatal": True}), hear)


def test_dropped_connection_fails_instead_of_hanging(monkeypatch):
    async def server(ws):
        await ws.recv()
        await ws.close(1011)

    with pytest.raises(Exception):
        run(monkeypatch, server, hear)


def test_speak_returns_all_audio(monkeypatch):
    async def scenario(speech):
        return b"".join([c async for c in speech.speak("Hello there.")])

    assert run(monkeypatch, voice, scenario) == VOICE * 2


def test_stale_early_connection_is_replaced(monkeypatch):
    opened = []

    async def server(ws):
        opened.append(ws)
        if len(opened) == 1:
            await ws.recv()
            await ws.close(1000)  # dropped while idle
        else:
            await voice(ws)

    async def scenario(speech):
        speech._warm_up()
        await asyncio.sleep(0.3)
        return b"".join([c async for c in speech.speak("Hello there.")])

    assert run(monkeypatch, server, scenario) == VOICE * 2
    assert len(opened) == 2


def test_interrupting_closes_the_voice(monkeypatch):
    closed = asyncio.Event()

    async def server(ws):
        await ws.send(json.dumps({"type": "audio", "data": {"audio": base64.b64encode(VOICE).decode()}}))
        await drain(ws)
        closed.set()

    async def scenario(speech):
        async with aclosing(speech.speak("A long answer.")) as chunks:
            async for _ in chunks:
                break
        await asyncio.wait_for(closed.wait(), 2)

    run(monkeypatch, server, scenario)


def test_voice_error_or_no_audio_fails_the_turn(monkeypatch):
    for reply in ({"type": "error", "data": {"code": 422, "message": "bad speaker"}},
                  {"type": "event", "data": {"event_type": "final"}}):
        async def server(ws):
            await ws.recv()
            await ws.send(json.dumps(reply))
            await drain(ws)

        async def scenario(speech):
            return [c async for c in speech.speak("Hello.")]

        with pytest.raises(SpeechError):
            run(monkeypatch, server, scenario)
