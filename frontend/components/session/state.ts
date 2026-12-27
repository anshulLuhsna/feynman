// What the session screen knows, built from the voice events. No React in here.

import type { AvatarState, Gap, Graded, Line, Problem, Progress, Question, Result, Session, Stage, StartingPoint } from "@/lib/contract";
import type { ServerEvent } from "@/lib/voice";

const ORDER: Stage[] = ["pretest", "research", "brief", "gap", "grill", "repair", "filed"];
export const after = (stage: Stage, other: Stage) => ORDER.indexOf(stage) > ORDER.indexOf(other);

export type Said = { key: number; role: "feynman"; text: string; turn: number; seconds: number; terms: string[]; toUnpack: number; goalClear: boolean; gap?: string };
export type Heard = { key: number; role: "learner"; text: string; final: boolean; typed: boolean; seconds: number; terms: string[] };
export type Card = { key: number; role: "card"; question: Question; n: number; of: number; graded?: Graded };
export type Mark = { key: number; role: "mark"; stage: Stage };
export type Message = Said | Heard | Card | Mark;

export type State = {
  stage: Stage;
  messages: Message[];
  avatar: AvatarState;
  point: StartingPoint | null;
  progress: Progress | null;
  result: Result | null;
  error: Trouble | null;
  voiceDown: boolean; // his voice or his hearing failed, until he speaks again
  visual: boolean; // the side panel is open
  gap: Gap | null;
  next: { terms: string[]; toUnpack: number; goalClear: boolean }; // waits for Feynman's next line
  goalShown: boolean;
  key: number;
};

/** `from` says who can try again: the voice server, the research, or this page. "late" is a reply that never came. */
export type Trouble = Problem & { from: "voice" | "session" | "page" | "late" };

const NOTHING = { terms: [], toUnpack: 0, goalClear: false };

export const EMPTY: State = {
  stage: "pretest", messages: [], avatar: "idle", point: null, progress: null, result: null,
  error: null, voiceDown: false, visual: false, gap: null, next: NOTHING, goalShown: false, key: 1,
};

export type Action =
  | ServerEvent
  | { type: "session"; session: Session }
  | { type: "fail"; problem: Problem; from?: Trouble["from"] }
  | { type: "clear" }
  | { type: "quiet" } // the mic was closed in the middle of an answer
  | { type: "panel"; open: boolean };

function enter(state: State, stage: Stage): State {
  if (!after(stage, state.stage)) return state; // a poll can arrive late
  return {
    ...state,
    stage,
    avatar: stage === "research" ? "thinking" : stage === "brief" || stage === "gap" ? "idle" : state.avatar,
    messages: [...state.messages, { key: state.key, role: "mark", stage }],
    key: state.key + 1,
    gap: null,
  };
}

function restore(state: State, lines: Line[]): State {
  if (state.messages.some((m) => m.role === "feynman")) {
    // A reconnect. Turn numbers start again, so old messages can no longer be matched to them.
    return { ...state, messages: state.messages.filter((m) => m.role !== "learner" || m.final).map((m) => (m.role === "feynman" ? { ...m, turn: 0 } : m)) };
  }
  let key = state.key;
  const messages: Message[] = [];
  const marks = state.messages.filter((m): m is Mark => m.role === "mark");
  const test = lines.findIndex((l) => l.phase !== "pretest");
  lines.forEach((line, i) => {
    if (i === test) messages.push({ key: key++, role: "mark", stage: "grill" });
    messages.push(line.role === "feynman"
      ? { key: key++, role: "feynman", text: line.text, turn: 0, seconds: 0, ...NOTHING }
      : { key: key++, role: "learner", text: line.text || "…", final: true, typed: false, seconds: 0, terms: [] });
  });
  const rest = marks.filter((m) => m.stage !== "grill" || test < 0).map((m) => ({ ...m, key: key++ }));
  return { ...state, messages: [...messages, ...rest], key };
}

/** Change the last message that fits, if there is one. */
function patch<R extends Message["role"]>(messages: Message[], role: R, change: (m: Extract<Message, { role: R }>) => Message, fits = (_: Extract<Message, { role: R }>) => true): Message[] {
  const at = messages.findLastIndex((m) => m.role === role && fits(m as Extract<Message, { role: R }>));
  return at < 0 ? messages : messages.with(at, change(messages[at] as Extract<Message, { role: R }>));
}

