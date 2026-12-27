import type { GraphPayload, Note } from "../contract";
import type { InternalSession, NoteRecord } from "./types";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const WIKI_RE = /\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g;

export const SEED_NOTES: NoteRecord[] = [
  {
    slug: "public-key-cryptography",
    frontmatter: {
      title: "Public key cryptography",
      cluster: "Security",
      tags: ["crypto", "keys"],
      mastery: "mastered",
      last_reviewed: "2026-12-26",
      next_review: "2027-01-02",
      sources: [],
    },
    markdown:
      "Two keys work as a pair. One key can lock a message. Only the matching key can open it.\n\nYou can share the locking key with the world. You keep the opening key private.\n\nRelated: [[https]]\n",
  },
  {
    slug: "https",
    frontmatter: {
      title: "HTTPS",
      cluster: "Security",
      tags: ["https", "web"],
      mastery: "shaky",
      last_reviewed: "2026-12-26",
      next_review: "2026-12-27",
      sources: [],
    },
    markdown:
      "HTTPS is ordinary web traffic inside a locked channel. The browser first checks that it reached the real site, then both sides agree on a secret key, then every message is scrambled with that key.\n\nRelated: [[public-key-cryptography]], [[dns]]\n",
  },
  {
    slug: "dns",
    frontmatter: {
      title: "DNS",
      cluster: "Networking",
      tags: ["dns", "networking"],
      mastery: "learning",
      last_reviewed: "2026-12-26",
      next_review: "2026-12-27",
      sources: [],
    },
    markdown:
      "DNS is the internet's phone book. A name like example.com is turned into a numeric address so the browser knows which machine to call.\n\nRelated: [[https]]\n",
  },
];

export function slugify(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "note";
}

export function safeSlug(slug: string): string | null {
  const value = (slug || "").trim().toLowerCase();
  return SLUG_RE.test(value) ? value : null;
}

export function mergeNotes(extra: NoteRecord[] = []): NoteRecord[] {
  const notes = SEED_NOTES.map((note) => ({ ...note, frontmatter: { ...note.frontmatter } }));
  for (const note of extra) {
    const slug = safeSlug(note.slug);
    if (!slug) continue;
    const index = notes.findIndex((item) => item.slug === slug);
    const clean = { slug, frontmatter: note.frontmatter || {}, markdown: note.markdown || "" };
    if (index >= 0) notes[index] = clean;
    else notes.push(clean);
  }
  return notes;
}

export function findNote(slug: string, extra: NoteRecord[] = []): Note | null {
  const safe = safeSlug(slug);
  if (!safe) return null;
  const found = mergeNotes(extra).find((note) => note.slug === safe);
  return found ? { slug: found.slug, frontmatter: found.frontmatter, markdown: found.markdown } : null;
}

export function graphFrom(extra: NoteRecord[] = []): GraphPayload {
  const notes = mergeNotes(extra);
  const titles: Record<string, string> = {};
  for (const note of notes) {
    titles[note.slug] = note.slug;
    titles[String(note.frontmatter.title || note.slug).trim().toLowerCase()] = note.slug;
  }
  const known = new Set(notes.map((note) => note.slug));
  const nodes = notes.map((note) => ({
    slug: note.slug,
    title: String(note.frontmatter.title || note.slug),
    cluster: String(note.frontmatter.cluster || "General"),
    mastery: (String(note.frontmatter.mastery || "learning") as GraphPayload["nodes"][number]["mastery"]),
    next_review: String(note.frontmatter.next_review || ""),
  }));
  const links: GraphPayload["links"] = [];
  for (const note of notes) {
    for (const target of wikiTargets(note.markdown, titles)) {
      if (known.has(target) && target !== note.slug) links.push({ source: note.slug, target });
    }
  }
  return { nodes, links };
}

