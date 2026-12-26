export type Stage = "pretest" | "research" | "brief" | "gap" | "grill" | "repair" | "filed";
export type Phase = "pretest" | "recall" | "probe" | "repair";
export type Mastery = "learning" | "shaky" | "mastered";
export type AvatarState = "idle" | "listening" | "thinking" | "skeptical" | "probing" | "impressed" | "mastered";

export type Source = { title: string; url: string };
export type Gap = { id: string; prompt: string; status: "open" | "repaired" | "skipped" };
export type Result = {
  mastery: Mastery;
  final: boolean;
  covered: string[];
  gaps: Gap[];
  jargon_events: { phrase: string; resolved: boolean }[];
  analogy: string | null;
  transcript: { role: "learner" | "feynman"; phase: Phase; text: string }[];
};

export type Session = {
  id: string;
  topic: string;
  goal: string;
  stage: Stage;
  pretest: { question: string | null; answer: string | null };
  brief: { markdown: string | null; sources: Source[]; cached: boolean } | null;
  result: Result | null;
  note_slug: string | null;
  error: { code: string; message: string; retryable: boolean } | null;
};

export type Note = {
  slug: string;
  frontmatter: Record<string, unknown>;
  markdown: string;
};

export type GraphNode = {
  slug: string;
  title: string;
  cluster: string;
  mastery: Mastery;
  next_review: string;
};

export type GraphLink = { source: string; target: string };
export type GraphPayload = { nodes: GraphNode[]; links: GraphLink[] };

export type VoiceEvent =
  | { type: "ready"; stage: Stage; phase: Phase | null }
  | { type: "avatar"; state: AvatarState }
  | { type: "transcript"; text: string; final: boolean }
  | { type: "speech.start"; turn: number; kind: string }
  | { type: "speech.text"; turn: number; text: string }
  | { type: "speech.end"; turn: number; interrupted: boolean }
  | { type: "jargon"; phrase: string }
  | { type: "gap"; gap: Gap }
  | { type: "stage"; stage: Stage }
  | { type: "result"; result: Result }
  | { type: "error"; code: string; message: string; retryable: boolean }
  | { type: "metrics"; turn: number; total_ms: number };
