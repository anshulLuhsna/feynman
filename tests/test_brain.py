import asyncio
import json
from pathlib import Path

import httpx
import pytest

from backend import brain
from backend.brain import llm, notes, research
from backend.contract import Result, Session


PREPARE_JSON = {
    "brief_markdown": "## Locks\n\nA lock keeps a stranger out.",
    "claims": [{"id": "c1", "text": "A lock keeps a stranger out"}],
    "misconceptions": ["Any closed door is locked"],
    "jargon": ["deadbolt"],
    "analogy_targets": ["A diary with a key"],
    "cluster": "Home",
    "tags": ["locks"],
}

NOTE_JSON = {
    "markdown": "A lock is a thing that only the right key can open.\n\nRelated: [[https]]\n",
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
    assert session.rubric and session.brief and session.brief.markdown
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
    assert "lock" in session.brief.markdown.lower()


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
    path = Path(vault) / f"{slug}.md"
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
    async def fake_llm(*args, **kwargs):
        return NOTE_JSON

    monkeypatch.setattr(llm, "complete_json", fake_llm)
    session = _session()
    session.result = Result(mastery="learning", final=True)
    slug = asyncio.run(brain.file_note(session))
    note = asyncio.run(brain.read_note(slug))
    assert "[[https]]" in note["markdown"]
