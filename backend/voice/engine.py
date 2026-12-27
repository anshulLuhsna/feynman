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

from backend.contract import Gap, Line, Question, Session, Turn, on_stage, save, set_stage, wait_for
from backend.grill import quiz, scoring

log = logging.getLogger(__name__)

OUT_BYTES_PER_SECOND = 24000 * 2
MAX_FRAME = 16000  # 500 ms of 16 kHz PCM, the most Sarvam accepts
MAX_TYPED = 4000
VISUAL_SECONDS = 120  # the longest we wait for the visual to finish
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


STUDY = "Thanks, that tells me where to start. I will look into the gaps and write you a short study doc."
GAPS = "Good. A couple of gaps to close, then we are done."


class Engine:
    def __init__(self, ws: WebSocket, session: Session, speech, grill) -> None:
        self.ws, self.session, self.speech, self.grill = ws, session, speech, grill
        self.turn = 0
        self.listening = False
        self.audio: asyncio.Queue[bytes] = asyncio.Queue(maxsize=100)
        self.starts: asyncio.Queue[str] = asyncio.Queue()
        self.stages: asyncio.Queue[str] = asyncio.Queue()
        self.flags = {n: asyncio.Event() for n in ("done", "interrupt", "played", "retry", "skip", "end", "seen")}
        self.typed: asyncio.Queue[dict] = asyncio.Queue()
        self.picked: list[int] | None = None  # options tapped on a question card
        self.mic_on = True  # the browser turns this off to type, or to play a doc or a visual
        self.mic_changed = asyncio.Event()
        self.heard_at = 0.0  # when the learner's words were final

    # ---------- plumbing ----------

    async def send(self, type_: str, **fields) -> None:
        await self.ws.send_text(json.dumps({"type": type_, **fields}))

    async def run(self) -> None:
        off = on_stage(self.session.id, self.stages.put_nowait)
        await self.send("ready", stage=self.session.stage, phase=PHASE_FOR.get(self.session.stage),
                        lines=[x.model_dump() for x in self.session.transcript])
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
            elif kind == "answer":
                self._take_answer(event)
            elif kind == "visual.done":
                self.flags["seen"].set()
            elif kind == "mic":
                self.mic_on = bool(event.get("on"))
                self.mic_changed.set()
            elif kind in ("done", "retry", "skip", "end"):
                self.flags[kind].set()

    def _take_answer(self, event: dict) -> None:
        """A typed or tapped answer. It also cuts Feynman off, since the learner has moved on."""
        text, choices = event.get("text"), event.get("choices")
        text = text.strip()[:MAX_TYPED] if isinstance(text, str) else ""
        choices = [c for c in choices if isinstance(c, int)][:4] if isinstance(choices, list) else None
        if text or choices:
            self.typed.put_nowait({"text": text, "choices": choices})
            self.flags["interrupt"].set()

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
        await self.send("speech.end", turn=number, interrupted=interrupted,
                        seconds=round(sent / OUT_BYTES_PER_SECOND, 1))
        if not interrupted:
            # Half-duplex: wait for the browser to finish playing, or to interrupt.
            try:
                await asyncio.wait_for(
                    self._race(self.flags["played"].wait(), interrupt=InterruptedError),
                    sent / OUT_BYTES_PER_SECOND + 5)
            except (InterruptedError, asyncio.TimeoutError):
                pass

    async def _transcribe(self, phase: str) -> str:
        """Listen until the learner stops talking."""
        while not self.audio.empty():
            self.audio.get_nowait()
        self.listening = True
        text, last, began = "", time.monotonic(), 0.0
        try:
            async with aclosing(self.speech.listen(phase, self.audio, self.flags["done"])) as words:
                async for text, final in words:
                    now = time.monotonic()
                    began = began or now
                    if final and not text and not self.flags["done"].is_set():
                        return ""  # nobody spoke for a long time, so nothing was answered yet
                    await self.send("transcript", text=text, final=final, seconds=round(now - began, 1))
                    if final:
                        self.stt_ms = round((now - last) * 1000)
                        self.heard_at = now
                        break
                    last = now
        finally:
            self.listening = False
        return text

    async def hear(self, phase: str) -> str:
        """The learner's answer, spoken, typed or tapped. Tapped options land in self.picked."""
        self.flags["done"].clear()
        self.picked = None
        await self.send("avatar", state="listening")
        while True:
            self.mic_changed.clear()
            typed = asyncio.create_task(self.typed.get())
            changed = asyncio.create_task(self.mic_changed.wait())
            spoken = asyncio.create_task(self._transcribe(phase)) if self.mic_on else None
            tasks = [t for t in (typed, spoken, changed) if t]
            try:
                await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                if typed.done():
                    answer = typed.result()
                    self.picked, text = answer["choices"], answer["text"]
                    self.stt_ms, self.heard_at = 0, time.monotonic()
                    if text:
                        await self.send("transcript", text=text, final=True, seconds=0, typed=True)
                    break
                if spoken and spoken.done():
                    text = spoken.result()
                    if text or self.flags["done"].is_set():
                        break
                    self.mic_on = False  # stop paying for silence until they tap the mic again
                    await self.send("mic", on=False)
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
        await self.send("avatar", state="thinking")
        return text

    async def ask(self, turn: Turn, phase: str) -> str:
        """Say something, hear the answer, and store both."""
        async def once() -> str:
            while not self.typed.empty():
                self.typed.get_nowait()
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

            async def assess() -> Turn | None:
                point, turn = await self.grill.starting_point(session)
                session.starting_point = point
                save(session)
                await self.send("starting_point", **point.model_dump())
                return turn

            async def run() -> None:
                if any(line.phase == "pretest" for line in session.transcript):  # carry on after a reconnect
                    turn = await self._attempt(assess, "llm_failed", "Feynman lost the thread. Try again.")
                else:
                    text = await self._attempt(question, "research_failed", "The first question is not ready. Try again.")
                    turn = Turn(text=text, kind="question")
                while turn:
                    answer = await self.ask(turn, "pretest")
                    session.pretest.answer = session.pretest.answer or answer
                    turn = await self._attempt(assess, "llm_failed", "Feynman lost the thread. Try again.")
                await self._goodbye(Turn(kind="close", avatar="thinking", text=STUDY))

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
            # session.step survives a reconnect, so the test carries on where it stopped.
            while session.step < len(scoring.PLAN):
                if not await self._step(scoring.PLAN[session.step]):
                    session.dropped += 1
                session.step += 1
                save(session)
            await self.send("progress", **scoring.progress(session))

        try:
            await self._race(run(), end=Ended)
        except (Ended, Skipped):
            pass
        await self._grade()
        set_stage(session, "repair")

    async def _step(self, kind: str) -> bool:
        """One step of the test. False if it was not needed."""
        session = self.session
        if kind in ("recall", "probe"):
            turn = self.grill.OPENER if kind == "recall" else await self._attempt(
                lambda: self.grill.next_turn(session), "llm_failed", "Feynman lost the thread. Try again.")
            if turn is None:
                return False
            await self.send("progress", **scoring.progress(session))
            await self.ask(turn, kind)
            return True
        await wait_for(lambda: session.quiz is not None, 20)
        question = next((q for q in session.quiz or [] if q.kind == kind), None)
        if question is None:
            return False
        await self._card(question)
        return True

    async def _card(self, question: Question) -> None:
        session, place = self.session, scoring.progress(self.session)
        await self.send("progress", **place)
        await self.send("question", question=question.public(), n=place["n"], of=place["of"])
        turn, phase = Turn(text=question.prompt, kind="question"), "explain" if question.kind == "explain" else "quiz"
        answer = await self.ask(turn, phase)
        if question.kind == "explain":
            chosen = []
            value, headline, feedback = await self._attempt(
                lambda: self.grill.judge_explanation(session, question, answer),
                "llm_failed", "Feynman lost the thread. Try again.")
        else:
            chosen = self.picked or quiz.pick(question, answer)
            if not chosen:
                again = "Say true or false, or tap one." if question.kind == "tf" else "Which letter is that? Say it, or tap one."
                answer = await self.ask(Turn(text=again, kind="probe"), phase)
                chosen = self.picked or quiz.pick(question, answer)
            value, headline, feedback = quiz.mark(question, chosen)
        session.marks[question.id] = value
        await self.send("graded", id=question.id, chosen=chosen, correct=question.correct, ok=value == 1,
                        headline=headline, feedback=feedback)
        await self.send("progress", **scoring.progress(session))
        await self._goodbye(Turn(text=f"{headline}. {feedback}", kind="praise" if value == 1 else "probe",
                                 avatar="impressed" if value == 1 else "probing"))
        if value < 1 and session.visual and not session.visual_shown:
            session.visual_shown = True
            self.flags["seen"].clear()
            await self.send("visual")
            # The browser narrates it, and the next question waits until that is over.
            try:
                await asyncio.wait_for(self.flags["seen"].wait(), VISUAL_SECONDS)
            except asyncio.TimeoutError:
                pass

    async def _goodbye(self, turn: Turn) -> None:
        """Say something that needs no answer. If the voice fails, the caption is enough."""
        try:
            await self.say(turn)
        except (WebSocketDisconnect, RuntimeError):
            raise
        except Exception:
            log.exception("a closing line failed in session %s", self.session.id)

    async def _repair(self) -> None:
        session = self.session
        if session.result is None:
            await self._grade()
        try:
            if any(gap.status == "open" for gap in session.result.gaps):
                try:
                    await self._race(self._goodbye(Turn(text=GAPS)), skip=Skipped, end=Ended)
                except Skipped:
                    pass
            for gap in session.result.gaps:
                if gap.status == "open":
                    await self._race(self._repair_one(gap), end=Ended)
        except Ended:
            for gap in session.result.gaps:
                if gap.status == "open":
                    gap.status = "skipped"
        await self._grade()
        avatar, text = CLOSING[session.result.mastery]
        await self._goodbye(Turn(kind="close", avatar=avatar, text=text))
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
        self.session.result.minutes = max(1, round((time.time() - self.session.created_at) / 60))
        save(self.session)
        await self.send("result", result=self.session.result.model_dump())