export function reduce(state: State, event: Action): State {
  switch (event.type) {
    case "session": {
      const { session } = event;
      let next = enter(state, session.stage);
      if (session.starting_point && !next.point) next = { ...next, point: session.starting_point };
      if (session.result && !next.result) next = { ...next, result: session.result };
      // Every poll brings an equal copy. Keep the old one, so that a dismissed problem stays dismissed.
      if (session.error?.code !== (state.error?.from === "session" ? state.error.code : undefined)) {
        if (session.error) next = { ...next, error: { ...session.error, from: "session" } };
        else if (state.error?.from === "session") next = { ...next, error: null };
      }
      return next;
    }
    case "ready":
      return restore(enter({ ...state, error: null, voiceDown: false }, event.stage), event.lines);
    case "stage":
      return enter(state, event.stage);
    case "avatar":
      return { ...state, avatar: event.state };
    case "speech.start":
      return state.error?.from === "session" ? state : { ...state, error: null };
    case "speech.text": {
      const card = state.messages.findLast((m) => m.role === "card");
      // The card already shows its question and the feedback, so do not repeat them as a message.
      if (card && (event.text === card.question.prompt || event.text === `${card.graded?.headline}. ${card.graded?.feedback}`)) return state;
      return {
        ...state,
        messages: [...state.messages, {
          key: state.key, role: "feynman", text: event.text, turn: event.turn, seconds: 0, ...state.next,
          gap: state.gap && event.text === state.gap.prompt ? state.gap.id : undefined,
        }],
        key: state.key + 1,
        next: NOTHING,
      };
    }
    case "speech.end":
      return {
        ...state,
        voiceDown: state.voiceDown && !event.seconds,
        messages: patch(state.messages, "feynman", (m) => ({ ...m, seconds: event.seconds }), (m) => m.turn === event.turn),
      };
    case "transcript": {
      if (state.error?.from === "voice") state = { ...state, error: null }; // a typed answer went through
      const last = state.messages.at(-1);
      // "resumed": they went on after we thought they were done, so the same message grows.
      const open = last?.role === "learner" && (!last.final || event.resumed) ? last : null;
      const before = open ? state.messages.slice(0, -1) : state.messages;
      if (!event.text) return event.final ? { ...state, messages: before } : state;
      return {
        ...state,
        messages: [...before, {
          key: open?.key ?? state.key, role: "learner", text: event.text, final: event.final,
          typed: !!event.typed, seconds: event.seconds, terms: [],
        }],
        key: state.key + 1,
      };
    }
    case "starting_point": {
      const goalClear = event.goal_clear && !state.goalShown;
      return {
        ...state,
        point: { solid: event.solid, fuzzy: event.fuzzy, unheard: event.unheard, terms: event.terms, goal_clear: event.goal_clear },
        messages: patch(state.messages, "learner", (m) => ({ ...m, terms: event.terms })),
        next: { terms: event.terms, toUnpack: event.terms.length, goalClear },
        goalShown: state.goalShown || goalClear,
      };
    }
    case "jargon":
      return {
        ...state,
        messages: patch(state.messages, "learner", (m) => ({ ...m, terms: [...m.terms, event.phrase] })),
        next: { terms: [event.phrase], toUnpack: 1, goalClear: false },
      };
    case "progress":
      return { ...state, progress: event };
    case "question":
      // After a reconnect the server sends the open card again.
      if (state.messages.some((m) => m.role === "card" && !m.graded && m.question.id === event.question.id)) return state;
      return {
        ...state,
        messages: [...state.messages, { key: state.key, role: "card", question: event.question, n: event.n, of: event.of }],
        key: state.key + 1,
      };
    case "graded":
      return { ...state, messages: patch(state.messages, "card", (m) => ({ ...m, graded: event }), (m) => m.question.id === event.id) };
    case "gap":
      return { ...state, gap: event.gap };
    case "result":
      return { ...state, result: event.result };
    case "visual":
      return { ...state, visual: true };
    case "panel":
      return { ...state, visual: event.open };
    case "error":
      return {
        ...state,
        voiceDown: state.voiceDown || event.code === "voice_failed",
        error: { code: event.code, message: event.message, retryable: event.retryable, retry_after: event.retry_after, from: "voice" },
      };
    case "fail":
      return { ...state, error: { ...event.problem, from: event.from ?? "page" } };
    case "clear":
      return { ...state, error: null };
    case "quiet":
      return { ...state, messages: state.messages.filter((m) => m.role !== "learner" || m.final) };
    default:
      return state;
  }
}
