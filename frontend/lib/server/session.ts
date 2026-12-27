import type { Note } from "../contract";
import { openSession, sealSession } from "./crypto";
import { fallbackNote, findNote, graphFrom, nextReview, relatedLinks, renderNoteFile, uniqueSlug } from "./notes";
import { completeJson } from "./sarvam";
import { emptyVoice, newSessionId, publicSession, type InternalSession, type NoteRecord, type PublicBundle } from "./types";
import { pretestQuestion } from "./prepare";

export function bundle(session: InternalSession, extra?: Partial<PublicBundle>): PublicBundle {
  return { session: publicSession(session), token: sealSession(session), ...extra };
}

export function createInternal(input: {
  topic?: string;
  goal?: string;
  source_text?: string;
  note_slug?: string;
  notes?: NoteRecord[];
}): InternalSession {
  if (input.note_slug) {
    const note = findNote(input.note_slug, input.notes || []);
    if (!note) {
      throw Object.assign(new Error("That note does not exist."), { status: 404, code: "not_found" });
    }
    return {
      id: newSessionId(),
      topic: String(note.frontmatter.title || input.note_slug),
      goal: "Explain it again from memory",
      stage: "grill",
      pretest: { question: null, answer: null },
      brief: { markdown: "Re-interview. Explain the note from memory.", sources: [], cached: true },
      result: null,
      note_slug: note.slug,
      error: null,
      rubric: {
        claims: [
          { id: "c1", text: `The core idea of ${note.frontmatter.title || note.slug} can be stated in plain language`, required: true },
          { id: "c2", text: "The mechanism can be walked through step by step", required: true },
          { id: "c3", text: "One concrete example shows the idea in ordinary life", required: true },
        ],
        misconceptions: ["Using the right words is the same as understanding"],
        jargon: ["mechanism", "example", "cause", "limit"],
        analogy_targets: ["An everyday comparison"],
      },
      source_text: note.markdown,
      transcript: [],
      jargon_events: [],
      cluster: String(note.frontmatter.cluster || "General"),
      tags: Array.isArray(note.frontmatter.tags) ? (note.frontmatter.tags as string[]) : [],
      voice: emptyVoice(),
    };
  }

  const topic = (input.topic || "").trim();
  const goal = (input.goal || "").trim();
  if (!topic || !goal) {
    throw Object.assign(new Error("Send a topic and a goal, or a note_slug"), { status: 422, code: "invalid_request" });
  }
  return {
    id: newSessionId(),
    topic,
    goal,
    stage: "pretest",
    pretest: { question: pretestQuestion(topic), answer: null },
    brief: null,
    result: null,
    note_slug: null,
    error: null,
    rubric: null,
    source_text: (input.source_text || "").trim().slice(0, 20000) || null,
    transcript: [],
    jargon_events: [],
    cluster: topic.split(/\s+/)[0] || "General",
    tags: [],
    voice: emptyVoice(),
  };
}

export function requireSession(token: string | null | undefined, id?: string): InternalSession {
  const session = openSession(token);
  if (id && session.id !== id) {
    throw Object.assign(new Error("That session does not exist. Start again."), { status: 404, code: "not_found" });
  }
  return session;
}

export function requireStage(session: InternalSession, ...stages: InternalSession["stage"][]): void {
  if (stages.length && !stages.includes(session.stage)) {
    throw Object.assign(new Error(`The session is in ${session.stage}.`), { status: 409, code: "wrong_stage" });
  }
}

export async function fileInternal(session: InternalSession, extraNotes: NoteRecord[]): Promise<Note & { markdownFile: string }> {
  if (!(session.result && session.result.final)) {
    throw Object.assign(new Error("Finish or skip the open gaps first."), { status: 409, code: "not_final" });
  }
  const slug = uniqueSlug(session.topic, extraNotes, session.note_slug);
  const links = relatedLinks(session, extraNotes, slug);
  let markdown = fallbackNote(session, links);
  const packed = await completeJson(
    [
      {
        role: "system",
        content:
          "Write an Obsidian-compatible Markdown note body. No YAML frontmatter. Plain-language explanation first. Then gaps repaired, open questions, wiki-links, sources. Use only the allowed [[slug]] links. Return JSON only.",
      },
      {
        role: "user",
        content: `Title: ${session.topic}\nGoal: ${session.goal}\nAllowed wiki-links: ${links.join(", ")}\nResult: ${JSON.stringify(session.result)}`,
      },
    ],
    {
      type: "object",
      additionalProperties: false,
      required: ["markdown", "cluster", "tags"],
      properties: {
        markdown: { type: "string" },
        cluster: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
    },
    "feynman_note",
    1200,
  );
  if (packed?.markdown) markdown = String(packed.markdown);
  if (links.length && !markdown.includes("[[")) {
    markdown = markdown.trim() + "\n\nRelated: " + links.map((item) => `[[${item}]]`).join(", ") + "\n";
  }
  const today = new Date().toISOString().slice(0, 10);
  const mastery = session.result?.mastery || "learning";
  const record: NoteRecord = {
    slug,
    frontmatter: {
      title: session.topic,
      cluster: String(packed?.cluster || session.cluster || "General"),
      tags: Array.isArray(packed?.tags) ? packed!.tags : session.tags,
      mastery,
      last_reviewed: today,
      next_review: nextReview(mastery),
      sources: session.brief?.sources?.map((source) => source.url) || [],
    },
    markdown,
  };
  session.note_slug = slug;
  session.stage = "filed";
  return { ...record, markdownFile: renderNoteFile(record) };
}

export function graphBundle(notes: NoteRecord[]) {
  return graphFrom(notes);
}
