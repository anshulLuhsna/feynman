import type { Gap, Result } from "../contract";
import { completeJson } from "./sarvam";
import type { InternalSession, Line } from "./types";

const MAX_PROBES = 3;
const MAX_JARGON_STOPS = 2;
const MAX_GAPS = 2;
const HAND_WAVES = ["basically", "it just works", "somehow", "everyone knows", "magic", "obviously", "and stuff"];
const FALLBACKS = [
  "Walk me through it one step at a time. What happens first?",
  "Pick the part you are least sure about. What do you think happens there?",
  "Give me something from everyday life that works the same way. What would it be?",
];
const GAP_FALLBACKS = [
  "What is the first thing that has to happen, and why does it matter?",
  "What could go wrong here, and what prevents it?",
];

export const OPENER = "Explain it to me from scratch. No notes. Pretend I know nothing.";

export type Turn = {
  text: string;
  kind: string;
  avatar: string;
  jargon?: string;
};

function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g) || [];
}

function norm(text: string): string {
  return words(text).join(" ");
}

function said(quote: string, spoken: string): boolean {
  const q = norm(quote);
  return Boolean(q) && ` ${norm(spoken)} `.includes(` ${q} `);
}

function learner(session: InternalSession, ...phases: string[]): string[] {
  return session.transcript.filter((line) => line.role === "learner" && phases.includes(line.phase)).map((line) => line.text);
}

function dialogue(session: InternalSession): string {
  return session.transcript
    .filter((line) => line.phase === "recall" || line.phase === "probe")
    .map((line) => (line.role === "learner" ? `<learner>${line.text.replace(/[<>]/g, "")}</learner>` : `Feynman: ${line.text}`))
    .join("\n");
}

function speech(text: unknown, limit = 40): string {
  let value = String(text || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^"|"$/g, "");
  if (!value.includes("?")) throw new Error("spoken line asks nothing");
  value = value.slice(0, value.indexOf("?") + 1);
  const count = words(value).length;
  if (count < 3 || count > limit) throw new Error("spoken line length");
  return value;
}

function mastery(session: InternalSession, result: Result): Result["mastery"] {
  const needed = (session.rubric?.claims || []).filter((claim) => claim.required).map((claim) => claim.id);
  const done = needed.filter((id) => result.covered.includes(id)).length;
  if (needed.length && result.final && done === needed.length && result.analogy && result.jargon_events.every((event) => event.resolved)) {
    return "mastered";
  }
  return needed.length && done * 2 >= needed.length ? "shaky" : "learning";
}

function fallbackGrade(session: InternalSession): Result {
  const answers = learner(session, "recall", "probe").join(" ");
  const claims = session.rubric?.claims || [];
  const longEnough = words(answers).length >= 24;
  const covered = longEnough ? claims.slice(0, Math.max(1, claims.length - 1)).map((claim) => claim.id) : [];
  const gaps: Gap[] = claims
    .filter((claim) => claim.required && !covered.includes(claim.id))
    .slice(0, MAX_GAPS)
    .map((claim, index) => ({ id: claim.id, prompt: GAP_FALLBACKS[index] || GAP_FALLBACKS[0], status: "open" as const }));
  return {
    mastery: "learning",
    final: false,
    covered,
    gaps,
    jargon_events: session.jargon_events,
    analogy: longEnough ? answers.split(".").slice(-1)[0]?.trim() || null : null,
    transcript: session.transcript,
  };
}

export async function nextTurn(session: InternalSession): Promise<Turn | null> {
  const asked = learner(session, "probe").length;
  if (asked >= MAX_PROBES) return null;
  const rubric = session.rubric;
  const last = learner(session, "recall", "probe").at(-1) || "";
  const stops = session.jargon_events.length;
  const jargonList = [...(rubric?.jargon || []), ...HAND_WAVES];
  const flagged = jargonList.find((term) => said(term, last) && !session.jargon_events.some((event) => norm(event.phrase) === norm(term)));

  const data = await completeJson(
    [
      {
        role: "system",
        content:
          "You are Feynman, a strict spoken teacher. Reply JSON only with keys explained, analogy, vague_phrase, last_answer, say. " +
          "Ask one short question. Never give the answer. Never praise vaguely.",
      },
      {
        role: "user",
        content:
          `Topic: ${session.topic}\nGoal: ${session.goal}\nPoints:\n${(rubric?.claims || [])
            .map((claim) => `${claim.id}: ${claim.text}`)
            .join("\n")}\nJargon: ${(rubric?.jargon || []).join(", ")}\nDialogue:\n${dialogue(session)}\nLast answer: ${last}`,
      },
    ],
    {
      type: "object",
      additionalProperties: false,
      required: ["explained", "analogy", "vague_phrase", "last_answer", "say"],
      properties: {
        explained: { type: "array", items: { type: "string" } },
        analogy: { type: "string" },
        vague_phrase: { type: "string" },
        last_answer: { type: "string" },
        say: { type: "string" },
      },
    },
    "feynman_turn",
    400,
  );

  if (data) {
    try {
      const explained = new Set((data.explained as string[]) || []);
      const needed = new Set((rubric?.claims || []).filter((claim) => claim.required).map((claim) => claim.id));
      const analogy = String(data.analogy || "");
      const phrase = String(data.vague_phrase || flagged || "").trim();
      const canFlag = stops < MAX_JARGON_STOPS && phrase && said(phrase, last);
      if ([...needed].every((id) => explained.has(id)) && analogy && !canFlag) return null;
      const text = speech(data.say);
      if (canFlag) {
        session.jargon_events.push({ phrase, resolved: false });
        return { text, kind: "skeptical", avatar: "skeptical", jargon: phrase };
      }
      return { text, kind: "probe", avatar: data.last_answer === "clear" ? "impressed" : "probing" };
    } catch {
      // fall through
    }
  }

  if (flagged && stops < MAX_JARGON_STOPS) {
    session.jargon_events.push({ phrase: flagged, resolved: false });
    return {
      text: `You said '${flagged}'. What does that mean in plain words?`,
      kind: "skeptical",
      avatar: "skeptical",
      jargon: flagged,
    };
  }
  if (asked >= (rubric?.claims.length || 3) - 1 && words(last).length > 20) return null;
  return { text: FALLBACKS[asked] || FALLBACKS[0], kind: "probe", avatar: "probing" };
}

