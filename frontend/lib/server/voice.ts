import type { Gap, Phase } from "../contract";
import { addLines, checkRepair, grade, nextTurn, OPENER } from "./grill";
import { speak, transcribeAudio } from "./sarvam";
import { bundle } from "./session";
import type { InternalSession, SpeechClip, VoiceTurnResponse } from "./types";

const CLOSING = {
  mastered: { avatar: "mastered", text: "You can explain this now. It is yours." },
  shaky: { avatar: "probing", text: "You are close. The gaps are in your note, and we will come back to them." },
  learning: { avatar: "probing", text: "You do not own this one yet. Read your note, then explain it to me again." },
} as const;

function event(type: string, fields: Record<string, unknown> = {}) {
  return { type, ...fields };
}

async function clip(session: InternalSession, text: string, kind: string, avatar: string, events: Record<string, unknown>[]): Promise<SpeechClip> {
  session.voice.turn += 1;
  events.push(event("avatar", { state: avatar }));
  events.push(event("speech.start", { turn: session.voice.turn, kind }));
  events.push(event("speech.text", { turn: session.voice.turn, text }));
  let audio: string | null = null;
  try {
    audio = await speak(text);
  } catch (error) {
    events.push(
      event("error", {
        code: "tts_failed",
        message: error instanceof Error ? error.message : "The voice could not speak.",
        retryable: true,
      }),
    );
  }
  events.push(event("speech.end", { turn: session.voice.turn, interrupted: false }));
  session.voice.last_prompt = text;
  return { turn: session.voice.turn, kind, text, audio_wav_base64: audio };
}

async function finishGrill(session: InternalSession, events: Record<string, unknown>[]): Promise<SpeechClip[]> {
  events.push(event("avatar", { state: "thinking" }));
  session.result = await grade(session);
  events.push(event("result", { result: session.result }));
  session.stage = "repair";
  events.push(event("stage", { stage: "repair" }));
  session.voice.phase = null;
  session.voice.awaiting = "none";
  return [];
}

async function startRepair(session: InternalSession, events: Record<string, unknown>[], speeches: SpeechClip[]): Promise<void> {
  const gap = session.result?.gaps.find((item) => item.status === "open");
  if (!gap) {
    await closeRepair(session, events, speeches);
    return;
  }
  events.push(event("gap", { gap }));
  session.voice.awaiting = "repair";
  session.voice.repair_tries = 0;
  session.voice.phase = "repair";
  speeches.push(await clip(session, gap.prompt, "question", "probing", events));
}

async function closeRepair(session: InternalSession, events: Record<string, unknown>[], speeches: SpeechClip[]): Promise<void> {
  session.result = await grade(session);
  events.push(event("result", { result: session.result }));
  const closing = CLOSING[session.result.mastery] || CLOSING.learning;
  speeches.push(await clip(session, closing.text, "close", closing.avatar, events));
  events.push(event("avatar", { state: "idle" }));
  session.voice.awaiting = "none";
  session.voice.phase = null;
}

function afterPretest(session: InternalSession): void {
  session.stage = session.brief?.markdown ? "brief" : "research";
}

