import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import type { Block } from "@/lib/text";
import { Icon } from "./Icon";

type Style = "doc" | "note" | "panel";

const LOOK: Record<Style, Record<"h2" | "h3" | "p" | "list", string>> = {
  doc: {
    h2: "mb-0 mt-4 text-[24px] leading-[1.35]",
    h3: "mb-0 mt-2 text-[19px] leading-[1.4]",
    p: "m-0 text-[18px] leading-[1.75] text-ink2 [text-wrap:pretty]",
    list: "m-0 flex flex-col gap-1.5 pl-[22px] text-[18px] leading-[1.7] text-ink2",
  },
  note: {
    h2: "mb-0 mt-5 text-[28px] leading-[1.3]",
    h3: "mb-0 mt-2 text-[20px] leading-[1.35]",
    p: "m-0 text-[18px] leading-[1.75] text-ink2 [text-wrap:pretty]",
    list: "m-0 flex flex-col gap-1.5 pl-[22px] text-[18px] leading-[1.7] text-ink2",
  },
  panel: {
    h2: "mb-0 mt-1.5 !font-sans text-[18px] !font-bold leading-[1.35] !tracking-normal",
    h3: "mb-0 mt-1 text-[16px] leading-[1.35]",
    p: "m-0 text-[15px] leading-[1.7] text-ink2",
    list: "m-0 flex flex-col gap-1 pl-5 text-[15px] leading-[1.6] text-ink2",
  },
};

/** `[1]`, `[[slug]]`, `**bold**`, `code` and links. Anything else is plain text, so notes cannot inject markup. */
export function inline(text: string, style: Style, cites = 0): ReactNode[] {
  const parts = text.split(/(\[\[[^\]]+\]\]|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|\s?\[\d+\]|\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    let found: RegExpExecArray | null;
    if ((found = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/.exec(part))) {
      const slug = found[1].trim().toLowerCase().replace(/\s+/g, "-");
      return (
        <Link key={i} href={`/note/?slug=${encodeURIComponent(slug)}`} className={`border-blue font-semibold no-underline ${style === "panel" ? "border-b" : "border-b-[1.5px]"}`}>
          {found[2] ?? found[1]}
        </Link>
      );
    }
    if ((found = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(part))) {
      return <a key={i} href={found[2]} target="_blank" rel="noreferrer" className="font-semibold no-underline">{found[1]}</a>;
    }
    if ((found = /^\s?\[(\d+)\]$/.exec(part))) {
      if (!cites || +found[1] > cites) return null;
      return (
        <sup key={i} className="static align-super text-[smaller] leading-[inherit]">
          <a href="#src" aria-label={`Source ${found[1]}`} className="px-0.5 text-[12px] font-semibold no-underline">[{found[1]}]</a>
        </sup>
      );
    }
    if (part.startsWith("**") && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (/^`[^`]+`$/.test(part)) {
      return <code key={i} className="rounded-[4px] bg-sand px-1 font-mono text-[0.88em]">{part.slice(1, -1)}</code>;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

/**
 * Blocks in one of the design's three text styles. `reading` is the block being read aloud,
 * and `after` places something, such as a figure, behind a block.
 */
export function Prose({ blocks, style, cites, reading, after, first = 0 }: {
  blocks: Block[];
  style: Style;
  cites?: number;
  reading?: number;
  after?: { index: number; node: ReactNode };
  first?: number;
}) {
  const look = LOOK[style];
  return blocks.map((block, n) => {
    const i = first + n;
    const read = reading === i ? "rounded-[4px] bg-blue-tint shadow-[0_0_0_6px_var(--blue-tint)] transition-colors" : "";
    let node: ReactNode;
    if ("items" in block) {
      const List = block.type;
      node = (
        <List className={`${look.list} ${block.type === "ol" ? "list-decimal" : "list-disc"} ${read}`}>
          {block.items.map((item, k) => <li key={k}>{inline(item, style, cites)}</li>)}
        </List>
      );
    } else if (block.type === "h1" || block.type === "h2") {
      node = <h2 id={`s${i}`} className={`${look.h2} scroll-mt-6 ${read}`}>{inline(block.text, style)}</h2>;
    } else if (block.type === "h3") {
      node = <h3 className={`${look.h3} ${read}`}>{inline(block.text, style)}</h3>;
    } else if (block.type === "pre") {
      node = <pre className={`m-0 overflow-x-auto rounded-xl bg-sand px-[18px] py-4 font-mono text-[15px] leading-[1.6] text-ink ${read}`}>{block.text}</pre>;
    } else if (block.type === "quote") {
      node = style === "doc" ? (
        <blockquote className={`mx-0 mb-0 mt-2 flex gap-3 rounded-xl bg-info-tint px-5 py-[18px] text-[17px] leading-[1.6] text-info ${reading === i ? "ring-2 ring-info" : ""}`}>
          <Icon name="mic" size={20} />
          <span>{inline(block.text, style, cites)}</span>
        </blockquote>
      ) : (
        <blockquote className={`m-0 bg-blue-tint text-ink ${style === "note" ? "rounded-[16px] px-[22px] py-[18px] text-[18px] leading-[1.6]" : "rounded-xl px-4 py-3 text-[15px] leading-[1.6]"} ${reading === i ? "ring-2 ring-blue" : ""}`}>
          {inline(block.text, style)}
        </blockquote>
      );
    } else {
      node = <p className={`${look.p} ${read}`}>{inline(block.text, style, cites)}</p>;
    }
    return (
      <Fragment key={i}>
        {node}
        {after?.index === i && after.node}
      </Fragment>
    );
  });
}
