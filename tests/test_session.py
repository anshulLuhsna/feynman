import json
import time
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient

from backend import contract
from backend.grill import script
from backend.main import app
from backend.voice.mock import MockSpeech


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


@contextmanager
def voice(client, sid):
    with client.websocket_connect(f"/api/sessions/{sid}/voice") as ws:
        yield ws
        # The test client cancels the server right after closing. Let it finish cleanly first.
        ws.close()
        time.sleep(0.1)


def new(client, **body):
    r = client.post("/api/sessions", json=body or {"topic": "How HTTPS keeps a login safe", "goal": "Explain it"})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def until(client, sid, stage, timeout=6):
    end = time.time() + timeout
    while time.time() < end:
        s = client.get(f"/api/sessions/{sid}").json()
        if s["stage"] == stage:
            return s
        time.sleep(0.03)
    raise AssertionError(f"never reached {stage}, still in {s['stage']}")


def play(ws, stop, on_event=lambda e: None):
    """Act as the browser until stop(event) is true. Returns every JSON event."""
    events, audio = [], 0
    while True:
        m = ws.receive()
        if m.get("bytes") is not None:
            audio += len(m["bytes"])
            continue
        assert m["type"] != "websocket.close", events[-3:]
        e = json.loads(m["text"])
        e["audio_before"] = audio
        events.append(e)
        on_event(e)
        if e["type"] == "speech.end" and not e["interrupted"]:
            ws.send_json({"type": "playback.done", "turn": e["turn"]})
        if stop(e):
            return events


def stage_is(name):
    return lambda e: e["type"] == "stage" and e["stage"] == name


def idle(e):
    return e["type"] == "avatar" and e["state"] == "idle"


def to_grill(client):
    sid = new(client)
    contract.set_stage(contract.get(sid), "grill")
    return sid


def test_full_session(client):
    sid = new(client)
    with voice(client, sid) as ws:
        ready = ws.receive_json()
        assert ready == {"type": "ready", "stage": "pretest", "phase": "pretest"}
        ws.send_json({"type": "start", "phase": "pretest"})
        play(ws, lambda e: e["type"] == "stage")
        s = until(client, sid, "brief")
        assert s["pretest"]["answer"] and s["brief"]["markdown"] and s["brief"]["sources"]

        assert client.post(f"/api/sessions/{sid}/hide").json()["stage"] == "gap"
        play(ws, stage_is("grill"))
        ws.send_json({"type": "start", "phase": "recall"})
        events = play(ws, stage_is("repair"))
        turns = [e for e in events if e["type"] == "speech.start"]
        assert [t["kind"] for t in turns] == ["question", "skeptical", "probe", "probe"]
        assert [t["turn"] for t in turns] == sorted({t["turn"] for t in turns})
        assert [e["phrase"] for e in events if e["type"] == "jargon"] == ["encryption"]
        assert {"listening", "thinking", "skeptical", "probing"} <= {e["state"] for e in events if e["type"] == "avatar"}
        assert any(e["type"] == "metrics" and e["total_ms"] >= 0 for e in events)
        assert events[-2]["audio_before"] > 0
        result = [e for e in events if e["type"] == "result"][0]["result"]
        assert result["mastery"] == "shaky" and not result["final"] and result["gaps"][0]["status"] == "open"

        assert client.post(f"/api/sessions/{sid}/file").status_code == 409  # gaps still open
        ws.send_json({"type": "start", "phase": "repair"})
        events = play(ws, idle)
        result = [e for e in events if e["type"] == "result"][-1]["result"]
        assert result["final"] and result["mastery"] == "mastered" and result["gaps"][0]["status"] == "repaired"

    s = client.post(f"/api/sessions/{sid}/file").json()
    assert s["stage"] == "filed"
    assert s["note_slug"] in [n["slug"] for n in client.get("/api/graph").json()["nodes"]]
    assert client.get(f"/api/notes/{s['note_slug']}").json()["frontmatter"]["mastery"] == "mastered"


def test_rubric_never_reaches_the_browser(client):
    sid = new(client)
    contract.set_stage(contract.get(sid), "research")
    s = until(client, sid, "brief")
    rubric = contract.get(sid).rubric
    assert rubric and "rubric" not in s
    assert not any(c.text in json.dumps(s) for c in rubric.claims)


def test_interrupt_stops_speech_and_listens(client):
    sid = to_grill(client)
    with voice(client, sid) as ws:
        ws.receive_json()
        ws.send_json({"type": "start", "phase": "recall"})
        play(ws, lambda e: e["type"] == "speech.text")
        ws.send_json({"type": "interrupt", "turn": 99})  # not the current turn, so ignored
        ws.send_json({"type": "interrupt", "turn": 1})
        events = play(ws, lambda e: e["type"] == "avatar" and e["state"] == "listening")
        assert [e["interrupted"] for e in events if e["type"] == "speech.end"] == [True]


