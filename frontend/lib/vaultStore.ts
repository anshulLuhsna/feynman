import type { GraphLink, GraphNode, GraphPayload, Note } from "./contract";

const KEY = "feynman.notes.v1";

export type StoredNote = Note & { markdownFile?: string };

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function loadStoredNotes(): StoredNote[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as StoredNote[]) : [];
    return Array.isArray(parsed) ? parsed.filter((note) => note && typeof note.slug === "string") : [];
  } catch {
    return [];
  }
}

export function saveStoredNote(note: StoredNote): void {
  if (!canUseStorage()) return;
  const notes = loadStoredNotes().filter((item) => item.slug !== note.slug);
  notes.push(note);
  window.localStorage.setItem(KEY, JSON.stringify(notes));
}

export function storedNote(slug: string): StoredNote | null {
  return loadStoredNotes().find((note) => note.slug === slug) || null;
}

export function downloadNote(note: StoredNote): void {
  const body = note.markdownFile || note.markdown;
  const blob = new Blob([body], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${note.slug}.md`;
  link.click();
  URL.revokeObjectURL(url);
}

const SEEDS: StoredNote[] = [
  {
    slug: "public-key-cryptography",
    frontmatter: {
      title: "Public key cryptography",
      cluster: "Security",
      tags: ["crypto", "keys"],
      mastery: "mastered",
      next_review: "",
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
      next_review: "",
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
      next_review: "",
    },
    markdown:
      "DNS is the internet's phone book. A name like example.com is turned into a numeric address so the browser knows which machine to call.\n\nRelated: [[https]]\n",
  },
];

function wikiTargets(markdown: string, titles: Record<string, string>): string[] {
  const found: string[] = [];
  const re = /\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(markdown))) {
    const key = match[1].trim().toLowerCase();
    const slug = titles[key] || key.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (slug && !found.includes(slug)) found.push(slug);
  }
  return found;
}

export function localGraph(extra: StoredNote[] = loadStoredNotes()): GraphPayload {
  const notes = [...SEEDS];
  for (const note of extra) {
    const index = notes.findIndex((item) => item.slug === note.slug);
    if (index >= 0) notes[index] = note;
    else notes.push(note);
  }
  const titles: Record<string, string> = {};
  for (const note of notes) {
    titles[note.slug] = note.slug;
    titles[String(note.frontmatter.title || note.slug).trim().toLowerCase()] = note.slug;
  }
  const known = new Set(notes.map((note) => note.slug));
  const nodes: GraphNode[] = notes.map((note) => ({
    slug: note.slug,
    title: String(note.frontmatter.title || note.slug),
    cluster: String(note.frontmatter.cluster || "General"),
    mastery: (note.frontmatter.mastery as GraphNode["mastery"]) || "learning",
    next_review: String(note.frontmatter.next_review || ""),
  }));
  const links: GraphLink[] = [];
  for (const note of notes) {
    for (const target of wikiTargets(note.markdown, titles)) {
      if (known.has(target) && target !== note.slug) links.push({ source: note.slug, target });
    }
  }
  return { nodes, links };
}

export function localNote(slug: string): StoredNote | null {
  return storedNote(slug) || SEEDS.find((note) => note.slug === slug) || null;
}