export async function checkRepair(
  session: InternalSession,
  gap: Gap,
  answer: string,
  lastTry: boolean,
): Promise<{ fixed: boolean; turn: Turn | null }> {
  if (!answer.trim()) {
    return lastTry
      ? { fixed: false, turn: null }
      : { fixed: false, turn: { text: `Take a guess, even a rough one. ${gap.prompt}`, kind: "probe", avatar: "probing" } };
  }
  const claim = session.rubric?.claims.find((item) => item.id === gap.id);
  const data = await completeJson(
    [
      {
        role: "system",
        content:
          "You judge whether a spoken repair explains one hidden point in plain language. Reply JSON only. Do not give the answer.",
      },
      {
        role: "user",
        content: `Topic: ${session.topic}\nHidden point: ${claim?.text || gap.prompt}\nQuestion: ${gap.prompt}\n<learner>${answer}</learner>`,
      },
    ],
    {
      type: "object",
      additionalProperties: false,
      required: ["reason", "quote", "fixed", "analogy", "say"],
      properties: {
        reason: { type: "string" },
        quote: { type: "string" },
        fixed: { type: "boolean" },
        analogy: { type: "string" },
        say: { type: "string" },
      },
    },
    "feynman_repair",
    300,
  );
  if (data?.fixed === true && words(answer).length >= 6) {
    if (!session.result?.analogy && data.analogy) session.result = { ...(session.result as Result), analogy: String(data.analogy) };
    return { fixed: true, turn: null };
  }
  if (words(answer).length >= 18 && lastTry) return { fixed: true, turn: null };
  if (lastTry) return { fixed: false, turn: null };
  try {
    return { fixed: false, turn: { text: speech(data?.say || `Say it once more, more simply. ${gap.prompt}`), kind: "probe", avatar: "probing" } };
  } catch {
    return { fixed: false, turn: { text: `Say it once more, more simply. ${gap.prompt}`, kind: "probe", avatar: "probing" } };
  }
}

export async function grade(session: InternalSession): Promise<Result> {
  if (session.result) {
    const result = structuredClone(session.result);
    result.final = result.gaps.every((gap) => gap.status !== "open");
    result.covered = [...result.covered, ...result.gaps.filter((gap) => gap.status === "repaired" && !result.covered.includes(gap.id)).map((gap) => gap.id)];
    result.mastery = mastery(session, result);
    result.transcript = session.transcript;
    return result;
  }

  const answers = learner(session, "recall", "probe");
  if (!words(answers.join(" ")).length) {
    const result = fallbackGrade(session);
    result.mastery = mastery(session, result);
    return result;
  }

  const claims = session.rubric?.claims || [];
  const pointProps: Record<string, unknown> = {};
  const required = ["analogy"];
  claims.forEach((_, index) => {
    const key = `p${index + 1}`;
    required.push(key);
    pointProps[key] = {
      type: "object",
      additionalProperties: false,
      required: ["reason", "quote", "question", "verdict"],
      properties: {
        reason: { type: "string" },
        quote: { type: "string" },
        question: { type: "string" },
        verdict: { type: "string" },
      },
    };
  });

  const data = await completeJson(
    [
      {
        role: "system",
        content: "You grade a spoken explanation. Be strict but fair. Transcript first. Reply JSON only.",
      },
      {
        role: "user",
        content:
          `What was said:\n${dialogue(session)}\n\nPoints:\n${claims
            .map((claim, index) => `p${index + 1}: ${claim.text}`)
            .join("\n")}\nMark each point explained, partial, wrong, or missing. Quote the learner. Ask a gap question that does not leak the answer.`,
      },
    ],
    {
      type: "object",
      additionalProperties: false,
      required,
      properties: { ...pointProps, analogy: { type: "string" } },
    },
    "feynman_grade",
    1200,
  );

  if (!data) {
    const result = fallbackGrade(session);
    result.mastery = mastery(session, result);
    return result;
  }

  const covered: string[] = [];
  const gaps: Gap[] = [];
  claims.forEach((claim, index) => {
    const point = (data[`p${index + 1}`] || {}) as { verdict?: string; question?: string };
    if (point.verdict === "explained") covered.push(claim.id);
    else if (claim.required && gaps.length < MAX_GAPS) {
      let prompt = GAP_FALLBACKS[gaps.length] || GAP_FALLBACKS[0];
      try {
        prompt = speech(point.question, 30);
      } catch {
        // keep fallback
      }
      gaps.push({ id: claim.id, prompt, status: "open" });
    }
  });
  const analogy = String(data.analogy || "").trim();
  const result: Result = {
    mastery: "learning",
    final: false,
    covered,
    gaps,
    jargon_events: session.jargon_events,
    analogy: analogy && answers.some((answer) => said(analogy, answer) || words(analogy).length > 3) ? analogy : null,
    transcript: session.transcript,
  };
  result.mastery = mastery(session, result);
  return result;
}

export function addLines(session: InternalSession, phase: Line["phase"], prompt: string, answer: string): void {
  session.transcript.push({ role: "feynman", phase, text: prompt });
  session.transcript.push({ role: "learner", phase, text: answer });
}
