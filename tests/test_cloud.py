"""Sessions and notes shared between servers, as on Vercel. A dict stands in for the store."""
import asyncio
import json
import time
from collections import defaultdict

import pytest
from fastapi.testclient import TestClient

from backend import cloud, contract, main, materials
from backend.contract import Gap, Line, Material, Question, Result, Session, Turn
from backend.voice import engine
from backend.voice.mock import MockSpeech
from backend.voice.turns import Heard


@pytest.fixture
def store(monkeypatch):
    kept = {}

    async def get(key):
        return json.loads(kept[key]) if key in kept else None

    async def put(key, value):
        kept[key] = json.dumps(value)

    monkeypatch.setattr(cloud, "ON", True)
    monkeypatch.setattr(cloud, "get", get)
    monkeypatch.setattr(cloud, "put", put)
    return kept


def fields(store, sid, part):
    return json.loads(store[f"session:{sid}:{part}"])["fields"]


async def stop_server(session):
    """Leave the session in the store only, as if the server that made it is gone."""
    contract._sessions[session.id] = session
    await contract.sync(session.id)
    del contract._sessions[session.id], contract._copies[session.id]


class NoLock:
    """Each server has its own lock, so one never waits for the other."""

    async def __aenter__(self):
        pass

    async def __aexit__(self, *_):
        pass


class Server:
    """Swaps in the memory of one server."""

    def __init__(self, monkeypatch):
        self.monkeypatch, self.sessions, self.copies = monkeypatch, {}, defaultdict(contract._Copy)

    def __enter__(self):
        self.monkeypatch.setattr(contract, "_sessions", self.sessions)
        self.monkeypatch.setattr(contract, "_copies", self.copies)

    def __exit__(self, *_):
        pass


def test_two_servers_share_one_session(store, monkeypatch):
    here, there = Server(monkeypatch), Server(monkeypatch)
    seen = []

    async def scenario():
        with here:
            session = Session(topic="Locks", goal="Explain")
            session.quiz = [Question(id="q1", kind="tf", prompt="?", correct=[1])]
            session.answers = {0: "clear"}
            contract._sessions[session.id] = session
            await contract.sync(session.id)
        with there:
            copy = await contract.sync(session.id)
            assert copy is not session and copy.quiz[0].correct == [1] and copy.answers == {0: "clear"}
            contract.on_stage(session.id, seen.append)
            copy.transcript.append(Line(role="learner", phase="recall", text="A key fits."))
            copy.result = Result(gaps=[Gap(id="g1", prompt="Why?")])
            await contract.sync(session.id)
            gap = copy.result.gaps[0]
        with here:
            session.stage = "research"
            session.marks["q1"] = 1
            await contract.sync(session.id)
            assert session.transcript[0].text == "A key fits."
        with there:
            gap.status = "repaired"  # work in progress keeps its objects
            await contract.sync(session.id)
            assert copy.stage == "research" and seen == ["research"] and copy.marks == {"q1": 1}
            assert copy.result.gaps[0] is gap
        with here:
            await contract.sync(session.id)
            assert session.result.gaps[0].status == "repaired"
        with Server(monkeypatch):
            assert await contract.sync("s_unknown") is None

    asyncio.run(scenario())


def test_every_field_is_in_one_part():
    assert sorted(n for names in contract.PARTS.values() for n in names) == sorted(Session.model_fields)


