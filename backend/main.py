"""One FastAPI app: REST, the voice WebSocket and the built UI on one origin."""
import asyncio
import importlib.util
import io
import json
import logging
import os
import time
import zipfile
from collections import OrderedDict
from contextlib import aclosing
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI, Request, Response, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

load_dotenv(Path(__file__).resolve().parents[1] / ".env")  # real environment variables win

from backend import cloud, contract, failures, materials, stub_brain  # noqa: E402
from backend.brain import notes  # noqa: E402
from backend.contract import ErrorInfo, Material, Session, Settings  # noqa: E402
from backend.cloud import spawn  # noqa: E402
from backend.grill import real, script  # noqa: E402
from backend.voice.engine import Engine  # noqa: E402
from backend.voice.mock import MockSpeech, hum_wav  # noqa: E402
from backend.voice.sarvam import SarvamSpeech, narrate  # noqa: E402

log = logging.getLogger(__name__)
MOCK = os.getenv("VOICE_MOCK") == "1"
MOCK_SPEED = float(os.getenv("VOICE_MOCK_SPEED", "1"))
GAP_SECONDS = float(os.getenv("GAP_SECONDS", "10"))
UI = Path(__file__).resolve().parents[1] / "frontend" / "out"

if not MOCK and importlib.util.find_spec("backend.brain"):
    from backend import brain
else:
    brain = stub_brain

grill = script if MOCK else real

app = FastAPI(title="Feynman")


@app.middleware("http")  # added before CORS, so that `next dev` can read these answers too
async def unexpected(request: Request, call_next) -> Response:
    """Anything nobody caught. The details go to the log, never to the browser."""
    try:
        return await call_next(request)
    except Exception as error:
        log.exception("%s %s failed", request.method, request.url.path)
        return refuse(failures.explain(error, "server_error", "Something broke on our side. Try again.", slow=True), 500)


# Only for `next dev`. In production the UI and API share one origin.
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000"], allow_methods=["*"], allow_headers=["*"])

_voices: dict[str, WebSocket] = {}


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, retryable: bool = False) -> None:
        self.status, self.info = status, ErrorInfo(code=code, message=message, retryable=retryable)

    @classmethod
    def of(cls, cause: Exception, status: int, code: str, message: str) -> "ApiError":
        """For a service that failed. The code says why, if we can tell."""
        error = cls(status, code, message)
        error.info = failures.explain(cause, code, message)
        return error


def refuse(info: ErrorInfo, status: int) -> JSONResponse:
    """The one shape for every error. A known cause brings its own status."""
    status = failures.BLOCKING.get(info.code, (504 if info.code == "timeout" else status,))[0]
    headers = {"Retry-After": str(round(info.retry_after))} if info.retry_after else None
    return JSONResponse({"error": info.model_dump(exclude_none=True)}, status, headers)


@app.exception_handler(ApiError)
async def api_error(_, exc: ApiError) -> JSONResponse:
    return refuse(exc.info, exc.status)


@app.exception_handler(RequestValidationError)
async def invalid(_, exc: RequestValidationError) -> JSONResponse:
    info = ErrorInfo(code="invalid_request", message=exc.errors()[0]["msg"])
    return refuse(info, 422)


async def find(session_id: str, *stages: str) -> Session:
    session = await contract.sync(session_id)
    if session is None:
        raise ApiError(404, "not_found", "That session does not exist. It may have ended when the server restarted.")
    if stages and session.stage not in stages:
        raise ApiError(409, "wrong_stage", f"The session is in {session.stage}.")
    return session


DEFAULT_GOAL = "Explain it in plain words, with one everyday example"


class NewSession(BaseModel):
    topic: str | None = Field(default=None, max_length=200)
    goal: str | None = Field(default=None, max_length=500)
    note_slug: str | None = Field(default=None, max_length=200)
    source_text: str | None = Field(default=None, max_length=20000)
    material_ids: list[str] = Field(default=[], max_length=20)
    mode: Literal["talk", "test"] = "test"  # for a note: talk it through first, or go straight to the test
    settings: Settings = Field(default_factory=Settings)

    @model_validator(mode="after")
    def one_kind(self):
        if not self.note_slug and not (self.topic or "").strip():
            raise ValueError("Send a topic, or a note_slug")
        return self


