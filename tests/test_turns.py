"""Telling a pause from a finished answer, and what happens when we get it wrong."""
import asyncio
import json
from contextlib import contextmanager

import httpx
import pytest
from fastapi.testclient import TestClient
from test_session import play, stage_is, to_grill, voice

from backend import contract
from backend.grill import script
from backend.main import app
from backend.voice import engine, prism, smart_turn, turns
from backend.voice.mock import MockSpeech
from backend.voice.turns import Ear, Heard, Opinion, Patience

QUICK = Patience(0.1, 0.6, "a sentence")


class Reader(prism.Prism):
    """Stands in for Prism, and is always sure."""

    async def read(self, question, answer, length, quiet):
        return (0.05 if turns.DANGLING.search(turns._plain(answer)) else 0.95), 0.0


@pytest.fixture(autouse=True)
def quick(monkeypatch):
    monkeypatch.setattr(turns, "PATIENCE", dict.fromkeys(turns.PATIENCE, QUICK))
    monkeypatch.setattr(turns, "PAUSE", 0)
    monkeypatch.setattr(turns, "SOUND_DELAY", 0.2)
    monkeypatch.setattr(turns, "RECHECK", 0.1)
    monkeypatch.setattr(engine, "NOTHING_MORE", 0.3)
    monkeypatch.setattr(engine, "Prism", Reader)
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)


# ---------- the decision ----------

P = Patience(1.2, 6, "")


@pytest.mark.parametrize("sound,words,holding,quiet,finished", [
    (0.9, 0.9, False, 1.3, True),  # both agree
    (0.9, 0.9, False, 1.0, False),  # never before the shortest wait
    (0.9, 0.1, False, 5.9, False),  # reads unfinished, however it sounds
    (0.1, 0.9, False, 1.5, False),  # sounds unfinished, so wait
    (0.01, 0.9, False, 3.8, True),  # but not for long, since the sound is often wrong
    (0.9, 0.45, False, 1.3, False),  # unsure
    (0.9, 0.45, False, 4.0, True),  # unsure, but it has been quiet for a while
    (0.9, 0.9, True, 5.9, False),  # "let me think"
    (0.9, None, False, 1.5, False),  # nobody read the words, so wait longer
    (0.9, None, False, 2.5, True),
    (None, None, False, 2.5, False),  # no judge at all
    (None, None, False, 3.7, True),
])
def test_when_to_reply(monkeypatch, sound, words, holding, quiet, finished):
    monkeypatch.setattr(turns, "SOUND_DELAY", 1.5)
    assert Opinion(sound, words, holding).finished(quiet, P) is finished


@pytest.mark.parametrize("text", ["It hides it because", "and then, um...", "So the key is like a"])
def test_dangling_words(text):
    assert turns.DANGLING.search(turns._plain(text))


@pytest.mark.parametrize("text", ["It hides the password.", "I don't know.", "Option B", "Only you can open it."])
def test_finished_words(text):
    assert not turns.DANGLING.search(turns._plain(text)) and not turns.HOLDING.search(turns._plain(text))


# ---------- one answer ----------

def listen(*steps):
    """A speech provider's listen(). Numbers are waits in seconds."""
    async def stream():
        for step in steps:
            if isinstance(step, (int, float)):
                await asyncio.sleep(step)
            else:
                yield Heard(*step)
        await asyncio.sleep(60)
    return stream()


def say(text):
    return ("speech",), ("words", text.lower()), ("quiet",), ("pause", text)


def hear(*steps, then=None):
    async def main():
        ear = Ear(listen(*steps), Reader(), "probe", "Why?", asyncio.Event())

        async def show(text):
            pass
        try:
            result = await ear.answer(show, give_up=0.5)
            return result, ear.text, await then(ear) if then else None
        finally:
            await ear.close()
    return asyncio.run(asyncio.wait_for(main(), 5))


