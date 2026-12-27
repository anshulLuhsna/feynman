// Voice WebSocket messages. Must match docs/CONTRACT.md section 4.

import type { AvatarState, Gap, Graded, Line, Progress, Question, Result, Stage, StartingPoint } from "../contract";

export type StartPhase = "pretest" | "recall" | "repair";
export type SpeechKind = "question" | "probe" | "skeptical" | "praise" | "close" | "go_on";

export type ServerEvent =
  | { type: "ready"; stage: Stage; phase: StartPhase | null; lines: Line[] }
  | { type: "avatar"; state: AvatarState }
  | { type: "transcript"; text: string; final: boolean; seconds: number; typed?: boolean; resumed?: boolean }
  | { type: "speech.start"; turn: number; kind: SpeechKind }
  | { type: "speech.text"; turn: number; text: string }
  | { type: "speech.end"; turn: number; interrupted: boolean; seconds: number }
  | ({ type: "starting_point" } & StartingPoint)
  | ({ type: "progress" } & Progress)
  | { type: "question"; question: Question; n: number; of: number }
  | ({ type: "graded" } & Graded)
  | { type: "visual" }
  | { type: "mic"; on: boolean }
  | { type: "jargon"; phrase: string }
  | { type: "gap"; gap: Gap }
  | { type: "stage"; stage: Stage }
  | { type: "result"; result: Result }
  | { type: "error"; code: string; message: string; retryable: boolean }
  | {
      type: "metrics"; turn: number; quiet_ms: number; stt_ms: number; llm_first_token_ms: number;
      tts_first_audio_ms: number; total_ms: number;
    };

export type VoiceStatus = "connecting" | "open" | "reconnecting" | "closed";

export type VoiceOptions = {
  sessionId: string;
  /** Backend origin, such as "http://localhost:8000" with `next dev`. Defaults to this page's origin. */
  baseUrl?: string;
  onEvent: (event: ServerEvent) => void;
  onStatus?: (status: VoiceStatus) => void;
  /** True while Feynman can be heard. Show "Tap to interrupt" when it is true. */
  onSpeaking?: (speaking: boolean) => void;
  /** Mic loudness from 0 to 1, about 10 times a second while the learner's turn is open. */
  onLevel?: (level: number) => void;
  /** Whether the learner's turn is open to the mic. Off means they are typing, or audio is playing. */
  onMic?: (on: boolean) => void;
};