TAKEN = 120  # seconds one server has for a piece of background work before another may start it again
DONE = 1e11


def carry_on(session: Session) -> None:
    """Start the background work this session needs next. Safe to call at any time.

    Every poll calls it, so a session goes on even if the server that was working on it has stopped.
    """
    if session.stage == "gap" and time.time() >= session.gap_ends:
        contract.set_stage(session, "grill")
    if session.error:
        return
    work = {}
    if session.rubric is None:
        work["prepare"] = prepare
    else:
        if session.quiz is None:
            work["cards"] = cards
        if session.visual is None:
            work["visual"] = brain.make_visual
        # The doc is written for the gaps the pretest finds, so it has to wait for the pretest.
        if session.stage == "research":
            work["doc"] = write_doc
    for name, run in work.items():
        if session.jobs.get(name, 0) < time.time():
            session.jobs = {**session.jobs, name: time.time() + TAKEN}
            contract.save(session)
            spawn(job(session, name, run))


async def job(session: Session, name: str, run) -> None:
    try:
        async with asyncio.timeout(TAKEN - 10):
            await run(session)
    except Exception as error:
        log.exception("%s failed in session %s", name, session.id)
        if name == "cards":  # the session works without cards, and without the visual
            session.quiz = []
        elif name != "visual":
            session.error = failures.explain(error, "research_failed", "The research stopped halfway. Try again.", slow=True)
    session.jobs = {**session.jobs, name: DONE}
    contract.save(session)
    carry_on(session)


async def prepare(session: Session) -> None:
    for material in session.materials:
        if not material.text and (found := await materials.get(material.id)):  # added through another server
            material.text = found.text
    await brain.prepare(session)


async def cards(session: Session) -> None:
    session.quiz = await grill.make_quiz(session)


async def write_doc(session: Session) -> None:
    await brain.write_doc(session)
    if session.stage == "research":
        contract.set_stage(session, "brief")


async def end_gap(session: Session) -> None:
    await asyncio.sleep(GAP_SECONDS)
    if session.stage == "gap":
        contract.set_stage(session, "grill")


async def stored(session: Session) -> Session:
    """Answer only after other servers can see the change."""
    await contract.sync(session.id)
    return session


@app.get("/api/health")
async def health() -> dict:
    return {"ok": True}


@app.post("/api/sessions")
async def create(body: NewSession) -> Session:
    added = [m for x in body.material_ids if (m := await materials.get(x))]
    if len(added) != len(body.material_ids):
        raise ApiError(410, "material_gone", "One of your files is no longer here. Remove it and add it again.")
    if body.note_slug:
        await cloud.pull_notes(notes.knowledge_dir())
        note = await brain.read_note(body.note_slug)
        if note is None:
            raise ApiError(404, "not_found", "That note does not exist.")
        session = Session(topic=note["frontmatter"]["title"], goal="Explain it again from memory",
                          note_slug=body.note_slug, stage="pretest" if body.mode == "talk" else "grill")
    else:
        session = Session(topic=body.topic.strip(), goal=(body.goal or "").strip() or DEFAULT_GOAL,
                          source_text=(body.source_text or "").strip() or None)
    session.materials, session.settings = added, body.settings
    contract.save(session)
    carry_on(session)
    return await stored(session)


@app.get("/api/sessions/{session_id}")
async def read(session_id: str) -> Session:
    session = await find(session_id)
    carry_on(session)
    return session


@app.post("/api/sessions/{session_id}/retry")
async def retry(session_id: str) -> Session:
    """Do the background work that failed once more."""
    session = await find(session_id)
    if session.error:
        session.error = None
        session.jobs = {name: until for name, until in session.jobs.items() if name not in ("prepare", "doc")}
        contract.save(session)
    carry_on(session)
    return await stored(session)


@app.post("/api/sessions/{session_id}/hide")
async def hide(session_id: str) -> Session:
    session = await find(session_id, "brief")
    session.gap_ends = time.time() + GAP_SECONDS
    contract.set_stage(session, "gap")
    spawn(end_gap(session))
    return await stored(session)


