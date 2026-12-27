"""Runs one voice session over the browser WebSocket. See docs/CONTRACT.md section 4.

The speech provider is MockSpeech or SarvamSpeech:
    speak(text) -> async iterator of 24 kHz PCM chunks
    listen(phase, audio, done) -> async iterator of turns.Heard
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

from backend import cloud, failures
from backend.contract import Gap, Held, Line, Question, Session, Turn, on_stage, save, set_stage, sync, wait_for
from backend.grill import quiz, scoring
from backend.voice.prism import Prism
from backend.voice.turns import Ear

log = logging.getLogger(__name__)

OUT_BYTES_PER_SECOND = 24000 * 2
MAX_FRAME = 16000  # 500 ms of 16 kHz PCM, the most Sarvam accepts
MAX_TYPED = 4000
THINK_SECONDS = 45  # the longest a learner waits for a reply before we say so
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
GO_ON = "Go on, I am listening."  # after a long silence in the middle of a thought
MAX_NUDGES = 2  # in one answer
NOTHING_MORE = 6  # seconds of silence after "Go on" that mean the answer was finished
SYNC_SECONDS = 1.5  # how often an open voice connection looks for changes made by other servers
# On Vercel a connection can only last a few minutes. Before that we close it and the browser opens a new one.
MOVED = 4010
NO_NEW_QUESTION = 120  # with fewer seconds left than this, move before the next question
QUIET_MOMENT = 45  # with fewer than this, move as soon as the learner pauses


class Engine:
    def __init__(self, ws: WebSocket, session: Session, speech, grill, seconds: float | None = None) -> None:
        self.ws, self.session, self.speech, self.grill = ws, session, speech, grill
        self.voice = session.voice  # changes when another connection takes over
        self.ends = time.monotonic() + seconds if seconds else None
        self.moving = asyncio.Event()
        self.asked: tuple[str, Turn] | None = None  # the question being answered now
        self.turn = 0
        self.ear: Ear | None = None  # open while the learner may speak
        self.prism = Prism()
        self.answer = ""  # the learner's last answer
        self.said: list[str] = []  # what they said before Feynman's "Go on"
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
        work = [self._read(), self._phases(), self._send_stages()]
        work += [self._share()] if cloud.ON else []
        work += [self._move()] if self.ends else []
        tasks = [asyncio.create_task(c) for c in work]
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
            await self._stop_listening()
            await self.prism.close()
            await self.speech.close()

    async def _send_stages(self) -> None:
        while True:
            await self.send("stage", stage=await self.stages.get())

    async def _share(self) -> None:
        """See what other servers did to this session, such as a button press or a finished doc."""
        while True:
            await asyncio.sleep(SYNC_SECONDS)
            await sync(self.session.id)
            if self.session.voice > self.voice:
                await self.ws.close(4009)
                return

    async def _move(self) -> None:
        """Close before the time runs out, at a quiet moment. The new connection goes on from session.held."""
        while (left := self.ends - time.monotonic()) > 0 and not self.moving.is_set():
            if left < QUIET_MOMENT and self.asked and not (self.ear and self.ear.speaking):
                break
            await asyncio.sleep(0.1)
        if self.asked:
            phase, turn = self.asked
            words = self.ear.text if self.ear else ""
            if words:  # the browser keeps a final line, and starts a new one after it
                await self.send("transcript", text=words, final=True, seconds=0)
            self.session.held = Held(phase=phase, turn=turn, said=" ".join(x for x in (*self.said, words) if x) or " ")
        save(self.session)
        await sync(self.session.id)
        await self.ws.close(MOVED)

    async def _read(self) -> None:
        while True:
            message = await self.ws.receive()
            if message["type"] == "websocket.disconnect":
                return
            data = message.get("bytes")
            if data is not None:
                if self.ear and len(data) <= MAX_FRAME and not self.audio.full():
                    self.audio.put_nowait(data)
                    self.ear.feed(data)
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
        stopped = False
        try:
            await asyncio.wait([task, *waits], return_when=asyncio.FIRST_COMPLETED)
            for wait, exc in waits.items():
                if wait.done():
                    stopped = True
                    raise exc
            return await task
        finally:
            for t in (task, *waits):
                t.cancel()
            await asyncio.gather(task, *waits, return_exceptions=True)
            if stopped:
                await self._stop_listening()

    async def _attempt(self, work: Callable[[], Awaitable], code: str, message: str,
                       typed: Callable[[str], str] | None = None):
        """Run work. If it fails, show the error and wait for Retry.

        With `typed`, a typed answer also goes on, so that a broken voice does not end the session.
        """
        while True:
            try:
                return await work()
            except (Skipped, Ended, WebSocketDisconnect):
                raise
            except Exception as error:
                log.exception("%s in session %s", code, self.session.id)
                info = failures.explain(error, code, message, slow=typed is None)
                await self._stop_listening()
                self.flags["retry"].clear()
                await self.send("avatar", state="idle")
                await self.send("error", **info.model_dump(exclude_none=True))
                answer = await self._race(self._go_on(typed is not None), skip=Skipped, end=Ended)
                if answer:
                    text = await self._take_typed(answer)
                    await self.send("avatar", state="thinking")
                    return typed(text)

    async def _go_on(self, or_typed: bool) -> dict | None:
        """Wait for Retry, or for a typed answer."""
        waits = [asyncio.create_task(self.flags["retry"].wait())]
        if or_typed:
            waits.append(asyncio.create_task(self.typed.get()))
        try:
            await asyncio.wait(waits, return_when=asyncio.FIRST_COMPLETED)
            return waits[1].result() if or_typed and waits[1].done() else None
        finally:
            for task in waits:
                task.cancel()
            await asyncio.gather(*waits, return_exceptions=True)

    async def _take_typed(self, answer: dict) -> str:
        self.picked, text = answer["choices"], answer["text"]
        self.stt_ms, self.quiet_ms, self.heard_at = 0, 0, time.monotonic()
        if text:
            await self.send("transcript", text=text, final=True, seconds=0, typed=True)
        return text

    # ---------- one turn ----------

    async def say(self, turn: Turn) -> None:
        await self._stop_listening()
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
                            "metrics", turn=number, quiet_ms=self.quiet_ms, stt_ms=self.stt_ms,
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
        except (WebSocketDisconnect, RuntimeError):
            raise
        except Exception:  # the browser must not go on waiting for sound
            await self.send("speech.end", turn=number, interrupted=True, seconds=0)
            raise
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

    async def _listen(self, phase: str, question: str) -> Ear:
        await self._stop_listening()
        while not self.audio.empty():
            self.audio.get_nowait()
        self.ear = Ear(self.speech.listen(phase, self.audio, self.flags["done"]), self.prism, phase, question,
                       self.flags["done"])
        return self.ear

    async def _stop_listening(self) -> None:
        ear, self.ear = self.ear, None
        if ear:
            await ear.close()

    async def _spoken(self, phase: str, question: str, resumed: bool) -> tuple[str, str]:
        """How the learner's speech ended, and the words. The ear stays open if they are done."""
        ear = self.ear if resumed else await self._listen(phase, question)
        began = 0.0
        extra = {"resumed": True} if resumed else {}

        async def show(text: str, final: bool = False) -> None:
            nonlocal began
            began = began or time.monotonic()
            await self.send("transcript", text=text, final=final, seconds=round(time.monotonic() - began, 1), **extra)

        # After "Go on", a learner who stays quiet has nothing to add.
        result = await ear.answer(show, give_up=NOTHING_MORE if self.said else None)
        if result != "silent":
            await show(ear.text, final=True)
        self.stt_ms, self.quiet_ms, self.heard_at = ear.stt_ms, round(ear.quiet * 1000), time.monotonic()
        return result, ear.text

    async def hear(self, phase: str, question: str = "", resumed: bool = False, said: str = "") -> str:
        """The learner's answer, spoken, typed or tapped. Tapped options land in self.picked.

        With resumed=True they went on after we thought they were done, so the same answer continues.
        `said` is what they said before the connection moved.
        """
        if not resumed:
            self.flags["done"].clear()
            self.picked, self.said = None, [said] if said else []
        await self.send("avatar", state="listening")
        while True:
            self.mic_changed.clear()
            typed = asyncio.create_task(self.typed.get())
            changed = asyncio.create_task(self.mic_changed.wait())
            spoken = asyncio.create_task(self._spoken(phase, question, resumed)) if self.mic_on or resumed else None
            tasks = [t for t in (typed, spoken, changed) if t]
            keep, nudge = False, False
            try:
                await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                if resumed and not spoken.done():
                    self.said = [self.answer]  # keep what they had said before they typed or closed the mic
                if typed.done():
                    text = await self._take_typed(typed.result())
                    break
                if spoken and spoken.done():
                    result, text = spoken.result()
                    if result == "stuck" and phase != "quiz" and len(self.said) < MAX_NUDGES:
                        self.said.append(text)
                        nudge = True
                    elif text or self.said or self.flags["done"].is_set():
                        keep = True
                        break
                    else:
                        self.mic_on = False  # stop paying for silence until they tap the mic again
                        await self.send("mic", on=False)
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
                if not keep:
                    await self._stop_listening()
            resumed = False
            if nudge:
                self.heard_at = 0.0
                await self.say(Turn(text=GO_ON, kind="go_on", avatar="listening"))
                await self.send("avatar", state="listening")
        await self.send("avatar", state="thinking")
        return " ".join(part for part in (*self.said, text) if part)

    async def ask(self, turn: Turn, phase: str) -> str:
        """Say something, hear the answer, and store both."""
        held, self.session.held = self.session.held, None
        said = ""  # not empty if this question was asked before the connection moved
        if held and held.phase == phase:
            turn, said = held.turn, held.said
        elif self.ends and self.ends - time.monotonic() < NO_NEW_QUESTION:
            self.session.held = Held(phase=phase, turn=turn)
            self.moving.set()
            await asyncio.Event().wait()  # _move() closes the connection

        async def once() -> str:
            while not self.typed.empty():
                self.typed.get_nowait()
            if not said:
                await self.say(turn)
            self.asked = phase, turn
            try:
                return await self.hear(phase, turn.text, said=said.strip())
            finally:
                self.asked = None

        self.answer = await self._attempt(once, "voice_failed", "The voice connection failed. Try that again.",
                                          typed=lambda text: text)
        self.session.transcript += [Line(role="feynman", phase=phase, text=turn.text),
                                    Line(role="learner", phase=phase, text=self.answer)]
        save(self.session)
        return self.answer

    async def _think(self, work: Callable[[], Awaitable], code: str = "llm_failed",
                     message: str = "Feynman lost the thread. Try again."):
        """Work on the learner's last answer, with one ear open. If they go on, drop it and hear them out.

        Work must read the answer from self.answer or the transcript, since it can grow.
        """
        async def in_time():
            async with asyncio.timeout(THINK_SECONDS):
                return await work()

        while True:
            ear, called_out = self.ear, list(self.session.jargon_events)
            if ear is None:
                return await self._attempt(in_time, code, message)
            thinking = asyncio.create_task(self._attempt(in_time, code, message))
            resumed = asyncio.create_task(ear.resumed.wait())
            try:
                await asyncio.wait({thinking, resumed}, return_when=asyncio.FIRST_COMPLETED)
                if not await ear.settled():
                    result = await thinking
                    await self._stop_listening()
                    return result
            finally:
                thinking.cancel()
                resumed.cancel()
                await asyncio.gather(thinking, resumed, return_exceptions=True)
            self.session.jargon_events = called_out  # the dropped reply may have added one
            asked, line = self.session.transcript[-2:]

            async def rest() -> str:
                if self.ear:
                    return await self.hear(line.phase, asked.text, resumed=True)
                return f"{line.text} {await self.hear(line.phase, asked.text)}"  # after a failure and Retry

            self.answer = line.text = await self._attempt(
                rest, "voice_failed", "The voice connection failed. Try that again.",
                typed=lambda text: f"{line.text} {text}")
            save(self.session)

    stt_ms = quiet_ms = 0

    # ---------- phases ----------

    async def _phases(self) -> None:
        while True:
            phase = await self.starts.get()
            await sync(self.session.id)  # the stage may have changed on another server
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
                session.pretest.answer = next((x.text for x in session.transcript if x.role == "learner"), None)
                point, turn = await self.grill.starting_point(session)
                session.starting_point = point
                save(session)
                await self.send("starting_point", **point.model_dump())
                return turn

            async def run() -> None:
                if session.held:  # the connection moved in the middle of a question
                    turn = session.held.turn
                elif any(line.phase == "pretest" for line in session.transcript):  # carry on after a reconnect
                    turn = await self._attempt(assess, "llm_failed", "Feynman lost the thread. Try again.")
                else:
                    text = await self._attempt(question, "research_failed", "The first question is not ready. Try again.")
                    turn = Turn(text=text, kind="question")
                while turn:
                    await self.ask(turn, "pretest")
                    turn = await self._think(assess)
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
            if kind == "recall":
                turn = self.grill.OPENER
            elif session.held and session.held.phase == kind:  # thought of just before the connection moved
                turn = session.held.turn
            else:
                turn = await self._think(lambda: self.grill.next_turn(session))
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
            value, headline, feedback = await self._think(
                lambda: self.grill.judge_explanation(session, question, self.answer))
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
            if any(gap.status == "open" for gap in session.result.gaps) and not session.held:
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
                await self._race(self.ask(turn, "repair"), skip=Skipped)
                fixed, turn = await self._think(
                    lambda: self.grill.check_repair(self.session, gap, self.answer, last_try))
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
                self.session.result = await self._think(
                    lambda: self.grill.grade(self.session), "grading_failed", "Grading failed. Try again.")
                break
            except (Skipped, Ended):  # grading cannot be skipped
                self.flags["skip"].clear()
                self.flags["end"].clear()
        self.session.result.minutes = max(1, round((time.time() - self.session.created_at) / 60))
        save(self.session)
        await self.send("result", result=self.session.result.model_dump())
