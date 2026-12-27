import { completeJson, searchExa } from "./sarvam";
import type { InternalSession, Rubric } from "./types";

const PREPARE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["brief_markdown", "claims", "misconceptions", "jargon", "analogy_targets", "cluster", "tags", "pretest_question"],
  properties: {
    brief_markdown: { type: "string" },
    pretest_question: { type: "string" },
    claims: {
      type: "array",
      minItems: 3,
      maxItems: 4,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "text"],
        properties: { id: { type: "string" }, text: { type: "string" } },
      },
    },
    misconceptions: { type: "array", items: { type: "string" } },
    jargon: { type: "array", minItems: 4, maxItems: 8, items: { type: "string" } },
    analogy_targets: { type: "array", items: { type: "string" } },
    cluster: { type: "string" },
    tags: { type: "array", items: { type: "string" } },
  },
};

export function pretestQuestion(topic: string): string {
  return `Before we start: what do you already think ${topic} is? Say it in your own words.`;
}

function fallbackRubric(session: InternalSession): Rubric {
  return {
    claims: [
      { id: "c1", text: `The core idea of ${session.topic} can be stated in plain language`, required: true },
      { id: "c2", text: `The mechanism behind ${session.topic} can be walked through step by step`, required: true },
      { id: "c3", text: `One concrete example shows ${session.topic} in ordinary life`, required: true },
    ],
    misconceptions: [`Using the right words for ${session.topic} is the same as understanding it`],
    jargon: guessJargon(session.topic, session.source_text || ""),
    analogy_targets: ["An everyday object or chore that works the same way"],
  };
}

function guessJargon(topic: string, evidence: string): string[] {
  const words: string[] = [];
  for (const raw of `${topic} ${evidence}`.replace(/\//g, " ").split(/\s+/)) {
    const token = raw.replace(/[^a-zA-Z0-9]/g, "");
    if (token.length >= 4 && token[0] === token[0].toUpperCase() && !words.includes(token)) words.push(token);
    if (words.length >= 8) break;
  }
  while (words.length < 4) words.push(["mechanism", "example", "cause", "limit"][words.length]);
  return words.slice(0, 8);
}

function fallbackBrief(session: InternalSession, evidence: string): string {
  let brief =
    `## ${session.topic}\n\n` +
    `Goal: ${session.goal}.\n\n` +
    "Read this once, then we hide it.\n\n" +
    "1. Name the core idea in plain words a 12-year-old could follow.\n" +
    "2. Say how it actually works, step by step, without hiding behind a label.\n" +
    "3. Give one concrete everyday example.\n";
  if (evidence) brief += "\n### What the material actually says\n\n" + evidence.slice(0, 1800).trim() + "\n";
  return brief;
}

function normalizeRubric(data: Record<string, unknown> | null, fallback: Rubric): Rubric {
  const claimsRaw = Array.isArray(data?.claims) ? data!.claims : [];
  const claims = claimsRaw
    .map((item, index) => {
      if (item && typeof item === "object" && "text" in item) {
        const row = item as { id?: string; text?: string };
        return { id: row.id || `c${index + 1}`, text: String(row.text || "").trim(), required: true };
      }
      if (typeof item === "string") return { id: `c${index + 1}`, text: item.trim(), required: true };
      return null;
    })
    .filter((item): item is { id: string; text: string; required: boolean } => Boolean(item?.text))
    .slice(0, 4);
  while (claims.length < 3) claims.push(fallback.claims[claims.length]);
  const jargon = (Array.isArray(data?.jargon) ? data!.jargon : [])
    .map((term) => String(term).trim())
    .filter(Boolean)
    .slice(0, 8);
  while (jargon.length < 4) {
    const next = fallback.jargon[jargon.length];
    if (!next || jargon.includes(next)) break;
    jargon.push(next);
  }
  return {
    claims,
    misconceptions: (Array.isArray(data?.misconceptions) ? data!.misconceptions : fallback.misconceptions)
      .map(String)
      .slice(0, 6),
    jargon: jargon.length >= 4 ? jargon : fallback.jargon,
    analogy_targets: (Array.isArray(data?.analogy_targets) ? data!.analogy_targets : fallback.analogy_targets)
      .map(String)
      .slice(0, 4),
  };
}

export async function prepareSession(session: InternalSession): Promise<InternalSession> {
  session.pretest.question = session.pretest.question || pretestQuestion(session.topic);
  const material = session.source_text?.trim() || null;
  let sources = session.brief?.sources || [];
  let hits: { title: string; url: string; highlights: string[] }[] = [];
  let cached = false;

  if (material) {
    session.brief = { markdown: session.brief?.markdown || null, sources: [], cached: false };
  } else {
    hits = await searchExa(session.topic, session.goal);
    sources = hits.map((hit) => ({ title: hit.title, url: hit.url }));
    cached = hits.length === 0;
    if (!sources.length) {
      sources = [{ title: `Background on ${session.topic}`, url: "https://en.wikipedia.org/wiki/Main_Page" }];
    }
    session.brief = { markdown: session.brief?.markdown || null, sources, cached };
  }

  const evidence = material
    ? material.slice(0, 8000)
    : hits.map((hit) => `${hit.title} (${hit.url}): ${hit.highlights.join(" ")}`).join("\n\n") ||
      "No live sources were available. Use reliable first-principles knowledge.";

  const fallback = fallbackRubric(session);
  const prompt = material
    ? "The learner pasted their own notes. Do not write a teaching brief. Build a hidden grading rubric from that material only."
    : "Write a short reading brief a learner can finish in about a minute, then a hidden rubric.";

  const data = await completeJson(
    [
      {
        role: "system",
        content:
          "You prepare a Feynman Technique session. Put the source material first. " +
          "Return 3 or 4 required claims that can be checked in plain language, and 4 to 8 jargon terms. " +
          "The pretest question must be one short spoken sentence. The rubric stays hidden. Return JSON only.",
      },
      {
        role: "user",
        content:
          `Material:\n${evidence}\n\nTopic: ${session.topic}\nGoal: ${session.goal}\n${prompt}\n\n` +
          "claims must use ids c1, c2, c3 and optionally c4. pretest_question asks what the learner already thinks the topic is.",
      },
    ],
    PREPARE_SCHEMA,
    "feynman_prepare",
    1800,
  );

  const rubric = normalizeRubric(data, fallback);
  const cluster = String(data?.cluster || session.topic.split(/\s+/)[0] || "General");
  const tags = (Array.isArray(data?.tags) ? data!.tags : session.topic.split(/\s+/).slice(0, 4)).map(String).slice(0, 8);
  const pretest = String(data?.pretest_question || "").trim();
  if (pretest && pretest.length < 180) session.pretest.question = pretest.replace(/\s+/g, " ");

  if (material) {
    session.brief = {
      markdown:
        "You brought your own material. Feynman will not teach it back to you. The notes stay hidden. Explain it from memory.\n",
      sources: [],
      cached: false,
    };
  } else {
    session.brief = {
      markdown: String(data?.brief_markdown || fallbackBrief(session, evidence)),
      sources,
      cached,
    };
  }
  session.rubric = rubric;
  session.cluster = cluster;
  session.tags = tags;
  session.source_text = null;
  if (session.stage === "research") session.stage = "brief";
  session.error = null;
  return session;
}