@app.post("/api/sessions/{session_id}/skip-gap")
async def skip_gap(session_id: str) -> Session:
    session = await find(session_id, "gap")
    contract.set_stage(session, "grill")
    return await stored(session)


@app.post("/api/sessions/{session_id}/file")
async def file(session_id: str) -> Session:
    session = await find(session_id, "repair", "filed")
    if session.stage == "filed":
        return session
    if not (session.result and session.result.final):
        raise ApiError(409, "not_final", "Finish or skip the open gaps first.")
    try:
        await cloud.pull_notes(notes.knowledge_dir())
        session.note_slug = await brain.file_note(session)
        await cloud.push_notes(notes.knowledge_dir())
    except Exception:
        log.exception("filing failed in session %s", session.id)
        raise ApiError(502, "filing_failed", "The note could not be saved. Try again.", retryable=True) from None
    contract.set_stage(session, "filed")
    return await stored(session)


@app.post("/api/sessions/{session_id}/save-doc")
async def save_doc(session_id: str) -> Session:
    """Keep the study doc as a note. The finished session replaces it later."""
    session = await find(session_id, "brief")
    if session.doc_saved:
        return session
    try:
        await cloud.pull_notes(notes.knowledge_dir())
        await brain.save_doc(session)
        await cloud.push_notes(notes.knowledge_dir())
    except Exception:
        log.exception("saving the doc failed in session %s", session.id)
        raise ApiError(502, "filing_failed", "The doc could not be saved. Try again.", retryable=True) from None
    session.doc_saved = True
    contract.save(session)
    return await stored(session)


@app.post("/api/materials")
async def add_file(file: UploadFile) -> Material:
    data = await file.read(materials.MAX_BYTES + 1)
    try:
        return await materials.read_file(file.filename or "file", data)
    except materials.Unreadable as error:
        if failures.blocks(error):
            raise ApiError.of(error, 422, "unreadable", str(error)) from None
        raise ApiError(422, "unreadable", str(error)) from None


class NewLink(BaseModel):
    url: str = Field(max_length=2000)


@app.post("/api/links")
async def add_link(body: NewLink) -> Material:
    try:
        return await materials.read_link(body.url)
    except materials.Unreadable as error:
        raise ApiError(422, "unreadable", str(error)) from None


class Speech(BaseModel):
    text: str = Field(min_length=1, max_length=2400)
    voice: Literal["calm", "warm", "bright", "steady"] = "calm"


_spoken: OrderedDict[tuple[str, str], bytes] = OrderedDict()  # so a replay costs nothing


@app.post("/api/speech")
async def speech(body: Speech) -> Response:
    """Read a passage aloud, as one WAV."""
    key = (body.voice, body.text)
    if key not in _spoken:
        if MOCK:
            _spoken[key] = hum_wav(body.text, MOCK_SPEED)
        elif not os.getenv("SARVAM_API_KEY"):
            raise ApiError(503, "not_configured", "Voice is not set up. Add SARVAM_API_KEY.")
        else:
            try:
                _spoken[key] = await narrate(body.text, body.voice)
            except Exception as error:
                log.warning("narration failed: %s", type(error).__name__)
                raise ApiError.of(error, 502, "voice_failed", "The voice did not answer. Try again.") from None
        while len(_spoken) > 64:
            _spoken.popitem(last=False)
    _spoken.move_to_end(key)
    return Response(_spoken[key], media_type="audio/wav")


def on_this_machine(request: Request) -> bool:
    """Only the person running the app may move the folder, never a visitor to a deployed one."""
    local = ("127.0.0.1", "::1", "localhost", "testclient", "testserver")
    return bool(request.client) and request.client.host in local and request.url.hostname in local \
        and "x-forwarded-for" not in request.headers


def folder(request: Request) -> dict:
    if cloud.ON:
        return {"path": "Kept with this site", "editable": False}
    return {"path": notes.shown_dir(), "editable": on_this_machine(request)}


@app.get("/api/knowledge")
async def knowledge(request: Request) -> dict:
    return folder(request)