def test_two_servers_writing_at_once_both_count(store, monkeypatch):
    """Both read, then both write. This once closed the voice of the only open tab."""
    here, there = Server(monkeypatch), Server(monkeypatch)

    async def scenario():
        with here:
            session = Session(topic="Locks", goal="Explain")
            contract._sessions[session.id] = session
            await contract.sync(session.id)
        with there:
            copy = await contract.sync(session.id)
            copy.visual_shown = True
            plain = cloud.put

            async def slow(key, value):
                monkeypatch.setattr(cloud, "put", plain)
                with here:  # writes between the other server's read and its write
                    session.voice, session.stage = 5.0, "research"
                    await contract.sync(session.id)
                with there:
                    await plain(key, value)

            monkeypatch.setattr(cloud, "put", slow)
            monkeypatch.setattr(contract, "_locks", defaultdict(NoLock))
            await contract.sync(session.id)
            await contract.sync(session.id)
            assert copy.voice == 5.0 and copy.stage == "research" and copy.visual_shown
        with here:
            await contract.sync(session.id)
            assert session.voice == 5.0 and session.visual_shown

    asyncio.run(scenario())


def test_an_old_read_changes_nothing(store):
    async def scenario():
        session = Session(topic="Locks", goal="Explain")
        contract._sessions[session.id] = session
        await contract.sync(session.id)
        old = dict(store)
        session.step = 2
        await contract.sync(session.id)
        store.update({k: v for k, v in old.items() if k.count(":") == 2})  # the parts, not the version
        await contract.sync(session.id)
        assert session.step == 2

    asyncio.run(scenario())


def test_a_change_is_sent_again_after_the_store_fails(store, monkeypatch):
    async def scenario():
        session = Session(topic="Locks", goal="Explain")
        contract._sessions[session.id] = session
        await contract.sync(session.id)
        works = cloud.put

        async def down(key, value):
            raise OSError

        monkeypatch.setattr(cloud, "put", down)
        session.step = 3
        await contract.sync(session.id)
        assert session.step == 3
        monkeypatch.setattr(cloud, "put", works)
        await contract.sync(session.id)
        assert fields(store, session.id, "talk")["step"] == 3

    asyncio.run(scenario())


def test_materials_reach_another_server(store, monkeypatch):
    async def scenario():
        kept = await materials.keep(Material(name="a.md", kind="text", detail="", text="A key lifts the pins."))
        monkeypatch.setattr(materials, "_kept", {})
        assert (await materials.get(kept.id)).text == "A key lifts the pins."
        assert await materials.get("m_unknown") is None

    asyncio.run(scenario())


def test_notes_from_two_servers_are_both_kept(store, monkeypatch, tmp_path):
    from vercel import blob
    kept = {}

    async def put_blob(name, body, **_):
        kept[name] = body

    async def get_blob(name, access):
        if name not in kept:
            raise blob.BlobNotFoundError("gone")
        return type("Got", (), {"body": kept[name]})

    monkeypatch.setattr(blob, "put_blob", put_blob)
    monkeypatch.setattr(blob, "get_blob", get_blob)
    one, two, new = tmp_path / "one", tmp_path / "two", tmp_path / "new"

    def write(root, name):
        (root / "home").mkdir(parents=True, exist_ok=True)
        (root / "home" / name).write_text(name)

    async def scenario():
        await cloud.pull_notes(one)
        write(one, "locks.md")
        write(two, "keys.md")
        await cloud.push_notes(one)
        monkeypatch.setattr(cloud, "_seen", {})  # the second server has not looked since
        await cloud.push_notes(two)
        monkeypatch.setattr(cloud, "_seen", {})
        store.clear()  # the cache forgets, the blob does not
        await cloud.pull_notes(new)
        assert sorted(p.name for p in new.rglob("*.md")) == ["keys.md", "locks.md"]

    asyncio.run(scenario())


def test_research_goes_on_after_a_server_stops(store):
    with TestClient(main.app) as client:
        session = Session(topic="Locks", goal="Explain", stage="research", jobs={"prepare": time.time() + 0.5})
        client.portal.call(stop_server, session)
        end = time.time() + 6
        while (s := client.get(f"/api/sessions/{session.id}").json())["stage"] != "brief":
            assert time.time() < end, s["stage"]
            time.sleep(0.05)
        assert s["brief"]["markdown"]


