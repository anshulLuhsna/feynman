import asyncio
import json
from pathlib import Path

import httpx
import pytest

from backend import brain
from backend.brain import llm, notes, research
from backend.contract import Result, Session
from backend.grill.llm import LLMError


PREPARE_JSON = {
    "claims": [{"id": "c1", "text": "A lock keeps a stranger out"}],
    "misconceptions": ["Any closed door is locked"],
    "jargon": ["deadbolt"],
    "analogy_targets": ["A diary with a key"],
    "cluster": "Home",
    "tags": ["locks"],
}

NOTE_JSON = {
    "summary": "A lock is a thing that only the right key can open.",
    "heading_1": "The picture",
    "body_1": "It is like [[https]], because only the person with the matching key can get past the small pins.",
    "heading_2": "How it works",
    "body_2": "The key lifts every pin to just the right height, and then the whole barrel is free to turn.",
    "next": ["Pin tumblers"],
    "cluster": "Home",
    "tags": ["locks"],
}


@pytest.fixture
def vault(tmp_path, monkeypatch):
    monkeypatch.setenv("KNOWLEDGE_DIR", str(tmp_path))
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("EXA_API_KEY", raising=False)
    notes.ensure_seeds()
    return tmp_path


def note_folder(slug: str) -> str:
    return notes.relative_path(slug).rsplit("/", 1)[0]


def _session(**kwargs) -> Session:
    data = {"topic": "How a door lock works", "goal": "Explain it to a 12-year-old"}
    data.update(kwargs)
    return Session(**data)


class FakeResponse:
    def __init__(self, payload, status=200):
        self._payload = payload
        self.status_code = status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise httpx.HTTPStatusError(
                "bad",
                request=httpx.Request("POST", "https://example.test"),
                response=httpx.Response(self.status_code),
            )

    def json(self):
        return self._payload


class FakeClient:
    def __init__(self, handler):
        self.handler = handler

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def post(self, url, headers=None, json=None):
        return self.handler(url, headers or {}, json or {})


def _chat_payload(content: dict) -> dict:
    return {"choices": [{"message": {"content": json.dumps(content)}}]}


def test_prepare_fills_pretest_before_research(vault, monkeypatch):
    order = []
    real_save = brain.save

    def tracking_save(session):
        order.append(("save", session.pretest.question, bool(session.brief and session.brief.markdown)))
        return real_save(session)

    async def fake_search(topic, goal):
        order.append(("search", topic, goal))
        return [], [], True

    monkeypatch.setattr(brain, "save", tracking_save)
    monkeypatch.setattr(research, "search", fake_search)
    session = _session()
    asyncio.run(brain.prepare(session))
    assert session.pretest.question
    assert order[0][0] == "save" and order[0][1]
    assert order[1][0] == "search"
    assert session.rubric and session.brief and session.brief.markdown is None  # the doc waits for the pretest
    asyncio.run(brain.write_doc(session))
    assert session.brief.markdown
    assert session.brief.cached is True


def test_prepare_uses_exa_and_sarvam(vault, monkeypatch):
    monkeypatch.setenv("EXA_API_KEY", "exa-test")
    monkeypatch.setenv("SARVAM_API_KEY", "sarvam-test")
    calls = []

    def handler(url, headers, body):
        calls.append(url)
        if "exa.ai" in url:
            assert headers["x-api-key"] == "exa-test"
            assert body["type"] == "auto" and body["numResults"] == 5
            return FakeResponse({
                "results": [{
                    "title": "Locks",
                    "url": "https://example.com/locks",
                    "highlights": ["A lock stops a door from opening."],
                }]
            })
        assert url == "https://api.sarvam.ai/v1/chat/completions"
        assert headers["api-subscription-key"] == "sarvam-test"
        assert body["model"] == "sarvam-105b"
        assert body["response_format"]["type"] == "json_schema"
        return FakeResponse(_chat_payload(PREPARE_JSON))

    monkeypatch.setattr(httpx, "AsyncClient", lambda timeout=None: FakeClient(handler))
    session = _session()
    asyncio.run(brain.prepare(session))
    assert any("exa.ai" in url for url in calls)
    assert any("sarvam.ai" in url for url in calls)
    assert session.brief.sources[0].url == "https://example.com/locks"
    assert session.brief.cached is False
    assert session.rubric.jargon == ["deadbolt"]
    assert session.brief.sources[0].detail == "example.com"


def test_a_placeholder_never_names_a_folder(vault, monkeypatch):
    async def lazy(*_, **__):
        return {**PREPARE_JSON, "cluster": "...", "tags": ["...", "keys"]}

    monkeypatch.setattr(llm, "complete_json", lazy)
    session = _session()
    session.source_text = "A lock needs a key."
    asyncio.run(brain.prepare(session))
    assert session.pack["cluster"] == "General" and session.pack["tags"] == ["keys"]


def test_prepare_falls_back_to_groq(vault, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "sarvam-test")
    monkeypatch.setenv("GROQ_API_KEY", "groq-test")
    monkeypatch.setenv("BRAIN_LLM", "sarvam-105b")

    def handler(url, headers, body):
        if "sarvam.ai" in url:
            return FakeResponse({}, status=500)
        assert "groq.com" in url
        assert headers["Authorization"] == "Bearer groq-test"
        assert body["model"] == "openai/gpt-oss-120b"
        return FakeResponse(_chat_payload(PREPARE_JSON))

    monkeypatch.setattr(httpx, "AsyncClient", lambda timeout=None: FakeClient(handler))
    session = _session()
    asyncio.run(brain.prepare(session))
    assert session.rubric.claims[0].text == "A lock keeps a stranger out"