class NewFolder(BaseModel):
    path: str = Field(max_length=500)


@app.put("/api/knowledge")
async def move_knowledge(body: NewFolder, request: Request) -> dict:
    if not on_this_machine(request):
        raise ApiError(403, "not_allowed", "The folder can only be changed on the computer that runs Feynman.")
    try:
        notes.set_knowledge_dir(body.path)
    except ValueError as error:
        raise ApiError(422, "bad_folder", str(error)) from None
    return folder(request)


@app.get("/api/knowledge.zip")
async def export() -> Response:
    await cloud.pull_notes(notes.knowledge_dir())
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, text in await brain.export():
            archive.writestr(f"knowledge/{name}", text)
    return Response(out.getvalue(), media_type="application/zip",
                    headers={"Content-Disposition": 'attachment; filename="feynman-knowledge.zip"'})


@app.get("/api/notes/{slug}")
async def note(slug: str) -> dict:
    await cloud.pull_notes(notes.knowledge_dir())
    found = await brain.read_note(slug)
    if found is None:
        raise ApiError(404, "not_found", "That note does not exist.")
    return found


@app.get("/api/graph")
async def graph() -> dict:
    await cloud.pull_notes(notes.knowledge_dir())
    return await brain.graph()


def make_speech(settings: Settings | None = None):
    if MOCK:
        return MockSpeech(MOCK_SPEED)
    settings = settings or Settings()
    return SarvamSpeech(settings.voice, settings.pace)


@app.websocket("/api/dictate")
async def dictate(ws: WebSocket) -> None:
    """Turn speech into text before there is a session. Audio in, transcript messages out, then it closes."""
    await ws.accept()
    if not MOCK and not os.getenv("SARVAM_API_KEY"):
        await ws.send_json({"type": "error", "code": "not_configured", "message": "Voice is not set up. Add SARVAM_API_KEY."})
        await ws.close(4001)
        return
    audio: asyncio.Queue[bytes] = asyncio.Queue(maxsize=100)
    done, provider = asyncio.Event(), make_speech()

    async def read() -> None:
        while True:
            message = await ws.receive()
            if message["type"] == "websocket.disconnect":
                return
            data = message.get("bytes")
            if data is None:
                try:
                    if json.loads(message.get("text") or "").get("type") == "done":
                        done.set()
                except (ValueError, AttributeError):
                    pass
            elif len(data) <= 16000 and not audio.full():
                audio.put_nowait(data)

    async def write() -> None:
        try:
            async with aclosing(provider.listen("topic", audio, done)) as heard:
                async for kind, text in heard:
                    final = kind in ("pause", "end")
                    if final or kind == "words":
                        await ws.send_json({"type": "transcript", "text": text, "final": final})
                    if final:
                        break
        except (WebSocketDisconnect, RuntimeError):
            return
        except Exception as error:
            log.exception("dictation failed")
            info = failures.explain(error, "voice_failed", "The voice connection failed. Try again, or type it.")
            await ws.send_json({"type": "error", **info.model_dump(exclude_none=True)})
        await ws.close(1000)

    tasks = [asyncio.create_task(read()), asyncio.create_task(write())]
    try:
        await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await provider.close()


@app.websocket("/api/sessions/{session_id}/voice")
async def voice(ws: WebSocket, session_id: str) -> None:
    await ws.accept()
    session = await contract.sync(session_id)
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
    session.voice = time.time()  # an engine on another server sees this and closes
    contract.save(session)
    old = _voices.get(session_id)
    _voices[session_id] = ws
    if old is not None:
        try:
            await old.close(4009)
        except RuntimeError:  # already closed
            pass
    off = contract.on_stage(session_id, lambda _: carry_on(session))
    try:
        await Engine(ws, session, make_speech(session.settings), grill, cloud.VOICE_SECONDS if cloud.ON else None).run()
    finally:
        off()
        if _voices.get(session_id) is ws:
            del _voices[session_id]
        await contract.sync(session_id)


@app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
async def no_such_path(path: str) -> None:
    raise ApiError(404, "not_found", "There is nothing at this address.")


if UI.is_dir():
    app.mount("/", StaticFiles(directory=UI, html=True))
