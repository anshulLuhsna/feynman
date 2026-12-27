"""Every kind of failure, from the service's answer to what the learner is told."""
import httpx
import pytest
from websockets.datastructures import Headers
from websockets.exceptions import ConnectionClosedError, InvalidStatus
from websockets.frames import Close
from websockets.http11 import Response

from backend import contract, failures, main
from backend.grill import llm, script
from backend.voice.mock import MockSpeech
from backend.voice.sarvam import SpeechError
from tests.test_session import client, new, play, stage_is, to_grill, until, voice  # noqa: F401


def http(status, code="", headers=None, body=None):
    request = httpx.Request("POST", "https://example.test")
    body = body if body is not None else {"error": {"message": "x", "code": code}}
    return httpx.HTTPStatusError("bad", request=request, response=httpx.Response(status, json=body, headers=headers))


def closed(reason, code=1003):
    return ConnectionClosedError(Close(code, reason), None)


@pytest.mark.parametrize("error,kind", [
    (http(402, "insufficient_quota_error"), "credits_exhausted"),
    (http(429, "seat_budget_exhausted_error"), "credits_exhausted"),
    (http(402, body={"error": "none left", "tag": "NO_MORE_CREDITS"}), "credits_exhausted"),
    (http(429, "rate_limit_exceeded_error"), "rate_limited"),
    (http(503, "rate_limit_exceeded_error"), "rate_limited"),
    (http(403, "invalid_api_key_error"), "not_configured"),
    (http(401), "not_configured"),
    (InvalidStatus(Response(403, "Forbidden", Headers())), "not_configured"),
    (SpeechError("x", code="invalid_subscription_key", status=401), "not_configured"),
    (closed("Rate limit exceeded. Visit the API Dashboard to review and manage your subscription."), "rate_limited"),
    (closed("Quota exhausted"), "credits_exhausted"),
    (httpx.ReadTimeout("slow"), "timeout"),
    (TimeoutError(), "timeout"),
    (http(500, "internal_server_error"), None),
    (http(503, "model_overloaded"), None),
    (httpx.ConnectError("down"), None),
    (closed("", 1011), None),
    (SpeechError("voice error 422", code="bad speaker", status=422), None),
    (ValueError("ours"), None),
])
def test_the_cause_is_found(error, kind):
    assert failures.why(error)[0] == kind
    wrapped = llm.LLMError("model failed")
    wrapped.__cause__ = error
    assert failures.why(wrapped)[0] == kind


def test_the_wait_comes_from_the_service_within_reason():
    for sent, expected in (({"retry-after": "7"}, 7), ({}, failures.WAIT), ({"retry-after": "9000"}, 120)):
        assert failures.explain(http(429, headers=sent), "x", "y").retry_after == expected


def test_an_unexpected_error_hides_its_details(client, monkeypatch):  # noqa: F811
    async def broken(*_):
        raise RuntimeError("secret path /home/x")

    monkeypatch.setattr(main.brain, "graph", broken)
    reply = client.get("/api/graph")
    assert reply.status_code == 500 and "secret" not in reply.text
    assert reply.json()["error"] == {"code": "server_error", "message": "Something broke on our side. Try again.",
                                     "retryable": True}
    from_dev = client.get("/api/graph", headers={"origin": "http://localhost:3000"})
    assert from_dev.headers["access-control-allow-origin"]


def test_unknown_addresses_answer_in_the_same_shape(client):  # noqa: F811
    for method in ("GET", "POST"):
        reply = client.request(method, "/api/nothing-here")
        assert reply.status_code == 404 and reply.json()["error"]["code"] == "not_found"


@pytest.mark.parametrize("error,status,code", [
    (http(402), 402, "credits_exhausted"), (http(429, headers={"retry-after": "5"}), 429, "rate_limited"),
    (http(403), 503, "not_configured"), (http(500), 502, "voice_failed"),
])
def test_narration_says_why(client, monkeypatch, error, status, code):  # noqa: F811
    async def narrate(*_):
        raise error

    monkeypatch.setattr(main, "MOCK", False)
    monkeypatch.setattr(main, "narrate", narrate)
    monkeypatch.setenv("SARVAM_API_KEY", "test")
    reply = client.post("/api/speech", json={"text": f"Hello {code}"})
    assert (reply.status_code, reply.json()["error"]["code"]) == (status, code)
    assert reply.headers.get("retry-after") == ("5" if code == "rate_limited" else None)


def test_failed_research_can_be_retried(client, monkeypatch):  # noqa: F811
    real, calls = main.brain.prepare, []

    async def flaky(session):
        calls.append(1)
        if len(calls) == 1:
            raise http(402)
        await real(session)

    monkeypatch.setattr(main.brain, "prepare", flaky)
    sid = new(client)
    for _ in range(50):
        error = client.get(f"/api/sessions/{sid}").json()["error"]
        if error:
            break
    assert error["code"] == "credits_exhausted" and error["retryable"]
    assert client.post(f"/api/sessions/{sid}/retry").json()["error"] is None
    contract.set_stage(contract.get(sid), "research")
    assert until(client, sid, "brief")["error"] is None and len(calls) == 2


def first_error(ws, phase="recall"):
    ws.receive_json()
    ws.send_json({"type": "start", "phase": phase})
    return play(ws, lambda e: e["type"] == "error")


def test_a_typed_answer_goes_on_when_the_voice_is_down(client, monkeypatch):  # noqa: F811
    async def silent(self, text):
        raise SpeechError("the voice sent no audio")
        yield b""

    monkeypatch.setattr(MockSpeech, "speak", silent)
    sid = to_grill(client)
    with voice(client, sid) as ws:
        events = first_error(ws)
        assert events[-1]["code"] == "voice_failed"
        assert [e["type"] for e in events if e["type"].startswith("speech")] == ["speech.start", "speech.text", "speech.end"]
        ws.send_json({"type": "answer", "text": "It scrambles the message."})
        heard = play(ws, lambda e: e["type"] == "error")
        assert any(e["type"] == "transcript" and e["typed"] for e in heard if e["type"] == "transcript")
        assert any(e["type"] == "speech.start" and e["turn"] == 2 for e in heard)  # it moved to the next question
    assert contract.get(sid).transcript[1].text == "It scrambles the message."


@pytest.mark.parametrize("cause,code", [
    (http(402), "credits_exhausted"), (http(429), "rate_limited"), (httpx.ReadTimeout("slow"), "timeout"), (http(500), "llm_failed"),
])
def test_a_failed_reply_says_why_and_can_be_retried(client, monkeypatch, cause, code):  # noqa: F811
    real, calls = script.next_turn, []

    async def flaky(session):
        calls.append(1)
        if len(calls) == 1:
            raise llm.LLMError("model failed") from cause
        return await real(session)

    monkeypatch.setattr(script, "next_turn", flaky)
    sid = to_grill(client)
    with voice(client, sid) as ws:
        error = first_error(ws)[-1]
        assert error["code"] == code and error["retryable"] and ("retry_after" in error) == (code == "rate_limited")
        ws.send_json({"type": "retry"})
        play(ws, stage_is("repair"))


def test_a_reply_that_never_comes_is_a_timeout(client, monkeypatch):  # noqa: F811
    import asyncio

    from backend.voice import engine

    async def stuck(session):
        await asyncio.sleep(60)

    monkeypatch.setattr(engine, "THINK_SECONDS", 0.2)
    monkeypatch.setattr(script, "next_turn", stuck)
    with voice(client, to_grill(client)) as ws:
        assert first_error(ws)[-1]["code"] == "timeout"
