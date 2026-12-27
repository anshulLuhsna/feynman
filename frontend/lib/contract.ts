// Must match docs/CONTRACT.md and backend/contract.py.

export type Stage = "pretest" | "research" | "brief" | "gap" | "grill" | "repair" | "filed";
export type Phase = "pretest" | "recall" | "probe" | "quiz" | "explain" | "repair";
export type Mastery = "learning" | "shaky" | "mastered";
export type AvatarState = "idle" | "listening" | "thinking" | "skeptical" | "probing" | "impressed" | "mastered";
export type Strictness = "low" | "medium" | "hard";
export type Voice = "calm" | "warm" | "bright" | "steady";
export type Part = "accuracy" | "plain" | "completeness" | "followups";
export type Weights = Record<Part, number>;

export type Source = { title: string; url: string; detail: string; kind: "web" | "upload" | "link" };
export type Material = { id: string; name: string; kind: "pdf" | "text" | "image" | "link"; detail: string; url: string };
export type StartingPoint = { solid: string[]; fuzzy: string[]; unheard: string[]; terms: string[]; goal_clear: boolean };
export type Scene = { title: string; before: string; key: string; after: string; focus: number };
export type Visual = { kind: "valley" | "flow" | "cycle"; title: string; labels: string[]; scenes: Scene[] };
export type Question = { id: string; kind: "single" | "multi" | "tf" | "explain"; prompt: string; options: string[] };
export type Graded = { id: string; chosen: number[]; correct: number[]; ok: boolean; headline: string; feedback: string };
export type Score = { total: number; line: number; strictness: Strictness; parts: Weights; weights: Weights };
export type Progress = Score & { n: number; of: number; answered: number };
export type Line = { role: "learner" | "feynman"; phase: Phase; text: string };
export type Gap = { id: string; prompt: string; status: "open" | "repaired" | "skipped" };

export type Result = {
  mastery: Mastery;
  final: boolean;
  covered: string[];
  gaps: Gap[];
  jargon_events: { phrase: string; resolved: boolean }[];
  analogy: string | null;
  transcript: Line[];
  score: Score | null;
  clearest: string | null;
  questions: number;
  minutes: number;
};

export type SessionSettings = { strictness: Strictness; weights: Weights; voice: Voice; pace: number };

/** Why something failed. The codes are in docs/CONTRACT.md section 5. */
export type Problem = { code: string; message: string; retryable: boolean; retry_after?: number };

export type Session = {
  id: string;
  topic: string;
  goal: string;
  stage: Stage;
  pretest: { question: string | null; answer: string | null };
  brief: { markdown: string | null; sources: Source[]; cached: boolean; search_failed?: boolean } | null;
  result: Result | null;
  note_slug: string | null;
  error: Problem | null;
  settings: SessionSettings;
  materials: Material[];
  starting_point: StartingPoint | null;
  visual: Visual | null;
  doc_saved: boolean;
  created_at: number;
};

export type NoteLink = { slug: string; title: string; stub: boolean };
export type Note = {
  slug: string;
  frontmatter: Record<string, unknown>;
  markdown: string;
  path: string;
  visual: Visual | null;
  links_to: NoteLink[];
  linked_from: NoteLink[];
};

export type GraphNode = {
  slug: string;
  title: string;
  cluster: string;
  mastery: Mastery;
  next_review: string;
  score: number | null;
  path: string;
  stub: boolean;
};
export type GraphLink = { source: string; target: string };
export type GraphPayload = { nodes: GraphNode[]; links: GraphLink[] };
export type Folder = { path: string; editable: boolean };