def test_the_connection_moves_and_the_answer_goes_on(store, monkeypatch):
    """The first connection runs out in the middle of an answer. The second one finishes it."""
    heard = []

    async def listen(self, phase, audio, done):
        heard.append(phase)
        first = len(heard) == 1
        yield Heard("speech")
        yield Heard("words", "a lock is")
        yield Heard("quiet")
        if first:
            await asyncio.sleep(60)
        yield Heard("end", "a kind of latch")

    monkeypatch.setattr(MockSpeech, "listen", listen)
    monkeypatch.setattr(cloud, "VOICE_SECONDS", 4)  # the stub research takes 2
    monkeypatch.setattr(engine, "NO_NEW_QUESTION", 0)
    monkeypatch.setattr(engine, "QUIET_MOMENT", 1)

    def until(ws, stop):
        events = []
        while True:
            m = ws.receive()
            if m["type"] == "websocket.close":
                return events, m["code"]
            if m.get("text"):
                e = json.loads(m["text"])
                events.append(e)
                if e["type"] == "speech.end":
                    ws.send_json({"type": "playback.done", "turn": e["turn"]})
                if stop(e):
                    return events, None

    with TestClient(main.app) as client:
        sid = client.post("/api/sessions", json={"topic": "Locks"}).json()["id"]
        client.portal.call(contract.set_stage, contract.get(sid), "grill")
        with client.websocket_connect(f"/api/sessions/{sid}/voice") as ws:
            ws.send_json({"type": "start", "phase": "recall"})
            events, code = until(ws, lambda e: False)
            assert code == engine.MOVED
            last = [e for e in events if e["type"] == "transcript"][-1]
            assert last["text"] == "a lock is" and last["final"]
            time.sleep(0.1)  # the test client cancels a server that has not returned yet
        monkeypatch.setattr(cloud, "VOICE_SECONDS", 60)
        with client.websocket_connect(f"/api/sessions/{sid}/voice") as ws:
            ws.send_json({"type": "start", "phase": "recall"})
            events, _ = until(ws, lambda e: e["type"] == "avatar" and e["state"] == "thinking")
            assert not [e for e in events if e["type"] == "speech.start"]  # the question is not asked twice
            until(ws, lambda e: e["type"] == "speech.start")
            assert contract.get(sid).transcript[1].text == "a lock is a kind of latch"
            assert contract.get(sid).held is None
            ws.close()
            time.sleep(0.1)


def test_no_new_question_when_time_is_short(store, monkeypatch):
    monkeypatch.setattr(cloud, "VOICE_SECONDS", 5)  # under NO_NEW_QUESTION
    with TestClient(main.app) as client:
        sid = client.post("/api/sessions", json={"topic": "Locks"}).json()["id"]
        client.portal.call(contract.set_stage, contract.get(sid), "grill")
        with client.websocket_connect(f"/api/sessions/{sid}/voice") as ws:
            ws.send_json({"type": "start", "phase": "recall"})
            while (m := ws.receive())["type"] != "websocket.close":
                assert json.loads(m["text"])["type"] != "speech.start"
            assert m["code"] == engine.MOVED
            time.sleep(0.1)
        held = contract.get(sid).held
        assert held.phase == "recall" and isinstance(held.turn, Turn) and held.said == ""


def test_another_server_takes_over_the_voice(store, monkeypatch):
    monkeypatch.setattr(engine, "SYNC_SECONDS", 0.1)
    with TestClient(main.app) as client:
        sid = client.post("/api/sessions", json={"topic": "Locks"}).json()["id"]
        with client.websocket_connect(f"/api/sessions/{sid}/voice") as ws:
            assert ws.receive_json()["type"] == "ready"
            time.sleep(0.3)
            store[f"session:{sid}:voice"] = json.dumps({"at": time.time(), "fields": {"voice": time.time()}})
            store[f"session:{sid}"] = json.dumps("changed")
            assert ws.receive()["code"] == 4009
            time.sleep(0.1)
