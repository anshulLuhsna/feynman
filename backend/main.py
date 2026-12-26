"""One FastAPI app: REST, the voice WebSocket and the built UI on one origin."""
import asyncio
import importlib.util
import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, WebSocket
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

load_dotenv(Path(__file__).resolve().parents[1] / ".env")  # real environment variables win

from backend import contract, stub_brain  # noqa: E402
from backend.contract import ErrorInfo, Session  # noqa: E402
from backend.grill import real, script  # noqa: E402
from backend.voice.engine import Engine  # noqa: E402
from backend.voice.mock import MockSpeech  # noqa: E402
from backend.voice.sarvam import SarvamSpeech  # noqa: E402

log = logging.getLogger(__name__)
MOCK = os.getenv("VOICE_MOCK") == "1"
GAP_SECONDS = float(os.getenv("GAP_SECONDS", "10"))
UI = Path(__file__).resolve().parents[1] / "frontend" / "out"

if not MOCK and importlib.util.find_spec("backend.brain"):
    from backend import brain
else:
    brain = stub_brain

app = FastAPI(title="Feynman")
# Only for `next dev`. In production the UI and API share one origin.
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000"], allow_methods=["*"], allow_headers=["*"])

_background: set[asyncio.Task] = set()
_voices: dict[str, WebSocket] = {}


def spawn(work) -> None:
    task = asyncio.create_task(work)
    _background.add(task)
    task.add_done_callback(_background.discard)


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, retryable: bool = False) -> None:
        self.status, self.info = status, ErrorInfo(code=code, message=message, retryable=retryable)


@app.exception_handler(ApiError)
async def api_error(_, exc: ApiError) -> JSONResponse:
    return JSONResponse({"error": exc.info.model_dump()}, exc.status)


@app.exception_handler(RequestValidationError)
async def invalid(_, exc: RequestValidationError) -> JSONResponse:
    info = ErrorInfo(code="invalid_request", message=exc.errors()[0]["msg"])
    return JSONResponse({"error": info.model_dump()}, 422)


def find(session_id: str, *stages: str) -> Session:
    session = contract.get(session_id)
    if session is None:
        raise ApiError(404, "not_found", "That session does not exist. It may have ended when the server restarted.")
    if stages and session.stage not in stages:
        raise ApiError(409, "wrong_stage", f"The session is in {session.stage}.")
    return session


class NewSession(BaseModel):
    topic: str | None = Field(default=None, max_length=200)
    goal: str | None = Field(default=None, max_length=500)
    note_slug: str | None = Field(default=None, max_length=200)
    source_text: str | None = Field(default=None, max_length=20000)

    @model_validator(mode="after")
    def one_kind(self):
        if not self.note_slug and not ((self.topic or "").strip() and (self.goal or "").strip()):
            raise ValueError("Send a topic and a goal, or a note_slug")
        return self


async def research(session: Session) -> None:
    try:
        await brain.prepare(session)
    except Exception:
        log.exception("research failed in session %s", session.id)
        session.error = ErrorInfo(code="research_failed", message="Research failed. Start again.")
        contract.save(session)
        return
    if session.stage == "research":
        contract.set_stage(session, "brief")


async def end_gap(session: Session) -> None:
    await asyncio.sleep(GAP_SECONDS)
    if session.stage == "gap":
        contract.set_stage(session, "grill")


@app.get("/api/health")
async def health() -> dict:
    return {"ok": True}


@app.post("/api/sessions")
async def create(body: NewSession) -> Session:
    if body.note_slug:
        note = await brain.read_note(body.note_slug)
        if note is None:
            raise ApiError(404, "not_found", "That note does not exist.")
        session = Session(topic=note["frontmatter"]["title"], goal="Explain it again from memory",
                          note_slug=body.note_slug, stage="grill")
    else:
        session = Session(topic=body.topic.strip(), goal=body.goal.strip(),
                          source_text=(body.source_text or "").strip() or None)
    contract.save(session)
    spawn(research(session))
    return session


@app.get("/api/sessions/{session_id}")
async def read(session_id: str) -> Session:
    return find(session_id)


@app.post("/api/sessions/{session_id}/hide")
async def hide(session_id: str) -> Session:
    session = find(session_id, "brief")
    contract.set_stage(session, "gap")
    spawn(end_gap(session))
    return session


@app.post("/api/sessions/{session_id}/skip-gap")
async def skip_gap(session_id: str) -> Session:
    session = find(session_id, "gap")
    contract.set_stage(session, "grill")
    return session


@app.post("/api/sessions/{session_id}/file")
async def file(session_id: str) -> Session:
    session = find(session_id, "repair", "filed")
    if session.stage == "filed":
        return session
    if not (session.result and session.result.final):
        raise ApiError(409, "not_final", "Finish or skip the open gaps first.")
    try:
        session.note_slug = await brain.file_note(session)
    except Exception:
        log.exception("filing failed in session %s", session.id)
        raise ApiError(502, "filing_failed", "The note could not be saved. Try again.", retryable=True) from None
    contract.set_stage(session, "filed")
    return session


@app.get("/api/notes/{slug}")
async def note(slug: str) -> dict:
    found = await brain.read_note(slug)
    if found is None:
        raise ApiError(404, "not_found", "That note does not exist.")
    return found


@app.get("/api/graph")
async def graph() -> dict:
    return await brain.graph()


def make_speech():
    return MockSpeech(float(os.getenv("VOICE_MOCK_SPEED", "1"))) if MOCK else SarvamSpeech()


@app.websocket("/api/sessions/{session_id}/voice")
async def voice(ws: WebSocket, session_id: str) -> None:
    await ws.accept()
    session = contract.get(session_id)
    if session is None:
        await ws.send_json({"type": "error", "code": "not_found", "message": "That session does not exist.",
                            "retryable": False})
        await ws.close(4004)
        return
    if not MOCK and not os.getenv("SARVAM_API_KEY"):
        await ws.send_json({"type": "error", "code": "not_configured", "retryable": False,
                            "message": "Voice is not set up. Add SARVAM_API_KEY, or run with VOICE_MOCK=1."})
        await ws.close(4001)
        return
    # One connection per session: a new tab or a reconnect replaces the old one.
    old = _voices.get(session_id)
    _voices[session_id] = ws
    if old is not None:
        try:
            await old.close(4009)
        except RuntimeError:  # already closed
            pass
    try:
        await Engine(ws, session, make_speech(), script if MOCK else real).run()
    finally:
        if _voices.get(session_id) is ws:
            del _voices[session_id]


if UI.is_dir():
    app.mount("/", StaticFiles(directory=UI, html=True))
