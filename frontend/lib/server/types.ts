import type { GraphPayload, Mastery, Note, Phase, Result, Session, Source, Stage } from "../contract";

export type Claim = { id: string; text: string; required: boolean };
export type Rubric = {
  claims: Claim[];
  misconceptions: string[];
  jargon: string[];
  analogy_targets: string[];
};
export type Line = { role: "learner" | "feynman"; phase: Phase; text: string };
export type JargonEvent = { phrase: string; resolved: boolean };

export type InternalSession = Session & {
  rubric: Rubric | null;
  source_text: string | null;
  transcript: Line[];
  jargon_events: JargonEvent[];
  cluster: string;
  tags: string[];
  voice: VoiceMemory;
};

export type VoiceMemory = {
  turn: number;
  phase: Phase | null;
  awaiting: "none" | "answer" | "repair";
  repair_tries: number;
  last_prompt: string | null;
};

export type PublicBundle = {
  session: Session;
  token: string;
  note?: Note & { markdownFile?: string };
  graph?: GraphPayload;
};

export type SpeechClip = {
  turn: number;
  kind: string;
  text: string;
  audio_wav_base64: string | null;
};

export type VoiceTurnResponse = PublicBundle & {
  events: Record<string, unknown>[];
  speeches: SpeechClip[];
};

export type NoteRecord = {
  slug: string;
  frontmatter: Record<string, unknown>;
  markdown: string;
};

export function emptyVoice(): VoiceMemory {
  return { turn: 0, phase: null, awaiting: "none", repair_tries: 0, last_prompt: null };
}

export function publicSession(session: InternalSession): Session {
  return {
    id: session.id,
    topic: session.topic,
    goal: session.goal,
    stage: session.stage,
    pretest: session.pretest,
    brief: session.brief,
    result: session.result,
    note_slug: session.note_slug,
    error: session.error,
  };
}

export function newSessionId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return "s_" + Buffer.from(bytes).toString("base64url");
}

export type { Mastery, Phase, Result, Session, Source, Stage };
