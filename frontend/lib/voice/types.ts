// Voice WebSocket messages. Must match docs/CONTRACT.md section 4.

export type Stage = "pretest" | "research" | "brief" | "gap" | "grill" | "repair" | "filed";
export type StartPhase = "pretest" | "recall" | "repair";
export type AvatarState =
  | "idle" | "listening" | "thinking" | "skeptical" | "probing" | "impressed" | "mastered";
export type SpeechKind = "question" | "probe" | "skeptical" | "praise" | "close";

export type Gap = { id: string; prompt: string; status: "open" | "repaired" | "skipped" };

export type Result = {
  mastery: "learning" | "shaky" | "mastered";
  final: boolean;
  covered: string[];
  gaps: Gap[];
  jargon_events: { phrase: string; resolved: boolean }[];
  analogy: string | null;
  transcript: { role: "learner" | "feynman"; phase: string; text: string }[];
};

export type ServerEvent =
  | { type: "ready"; stage: Stage; phase: StartPhase | null }
  | { type: "avatar"; state: AvatarState }
  | { type: "transcript"; text: string; final: boolean }
  | { type: "speech.start"; turn: number; kind: SpeechKind }
  | { type: "speech.text"; turn: number; text: string }
  | { type: "speech.end"; turn: number; interrupted: boolean }
  | { type: "jargon"; phrase: string }
  | { type: "gap"; gap: Gap }
  | { type: "stage"; stage: Stage }
  | { type: "result"; result: Result }
  | { type: "error"; code: string; message: string; retryable: boolean }
  | {
      type: "metrics"; turn: number; stt_ms: number; llm_first_token_ms: number;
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
};
