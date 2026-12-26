"""Runs one voice session over the browser WebSocket. See docs/CONTRACT.md section 4.

The speech provider is MockSpeech or SarvamSpeech:
    speak(text) -> async iterator of 24 kHz PCM chunks
    listen(phase, audio, done) -> async iterator of (text, final)
    close()
"""
import asyncio
import json
import logging
import time
from collections.abc import Awaitable, Callable
from contextlib import aclosing

from fastapi import WebSocket, WebSocketDisconnect
from fastapi.websockets import WebSocketState

from backend.contract import Gap, Line, Session, Turn, on_stage, save, set_stage, wait_for

log = logging.getLogger(__name__)

OUT_BYTES_PER_SECOND = 24000 * 2
MAX_FRAME = 16000  # 500 ms of 16 kHz PCM, the most Sarvam accepts
STAGE_FOR = {"pretest": "pretest", "recall": "grill", "repair": "repair"}
PHASE_FOR = {stage: phase for phase, stage in STAGE_FOR.items()}


class Skipped(Exception):
    pass


class Ended(Exception):
    pass


# What Feynman says at the end. Honest, with no praise that was not earned.
CLOSING = {
    "mastered": ("mastered", "You can explain this now. It is yours."),
    "shaky": ("probing", "You are close. The gaps are in your note, and we will come back to them."),
    "learning": ("probing", "You do not own this one yet. Read your note, then explain it to me again."),
}