export async function runVoiceTurn(
  session: InternalSession,
  input: {
    action: "start" | "heard" | "skip" | "end" | "retry";
    phase?: Phase | "recall";
    audio?: Buffer;
    mime?: string;
    transcript?: string;
  },
): Promise<VoiceTurnResponse> {
  const events: Record<string, unknown>[] = [];
  const speeches: SpeechClip[] = [];
  const phase = (input.phase || session.voice.phase || (session.stage === "grill" ? "recall" : session.stage)) as Phase;

  events.push(event("ready", { stage: session.stage, phase: session.stage === "grill" ? session.voice.phase || "recall" : phase }));

  if (input.action === "retry" && session.voice.last_prompt) {
    speeches.push(await clip(session, session.voice.last_prompt, "question", "probing", events));
    session.voice.awaiting = session.stage === "repair" ? "repair" : "answer";
    return { ...bundle(session), events, speeches };
  }

  if (input.action === "end") {
    if (session.stage === "grill") {
      await finishGrill(session, events);
    } else if (session.stage === "repair" && session.result) {
      for (const gap of session.result.gaps) if (gap.status === "open") gap.status = "skipped";
      await closeRepair(session, events, speeches);
    }
    return { ...bundle(session), events, speeches };
  }

  if (input.action === "skip") {
    if (session.stage === "pretest") {
      afterPretest(session);
      events.push(event("stage", { stage: session.stage }));
      session.voice.awaiting = "none";
    } else if (session.stage === "repair" && session.result) {
      const gap = session.result.gaps.find((item) => item.status === "open");
      if (gap) {
        gap.status = "skipped";
        events.push(event("gap", { gap }));
      }
      await startRepair(session, events, speeches);
    }
    return { ...bundle(session), events, speeches };
  }

  if (input.action === "start") {
    session.voice.phase = phase;
    if (session.stage === "pretest") {
      const question = session.pretest.question || "What do you already think this topic is?";
      speeches.push(await clip(session, question, "question", "probing", events));
      session.voice.awaiting = "answer";
    } else if (session.stage === "grill") {
      if (!session.rubric) {
        throw Object.assign(new Error("The notes for this topic are not ready. Try again."), {
          status: 409,
          code: "research_failed",
          retryable: true,
        });
      }
      const recalled = session.transcript.some((line) => line.phase === "recall");
      if (!recalled) {
        session.voice.phase = "recall";
        speeches.push(await clip(session, OPENER, "question", "probing", events));
        session.voice.awaiting = "answer";
      } else {
        const turn = await nextTurn(session);
        if (!turn) await finishGrill(session, events);
        else {
          session.voice.phase = "probe";
          if (turn.jargon) events.push(event("jargon", { phrase: turn.jargon }));
          speeches.push(await clip(session, turn.text, turn.kind, turn.avatar, events));
          session.voice.awaiting = "answer";
        }
      }
    } else if (session.stage === "repair") {
      if (!session.result) session.result = await grade(session);
      await startRepair(session, events, speeches);
    } else {
      throw Object.assign(new Error(`Cannot start voice while the session is in ${session.stage}.`), {
        status: 409,
        code: "wrong_stage",
      });
    }
    events.push(event("avatar", { state: "listening" }));
    return { ...bundle(session), events, speeches };
  }

  // heard
  let heard = (input.transcript || "").trim();
  if (!heard && input.audio?.length) {
    events.push(event("avatar", { state: "thinking" }));
    heard = await transcribeAudio(input.audio, input.mime || "audio/wav");
  }
  events.push(event("transcript", { text: heard, final: true }));
  const prompt = session.voice.last_prompt || "";

  if (session.stage === "pretest") {
    session.pretest.answer = heard;
    addLines(session, "pretest", prompt, heard);
    afterPretest(session);
    events.push(event("stage", { stage: session.stage }));
    session.voice.awaiting = "none";
    return { ...bundle(session), events, speeches };
  }

  if (session.stage === "grill") {
    const current = session.voice.phase === "probe" ? "probe" : "recall";
    addLines(session, current, prompt, heard);
    const turn = await nextTurn(session);
    if (!turn) {
      await finishGrill(session, events);
    } else {
      session.voice.phase = "probe";
      if (turn.jargon) events.push(event("jargon", { phrase: turn.jargon }));
      speeches.push(await clip(session, turn.text, turn.kind, turn.avatar, events));
      events.push(event("avatar", { state: "listening" }));
      session.voice.awaiting = "answer";
    }
    return { ...bundle(session), events, speeches };
  }

  if (session.stage === "repair" && session.result) {
    const gap = session.result.gaps.find((item) => item.status === "open") as Gap | undefined;
    if (!gap) {
      await closeRepair(session, events, speeches);
      return { ...bundle(session), events, speeches };
    }
    addLines(session, "repair", prompt, heard);
    const lastTry = session.voice.repair_tries >= 1;
    const checked = await checkRepair(session, gap, heard, lastTry);
    if (checked.fixed) {
      gap.status = "repaired";
      events.push(event("gap", { gap }));
      await startRepair(session, events, speeches);
    } else if (checked.turn) {
      session.voice.repair_tries += 1;
      speeches.push(await clip(session, checked.turn.text, checked.turn.kind, "probing", events));
      events.push(event("avatar", { state: "listening" }));
    } else {
      gap.status = "skipped";
      events.push(event("gap", { gap }));
      await startRepair(session, events, speeches);
    }
    return { ...bundle(session), events, speeches };
  }

  throw Object.assign(new Error(`The session is in ${session.stage}.`), { status: 409, code: "wrong_stage" });
}