export function wikiTargets(markdown: string, titles: Record<string, string> = {}): string[] {
  const found: string[] = [];
  for (const match of markdown.matchAll(WIKI_RE)) {
    const key = match[1].trim().toLowerCase();
    const slug = titles[key] || slugify(match[1]);
    if (slug && !found.includes(slug)) found.push(slug);
  }
  return found;
}

export function relatedLinks(session: InternalSession, extra: NoteRecord[], exclude: string): string[] {
  const hay = `${session.topic} ${session.cluster}`.toLowerCase();
  const scored: { score: number; slug: string }[] = [];
  for (const note of mergeNotes(extra)) {
    if (note.slug === exclude) continue;
    let score = 0;
    if (String(note.frontmatter.cluster || "").toLowerCase() === session.cluster.toLowerCase()) score += 3;
    const blob = `${note.frontmatter.title || ""} ${note.slug} ${note.markdown}`.toLowerCase();
    for (const token of hay.match(/[a-z0-9]{3,}/g) || []) {
      if (blob.includes(token)) score += 1;
    }
    if (score) scored.push({ score, slug: note.slug });
  }
  scored.sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug));
  return scored.slice(0, 3).map((item) => item.slug);
}

export function uniqueSlug(title: string, extra: NoteRecord[], keep?: string | null): string {
  if (keep && safeSlug(keep) === keep) return keep;
  const base = slugify(title);
  const existing = new Set(mergeNotes(extra).map((note) => note.slug));
  let candidate = base;
  let n = 2;
  while (existing.has(candidate) && candidate !== keep) {
    candidate = `${base}-${n}`;
    n += 1;
  }
  return candidate;
}

export function nextReview(mastery: string): string {
  const date = new Date();
  date.setDate(date.getDate() + (mastery === "mastered" ? 7 : 1));
  return date.toISOString().slice(0, 10);
}

export function renderNoteFile(note: NoteRecord): string {
  const meta = note.frontmatter;
  const tags = Array.isArray(meta.tags) ? meta.tags : [];
  const sources = Array.isArray(meta.sources) ? meta.sources : [];
  return [
    "---",
    `title: ${JSON.stringify(meta.title || note.slug)}`,
    `cluster: ${JSON.stringify(meta.cluster || "General")}`,
    `tags: [${tags.map((tag) => JSON.stringify(tag)).join(", ")}]`,
    `mastery: ${meta.mastery || "learning"}`,
    `last_reviewed: ${meta.last_reviewed || ""}`,
    `next_review: ${meta.next_review || ""}`,
    "sources:",
    ...(sources.length ? sources.map((source) => `  - ${source}`) : ["  []"]),
    "---",
    "",
    note.markdown.trim(),
    "",
  ].join("\n");
}

export function fallbackNote(session: InternalSession, links: string[]): string {
  const result = session.result;
  const repaired = (result?.gaps || []).filter((gap) => gap.status === "repaired").map((gap) => gap.prompt);
  const open = (result?.gaps || []).filter((gap) => gap.status !== "repaired").map((gap) => gap.prompt);
  const analogy = result?.analogy || "No everyday comparison was locked in this session.";
  const lines = [
    `${session.topic} is something you should be able to teach in plain language.`,
    "",
    `Goal for this session: ${session.goal}.`,
    "",
    "## Plain-language explanation",
    "",
    analogy,
    "",
    "## Gaps repaired in this session",
    "",
    ...(repaired.length ? repaired.map((item) => `- ${item}`) : ["- None recorded."]),
    "",
    "## Open questions",
    "",
    ...(open.length ? open.map((item) => `- ${item}`) : ["- None. Recheck on the next review."]),
  ];
  if (links.length) lines.push("", "## Related", "", links.map((slug) => `[[${slug}]]`).join(", "));
  const sources = session.brief?.sources?.map((source) => source.url) || [];
  if (sources.length) lines.push("", "## Sources", "", ...sources.map((url) => `- ${url}`));
  return lines.join("\n") + "\n";
}