def test_a_pause_in_the_middle_does_not_end_the_answer():
    result = hear(*say("It hides it because"), 0.4, *say("It hides it because of the key."))
    assert result[:2] == ("done", "It hides it because of the key.")


def test_a_thought_that_never_ends_is_stuck():
    assert hear(*say("It hides it because"))[:2] == ("stuck", "It hides it because")


def test_a_cough_starts_the_wait_again_but_keeps_the_answer():
    assert hear(*say("It hides it."), 0.05, ("speech",), ("quiet",), ("pause", "It hides it."))[:2] == ("done", "It hides it.")


def test_nothing_said():
    assert hear()[:2] == ("silent", "")


def test_the_ear_notices_when_they_go_on_after_the_end():
    async def then(ear):
        assert not ear.resumed.is_set()
        await asyncio.wait_for(ear.resumed.wait(), 2)
        return ear.text
    late = "It hides it. And it checks the site."
    assert hear(*say("It hides it."), 0.4, ("speech",), ("words", late), then=then)[2] == late


def test_the_sound_can_only_hold_a_reply_back_for_a_while(monkeypatch):
    monkeypatch.setattr(smart_turn, "finished", lambda pcm: 0.0)
    assert hear(*say("It hides it."))[0] == "done"


def test_a_broken_sound_model_does_not_break_the_turn(monkeypatch):
    def broken(pcm):
        raise RuntimeError("no model")
    monkeypatch.setattr(smart_turn, "finished", broken)
    assert hear(*say("It hides it."))[0] == "done"


def test_smart_turn_runs_on_any_length():
    assert smart_turn.finished(b"") is None
    for seconds in (0.3, 8, 11):
        assert 0 <= smart_turn.finished(b"\1\0" * int(16000 * seconds)) <= 1


# ---------- Prism ----------

def ask_prism(monkeypatch, *replies):
    sent = []

    def handler(request):
        sent.append(request)
        reply = replies[min(len(sent), len(replies)) - 1]
        if isinstance(reply, Exception):
            raise reply
        return reply

    async def main():
        monkeypatch.setenv("SARVAM_API_KEY", "test-key")
        reader = prism.Prism()
        reader._http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        got = [await reader.read("Why?", "Because of the key", "a sentence", 1.24) for _ in range(2)]
        await reader.close()
        return got
    return asyncio.run(main()), sent


def test_prism_reads_the_answer_with_its_question(monkeypatch):
    body = {"answers": {"finished": {"type": "noul", "noul": 0.9}, "holding": {"type": "noul", "noul": 0.1}}}
    got, sent = ask_prism(monkeypatch, httpx.Response(200, json=body))
    assert got == [(0.9, 0.1)] * 2
    asked = json.loads(sent[0].content)
    assert asked["state"]["feynman_asked"] == "Why?" and asked["state"]["learner_said_so_far"] == "Because of the key"
    assert asked["state"]["last_words"] == "Because of the key"
    assert set(asked["questions"]) == {"finished", "holding"} and sent[0].headers["api-subscription-key"] == "test-key"


@pytest.mark.parametrize("reply,calls", [
    (httpx.ReadTimeout("slow"), 2), (httpx.Response(503), 2), (httpx.Response(200, json={}), 2),
    (httpx.Response(401), 1),  # a wrong key stays wrong
])
def test_a_failing_prism_is_ignored(monkeypatch, reply, calls):
    got, sent = ask_prism(monkeypatch, reply)
    assert got == [None, None] and len(sent) == calls


# ---------- the whole session ----------

@contextmanager
def session(monkeypatch, *answers):
    """A grill where the first answers are these steps, and the rest are the usual script."""
    real, left = MockSpeech.listen, list(answers)

    def scripted(self, phase, audio, done):
        return listen(*left.pop(0)) if left else real(self, phase, audio, done)

    monkeypatch.setattr(MockSpeech, "listen", scripted)
    with TestClient(app) as client:
        sid = to_grill(client)
        with voice(client, sid) as ws:
            ws.receive_json()
            ws.send_json({"type": "start", "phase": "recall"})
            yield ws, contract.get(sid)