def test_end_grades_early(client):
    sid = to_grill(client)
    with voice(client, sid) as ws:
        ws.receive_json()
        ws.send_json({"type": "start", "phase": "recall"})
        play(ws, lambda e: e["type"] == "speech.text")
        ws.send_json({"type": "end"})
        events = play(ws, stage_is("repair"))
        assert [e for e in events if e["type"] == "result"][0]["result"]["mastery"] == "shaky"


def test_skip_pretest_and_gap(client):
    sid = new(client)
    with voice(client, sid) as ws:
        ws.receive_json()
        ws.send_json({"type": "start", "phase": "pretest"})
        play(ws, lambda e: e["type"] == "speech.text")
        ws.send_json({"type": "skip"})
        play(ws, lambda e: e["type"] == "stage")
        assert contract.get(sid).pretest.answer is None

        contract.get(sid).result = client.portal.call(script.grade, contract.get(sid))
        contract.get(sid).stage = "repair"
        ws.send_json({"type": "start", "phase": "repair"})
        play(ws, lambda e: e["type"] == "speech.text")
        ws.send_json({"type": "skip"})
        result = [e for e in play(ws, idle) if e["type"] == "result"][-1]["result"]
        assert result["final"] and result["mastery"] == "shaky" and result["gaps"][0]["status"] == "skipped"


def test_failed_turn_can_be_retried(client, monkeypatch):
    real, calls = MockSpeech.listen, []

    async def flaky(self, phase, audio, done):
        calls.append(phase)
        if len(calls) == 1:
            raise ConnectionError("socket dropped")
        async for item in real(self, phase, audio, done):
            yield item

    monkeypatch.setattr(MockSpeech, "listen", flaky)
    sid = to_grill(client)
    with voice(client, sid) as ws:
        ws.receive_json()
        ws.send_json({"type": "start", "phase": "recall"})
        error = play(ws, lambda e: e["type"] == "error")[-1]
        assert error["code"] == "voice_failed" and error["retryable"] and "socket dropped" not in error["message"]
        ws.send_json({"type": "retry"})
        play(ws, stage_is("repair"))
    assert [line.phase for line in contract.get(sid).transcript].count("recall") == 2  # one question, one answer


def test_reconnect_resumes_and_replaces_the_old_tab(client):
    sid = to_grill(client)
    with voice(client, sid) as first:
        first.receive_json()
        first.send_json({"type": "start", "phase": "recall"})
        play(first, lambda e: e["type"] == "speech.start" and e["turn"] == 2)
        with voice(client, sid) as second:
            assert second.receive_json()["phase"] == "recall"
            second.send_json({"type": "start", "phase": "recall"})
            events = play(second, stage_is("repair"))
            assert next(e for e in events if e["type"] == "speech.start")["kind"] == "skeptical"


def test_bad_input(client):
    assert client.post("/api/sessions", json={"topic": " ", "goal": "x"}).json()["error"]["code"] == "invalid_request"
    assert client.post("/api/sessions", json={"note_slug": "nope"}).status_code == 404
    assert client.get("/api/sessions/nope").json()["error"]["code"] == "not_found"
    sid = new(client)
    assert client.post(f"/api/sessions/{sid}/hide").json()["error"]["code"] == "wrong_stage"
    with voice(client, sid) as ws:
        ws.receive_json()
        for bad in ("not json", "[]", '"x"', '{"a":1}'):
            ws.send_text(bad)
            assert ws.receive_json()["code"] == "bad_message"
        ws.send_json({"type": "start", "phase": "recall"})
        assert ws.receive_json()["code"] == "wrong_stage"
        ws.send_bytes(b"\0" * 3200)  # audio while not listening is ignored
    with voice(client, "nope") as ws:
        assert ws.receive_json()["code"] == "not_found"


def test_review_starts_at_the_grill(client):
    sid = new(client, note_slug="dns")
    s = client.get(f"/api/sessions/{sid}").json()
    assert s["stage"] == "grill" and s["topic"] == "DNS"


def test_pasted_material_is_stored_but_never_returned(client):
    sid = new(client, topic="My notes", goal="Explain them", source_text="  A lock needs a key.  ")
    assert contract.get(sid).source_text == "A lock needs a key."
    assert "A lock needs a key" not in client.get(f"/api/sessions/{sid}").text
    too_long = client.post("/api/sessions", json={"topic": "a", "goal": "b", "source_text": "x" * 20001})
    assert too_long.status_code == 422


def test_closing_line_only_praises_mastery():
    from typing import get_args

    from backend.voice.engine import CLOSING
    assert set(CLOSING) == set(get_args(contract.Result.model_fields["mastery"].annotation))
    assert [m for m, (avatar, _) in CLOSING.items() if avatar in ("impressed", "mastered")] == ["mastered"]