def test_source_text_skips_exa(vault, monkeypatch):
    monkeypatch.setenv("EXA_API_KEY", "exa-test")
    called = {"exa": False}

    async def boom(*args, **kwargs):
        called["exa"] = True
        raise AssertionError("Exa should not run for Bring Your Own Material")

    monkeypatch.setattr(research, "search", boom)
    session = _session()
    brain.remember_source_text(session.id, "A lock is a latch that only a matching key can move.")
    asyncio.run(brain.prepare(session))
    assert called["exa"] is False
    assert session.brief.sources == []
    asyncio.run(brain.write_doc(session))
    assert "own material" in session.brief.markdown.lower()
    assert session.rubric.claims


def test_file_read_and_graph(vault, monkeypatch):
    async def no_llm(*args, **kwargs):
        return None

    monkeypatch.setattr(llm, "complete_json", no_llm)
    session = _session()
    session.result = Result(mastery="shaky", final=True, analogy="Like a diary with a key")
    slug = asyncio.run(brain.file_note(session))
    assert slug == "how-a-door-lock-works"
    path = Path(vault) / note_folder(slug) / f"{slug}.md"
    text = path.read_text(encoding="utf-8")
    assert text.startswith("---")
    assert "title: How a door lock works" in text
    assert "mastery: shaky" in text
    assert "[[" in text

    note = asyncio.run(brain.read_note(slug))
    assert note["frontmatter"]["title"] == "How a door lock works"
    assert "diary" in note["markdown"]

    graph = asyncio.run(brain.graph())
    slugs = {node["slug"] for node in graph["nodes"]}
    assert slug in slugs and "https" in slugs
    assert all("source" in link and "target" in link for link in graph["links"])


def test_read_note_blocks_path_traversal(vault):
    assert asyncio.run(brain.read_note("../secrets")) is None
    assert asyncio.run(brain.read_note("foo/bar")) is None
    assert asyncio.run(brain.read_note("https/../../etc/passwd")) is None
    assert asyncio.run(brain.read_note("HTTPS")) is not None
    outside = Path(vault).parent / "outside.md"
    outside.write_text("nope", encoding="utf-8")
    assert asyncio.run(brain.read_note("..")) is None


def test_file_note_can_use_mocked_llm(vault, monkeypatch):
    async def fake_llm(model, system, user, schema, check, **kwargs):
        return check(NOTE_JSON, True)

    monkeypatch.setenv("SARVAM_API_KEY", "x")
    monkeypatch.setattr(brain, "ask_json", fake_llm)
    session = _session()
    session.result = Result(mastery="learning", final=True)
    slug = asyncio.run(brain.file_note(session))
    note = asyncio.run(brain.read_note(slug))
    assert "[[https]]" in note["markdown"] and "[[pin-tumblers]]" in note["markdown"]


def test_a_thin_note_is_never_filed(vault, monkeypatch):
    async def lazy(model, system, user, schema, check, **kwargs):
        try:
            return check({**NOTE_JSON, "body_1": "..."}, True)
        except ValueError:
            raise LLMError("thin") from None

    monkeypatch.setenv("SARVAM_API_KEY", "x")
    monkeypatch.setattr(brain, "ask_json", lazy)
    slug = asyncio.run(brain.file_note(_session(result=Result(mastery="learning", final=True))))
    assert "..." not in asyncio.run(brain.read_note(slug))["markdown"]


def _with_doc(**kwargs) -> Session:
    from backend.contract import Brief, Source
    session = _session(**kwargs)
    session.brief = Brief(markdown="# Locks, plainly\n\nA key lifts the pins.[1]\n",
                          sources=[Source(title="Locks", url="https://example.com/locks", detail="example.com")])
    return session


def test_saved_doc_becomes_the_session_note(vault):
    session = _with_doc()
    slug = asyncio.run(brain.save_doc(session))
    note = asyncio.run(brain.read_note(slug))
    assert session.note_slug == slug and "[1]" not in note["markdown"] and "example.com/locks" in note["markdown"]
    session.result = Result(mastery="shaky", final=True, clearest="The key lifts every pin to the same height.")
    assert asyncio.run(brain.file_note(session)) == slug
    assert "In my words:** The key lifts" in asyncio.run(brain.read_note(slug))["markdown"]


def test_saving_a_doc_in_a_review_keeps_the_learners_note(vault):
    before = asyncio.run(brain.read_note("https"))["markdown"]
    session = _with_doc(topic="HTTPS", note_slug="https")
    slug = asyncio.run(brain.save_doc(session))
    assert slug != "https" and session.note_slug == "https"
    assert asyncio.run(brain.read_note("https"))["markdown"] == before


def test_graph_shows_a_stub_for_a_missing_note(vault):
    notes.write_note("locks", {"title": "Locks", "cluster": "Home"}, "See [[pin-tumblers]] and [[HTTPS]].")
    graph = asyncio.run(brain.graph())
    stub = next(n for n in graph["nodes"] if n["slug"] == "pin-tumblers")
    assert stub["stub"] and stub["cluster"] == "Home"
    assert {"source": "locks", "target": "https"} in graph["links"]
    note = asyncio.run(brain.read_note("https"))
    assert "locks" in [x["slug"] for x in note["linked_from"]]


def test_knowledge_folder_must_be_a_visible_home_folder(vault, tmp_path, monkeypatch):
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    monkeypatch.setattr(notes, "CHOICE", tmp_path / "choice.json")
    for bad in ("", "relative", "/etc", "~", "~/../x", "~/.ssh"):
        with pytest.raises(ValueError):
            notes.set_knowledge_dir(bad.replace("~", str(tmp_path)))
    notes.set_knowledge_dir(f"{tmp_path}/Notes")
    assert notes.knowledge_dir() == tmp_path / "Notes" and notes.shown_dir() == "~/Notes"