def second_question(e):
    return e["type"] == "speech.start" and e["kind"] == "skeptical"


def test_a_long_silence_gets_go_on_and_stays_one_answer(monkeypatch):
    with session(monkeypatch, say("It hides it because"), say("the key is secret.")) as (ws, found):
        events = play(ws, second_question)
        assert [e["text"] for e in events if e["type"] == "speech.text"][1] == engine.GO_ON
        assert found.transcript[1].text == "It hides it because the key is secret."
        assert len(found.transcript) == 2


def test_silence_after_go_on_accepts_the_answer(monkeypatch):
    with session(monkeypatch, say("It hides it because"), ()) as (ws, found):
        events = play(ws, second_question)
        assert [e["text"] for e in events if e["type"] == "speech.text"].count(engine.GO_ON) == 1
        assert found.transcript[1].text == "It hides it because"


def slow(monkeypatch, name, seconds=1.0):
    real, calls = getattr(script, name), []

    async def work(*args):
        calls.append(args)
        await asyncio.sleep(seconds)
        return await real(*args)
    monkeypatch.setattr(script, name, work)
    return calls


def test_going_on_while_he_thinks_drops_the_reply(monkeypatch):
    calls = slow(monkeypatch, "next_turn")
    more = "It hides it. And it checks the site."
    first = (*say("It hides it."), 0.6, *say(more))
    with session(monkeypatch, first) as (ws, found):
        events = play(ws, second_question)
        heard = [e for e in events if e["type"] == "transcript"]
        assert [e["text"] for e in heard if e["final"]] == ["It hides it.", more]
        assert heard[-1]["resumed"] and "resumed" not in heard[0]
        assert [line.text for line in found.transcript] == [script.OPENER.text, more]
        assert len(calls) == 2 and len(found.jargon_events) == 1
        states = [e["state"] for e in events if e["type"] == "avatar"]
        assert states[1:5] == ["listening", "thinking", "listening", "thinking"]


def test_typing_after_going_on_keeps_what_was_said(monkeypatch):
    slow(monkeypatch, "next_turn")
    first = (*say("It hides it."), 0.6, ("speech",), ("words", "It hides it. And"))
    with session(monkeypatch, first) as (ws, found):
        play(ws, lambda e: e["type"] == "transcript" and e.get("resumed"))
        ws.send_json({"type": "answer", "text": "And it checks the site."})
        play(ws, second_question)
        assert found.transcript[1].text == "It hides it. And it checks the site."


def test_a_dropped_connection_after_going_on_can_be_retried(monkeypatch):
    slow(monkeypatch, "next_turn")

    async def dropped():
        async for item in listen(*say("It hides it."), 0.6, ("speech",), ("words", "It hides it. And")):
            yield item
            if item.text.endswith("And"):
                raise ConnectionError("socket dropped")

    streams = [dropped(), listen(*say("And it checks the site."))]
    real = MockSpeech.listen
    monkeypatch.setattr(MockSpeech, "listen", lambda *a: streams.pop(0) if streams else real(*a))
    with TestClient(app) as client:
        sid = to_grill(client)
        with voice(client, sid) as ws:
            ws.receive_json()
            ws.send_json({"type": "start", "phase": "recall"})
            assert play(ws, lambda e: e["type"] == "error")[-1]["code"] == "voice_failed"
            ws.send_json({"type": "retry"})
            play(ws, second_question)
            assert contract.get(sid).transcript[1].text == "It hides it. And it checks the site."


def test_end_while_he_thinks(monkeypatch):
    slow(monkeypatch, "next_turn", 30)
    with session(monkeypatch, (*say("It hides it."), ("end", "It hides it."))) as (ws, found):
        play(ws, lambda e: e["type"] == "avatar" and e["state"] == "thinking")
        ws.send_json({"type": "end"})
        play(ws, stage_is("repair"))
        assert found.result