class Engine:
    def __init__(self, ws: WebSocket, session: Session, speech, grill) -> None:
        self.ws, self.session, self.speech, self.grill = ws, session, speech, grill
        self.turn = 0
        self.listening = False
        self.audio: asyncio.Queue[bytes] = asyncio.Queue(maxsize=100)
        self.starts: asyncio.Queue[str] = asyncio.Queue()
        self.stages: asyncio.Queue[str] = asyncio.Queue()
        self.flags = {n: asyncio.Event() for n in ("done", "interrupt", "played", "retry", "skip", "end")}
        self.heard_at = 0.0  # when the learner's words were final

    # ---------- plumbing ----------

    async def send(self, type_: str, **fields) -> None:
        await self.ws.send_text(json.dumps({"type": type_, **fields}))

    async def run(self) -> None:
        off = on_stage(self.session.id, self.stages.put_nowait)
        await self.send("ready", stage=self.session.stage, phase=PHASE_FOR.get(self.session.stage))
        tasks = [asyncio.create_task(c) for c in (self._read(), self._phases(), self._send_stages())]
        try:
            finished, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in finished:
                task.result()
        except WebSocketDisconnect:
            pass
        except RuntimeError:  # Starlette raises this when sending on a closed socket
            if self.ws.application_state is WebSocketState.CONNECTED \
                    and self.ws.client_state is WebSocketState.CONNECTED:
                raise
        finally:
            off()
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await self.speech.close()

    async def _send_stages(self) -> None:
        while True:
            await self.send("stage", stage=await self.stages.get())

    async def _read(self) -> None:
        while True:
            message = await self.ws.receive()
            if message["type"] == "websocket.disconnect":
                return
            data = message.get("bytes")
            if data is not None:
                if self.listening and len(data) <= MAX_FRAME and not self.audio.full():
                    self.audio.put_nowait(data)
                continue
            try:
                event = json.loads(message.get("text") or "")
                kind = event["type"]
            except (ValueError, KeyError, TypeError):
                await self.send("error", code="bad_message", message="Expected JSON with a type.", retryable=False)
                continue
            if kind == "start":
                self.starts.put_nowait(event.get("phase"))
            elif kind in ("interrupt", "playback.done"):
                if event.get("turn") == self.turn:  # ignore late messages about older turns
                    self.flags["interrupt" if kind == "interrupt" else "played"].set()
            elif kind in ("done", "retry", "skip", "end"):
                self.flags[kind].set()

    async def _race(self, work: Awaitable, **raises: type[Exception]):
        """Run work, but stop and raise as soon as one of the named flags is set."""
        task = asyncio.ensure_future(work)
        waits = {asyncio.create_task(self.flags[name].wait()): exc for name, exc in raises.items()}
        try:
            await asyncio.wait([task, *waits], return_when=asyncio.FIRST_COMPLETED)
            for wait, exc in waits.items():
                if wait.done():
                    raise exc
            return await task
        finally:
            for t in (task, *waits):
                t.cancel()
            await asyncio.gather(task, *waits, return_exceptions=True)

    async def _attempt(self, work: Callable[[], Awaitable], code: str, message: str):
        """Run work. If it fails, show the error and wait for Retry."""
        while True:
            try:
                return await work()
            except (Skipped, Ended, WebSocketDisconnect):
                raise
            except Exception:
                log.exception("%s in session %s", code, self.session.id)
                self.listening = False
                self.flags["retry"].clear()
                await self.send("avatar", state="idle")
                await self.send("error", code=code, message=message, retryable=True)
                await self._race(self.flags["retry"].wait(), skip=Skipped, end=Ended)

    # ---------- one turn ----------

    async def say(self, turn: Turn) -> None:
        self.turn += 1
        number, sent = self.turn, 0
        self.flags["interrupt"].clear()
        self.flags["played"].clear()
        thought = time.monotonic()
        await self.send("avatar", state=turn.avatar)
        if turn.jargon:
            await self.send("jargon", phrase=turn.jargon)
        await self.send("speech.start", turn=number, kind=turn.kind)
        await self.send("speech.text", turn=number, text=turn.text)

        async def stream() -> None:
            nonlocal sent
            async with aclosing(self.speech.speak(turn.text)) as chunks:
                async for chunk in chunks:
                    if not sent and self.heard_at:
                        now = time.monotonic()
                        await self.send(
                            "metrics", turn=number, stt_ms=self.stt_ms,
                            llm_first_token_ms=round((thought - self.heard_at) * 1000),
                            tts_first_audio_ms=round((now - thought) * 1000),
                            total_ms=self.stt_ms + round((now - self.heard_at) * 1000))
                        self.heard_at = 0.0
                    await self.ws.send_bytes(chunk)
                    sent += len(chunk)

        interrupted = False
        try:
            await self._race(stream(), interrupt=InterruptedError)
        except InterruptedError:
            interrupted = True
        await self.send("speech.end", turn=number, interrupted=interrupted)
        if not interrupted:
            # Half-duplex: wait for the browser to finish playing, or to interrupt.
            try:
                await asyncio.wait_for(
                    self._race(self.flags["played"].wait(), interrupt=InterruptedError),
                    sent / OUT_BYTES_PER_SECOND + 5)
            except (InterruptedError, asyncio.TimeoutError):
                pass

    async def hear(self, phase: str) -> str:
        while not self.audio.empty():
            self.audio.get_nowait()
        self.flags["done"].clear()
        await self.send("avatar", state="listening")
        self.listening = True
        text, last = "", time.monotonic()
        try:
            async with aclosing(self.speech.listen(phase, self.audio, self.flags["done"])) as words:
                async for text, final in words:
                    await self.send("transcript", text=text, final=final)
                    now = time.monotonic()
                    if final:
                        self.stt_ms = round((now - last) * 1000)
                        self.heard_at = now
                        break
                    last = now
        finally:
            self.listening = False
        await self.send("avatar", state="thinking")
        return text

    async def ask(self, turn: Turn, phase: str) -> str:
        """Say something, hear the answer, and store both."""
        async def once() -> str:
            await self.say(turn)
            return await self.hear(phase)

        answer = await self._attempt(once, "voice_failed", "The voice connection failed. Try that again.")
        self.session.transcript += [Line(role="feynman", phase=phase, text=turn.text),
                                    Line(role="learner", phase=phase, text=answer)]
        save(self.session)
        return answer

    stt_ms = 0

    # ---------- phases ----------

    async def _phases(self) -> None:
        while True:
            phase = await self.starts.get()
            if phase not in STAGE_FOR or STAGE_FOR[phase] != self.session.stage:
                await self.send("error", code="wrong_stage", retryable=False,
                                message=f"Cannot start {phase} while the session is in {self.session.stage}.")
                continue
            for flag in self.flags.values():
                flag.clear()
            self.heard_at = 0.0
            await getattr(self, f"_{phase}")()

    async def _pretest(self) -> None:
        session = self.session
        try:
            async def question() -> str:
                if not await wait_for(lambda: bool(session.pretest.question), 15):
                    raise TimeoutError("no pretest question")
                return session.pretest.question

            async def run() -> None:
                text = await self._attempt(question, "research_failed", "The first question is not ready. Try again.")
                session.pretest.answer = await self.ask(Turn(text=text, kind="question"), "pretest")

            await self._race(run(), skip=Skipped, end=Ended)
        except (Skipped, Ended):
            pass
        if session.stage == "pretest":
            set_stage(session, "brief" if session.brief and session.brief.markdown else "research")

    async def _recall(self) -> None:
        session = self.session

        async def run() -> None:
            async def rubric() -> None:
                if not await wait_for(lambda: session.rubric is not None, 20):
                    raise TimeoutError("no rubric")

            await self._attempt(rubric, "research_failed", "The notes for this topic are not ready. Try again.")
            # After a reconnect, carry on from the probes.
            if not any(line.phase == "recall" for line in session.transcript):
                await self.ask(self.grill.OPENER, "recall")
            while turn := await self._attempt(
                    lambda: self.grill.next_turn(session), "llm_failed", "Feynman lost the thread. Try again."):
                await self.ask(turn, "probe")

        try:
            await self._race(run(), end=Ended)
        except (Ended, Skipped):
            pass
        await self._grade()
        set_stage(session, "repair")

    async def _repair(self) -> None:
        session = self.session
        if session.result is None:
            await self._grade()
        try:
            for gap in session.result.gaps:
                if gap.status == "open":
                    await self._race(self._repair_one(gap), end=Ended)
        except Ended:
            for gap in session.result.gaps:
                if gap.status == "open":
                    gap.status = "skipped"
        await self._grade()
        avatar, text = CLOSING[session.result.mastery]
        closing = Turn(kind="close", avatar=avatar, text=text)
        try:
            await self.say(closing)
        except Exception:  # the result is already sent, so a lost goodbye is fine
            log.exception("closing line failed in session %s", session.id)
        await self.send("avatar", state="idle")

    async def _repair_one(self, gap: Gap) -> None:
        self.flags["skip"].clear()
        await self.send("gap", gap=gap.model_dump())
        try:
            fixed, turn = False, Turn(text=gap.prompt, kind="question")
            for last_try in (False, True):
                answer = await self._race(self.ask(turn, "repair"), skip=Skipped)
                fixed, turn = await self._attempt(
                    lambda: self.grill.check_repair(self.session, gap, answer, last_try),
                    "llm_failed", "Feynman lost the thread. Try again.")
                if turn is None:
                    break
            gap.status = "repaired" if fixed else "skipped"
        except Skipped:
            gap.status = "skipped"
        await self.send("gap", gap=gap.model_dump())

    async def _grade(self) -> None:
        self.flags["skip"].clear()
        self.flags["end"].clear()
        await self.send("avatar", state="thinking")
        while True:
            try:
                self.session.result = await self._attempt(
                    lambda: self.grill.grade(self.session), "grading_failed", "Grading failed. Try again.")
                break
            except (Skipped, Ended):  # grading cannot be skipped
                self.flags["skip"].clear()
                self.flags["end"].clear()
        save(self.session)
        await self.send("result", result=self.session.result.model_dump())
