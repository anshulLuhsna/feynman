// Small text helpers. No React, so they can be tested with node.

const ASKING =
  /^(?:(?:so|um+|uh+|hi|hey|okay|ok|well)[,.]?\s+)*(?:i\s*(?:want|need|would like|'d like|’d like)\s+to\s+(?:learn|understand|know|study)(?:\s+about)?|(?:please\s+)?(?:teach|tell)\s+me(?:\s+about)?|help me (?:learn|understand))\s+/i;

/** The first sentence is the topic. The rest says why, so it becomes the goal. */
export function splitTopic(raw: string): { topic: string; goal?: string } {
  const text = raw.replace(/\s+/g, " ").trim().replace(ASKING, "");
  const end = text.search(/[.!?](?:\s|$)/);
  let topic = (end < 0 ? text : text.slice(0, end + (text[end] === "?" ? 1 : 0))).trim();
  let rest = end < 0 ? "" : text.slice(end + 1).trim();
  if (topic.length > 120) {
    const cut = topic.lastIndexOf(" ", 120);
    rest = `${topic} ${rest}`.trim();
    topic = topic.slice(0, cut > 40 ? cut : 120);
  }
  topic = topic.replace(/[,;:\s]+$/, "");
  return { topic: topic && topic[0].toUpperCase() + topic.slice(1), goal: rest.slice(0, 500) || undefined };
}

export function clock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
export const count = (n: number, one: string, spell = false) =>
  `${spell && n < 10 ? WORDS[n] : n} ${one}${n === 1 ? "" : "s"}`;

export type Block =
  | { type: "h1" | "h2" | "h3" | "p" | "pre" | "quote"; text: string }
  | { type: "ul" | "ol"; items: string[] };

/** The part of Markdown that our notes and docs use. */
export function parseMarkdown(markdown: string): Block[] {
  const blocks: Block[] = [];
  const lines = markdown.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/\r/g, "").split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ type: "p", text: para.join(" ") });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const item = /^\s*(?:[-*]|(\d+)[.)])\s+(.*)$/.exec(line);
    if (/^\s*```/.test(line)) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      blocks.push({ type: "pre", text: code.join("\n") });
    } else if (heading) {
      flush();
      blocks.push({ type: heading[1].length === 1 ? "h1" : heading[1].length === 2 ? "h2" : "h3", text: heading[2].trim() });
    } else if (/^>\s?/.test(line)) {
      flush();
      const quote = [line];
      while (/^>\s?/.test(lines[i + 1] ?? "")) quote.push(lines[++i]);
      blocks.push({ type: "quote", text: quote.map((l) => l.replace(/^>\s?/, "")).join(" ").trim() });
    } else if (item) {
      flush();
      const type = item[1] ? "ol" : "ul";
      const last = blocks[blocks.length - 1];
      if (last?.type === type && lines[i - 1]?.trim()) (last as { items: string[] }).items.push(item[2]);
      else blocks.push({ type, items: [item[2]] });
    } else if (!line.trim()) {
      flush();
    } else if (/^\s{2,}\S/.test(line) && !para.length && lines[i - 1]?.trim() && "items" in (blocks[blocks.length - 1] ?? {})) {
      const items = (blocks[blocks.length - 1] as { items: string[] }).items;
      items[items.length - 1] += ` ${line.trim()}`;
    } else {
      para.push(line.trim());
    }
  }
  flush();
  // A paragraph that is only `code` is a formula or a command, so it gets its own box.
  return blocks.map((b) => (b.type === "p" && /^`[^`]+`$/.test(b.text) ? { type: "pre", text: b.text.slice(1, -1) } : b));
}

/** What a voice should say for a block. */
export function spoken(block: Block): string {
  const text = "items" in block ? block.items.join(". ") : block.text;
  return text
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, slug, label) => label || slug.replace(/-/g, " "))
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\s?\[\d+\]/g, "")
    .replace(/[*_`#]/g, "")
    .trim();
}

/** Split a note into its body and its list of sources. */
export function splitSources(markdown: string): { body: string; sources: { title: string; url: string; detail: string }[] } {
  const [body, list = ""] = markdown.split(/^## Sources\s*$/m);
  const sources = list.split("\n").flatMap((line) => {
    const found = /^\s*(?:\d+\.|-)\s+(?:\[(.+)\]\((https?:\/\/[^)\s]+)\)|(.+?))(?:\s+·\s+(.*))?$/.exec(line);
    return found ? [{ title: found[1] ?? found[3], url: found[2] ?? "", detail: found[4] ?? "" }] : [];
  });
  return { body: body.trim(), sources };
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Cut text around the given terms. Odd entries are the terms. */
export function splitTerms(text: string, terms: string[]): string[] {
  const real = terms.filter(Boolean);
  if (!real.length) return [text];
  return text.split(new RegExp(`(?<![\\p{L}\\p{N}])(${real.map(escaped).join("|")})(?![\\p{L}\\p{N}])`, "giu"));
}

/** The question inside something Feynman said, for the big line on the stage. */
export function lastQuestion(text: string): string {
  const sentences = text.match(/[^.!?]+[.!?]+["”’]?|[^.!?]+$/g)?.map((s) => s.trim()) ?? [];
  const question = sentences.filter((s) => /\?["”’]?$/.test(s)).pop();
  if (!question) return sentences.slice(-1)[0] ?? text;
  const short = question.replace(/^[^:]{0,40}:\s+/, "");
  return short[0].toUpperCase() + short.slice(1);
}
