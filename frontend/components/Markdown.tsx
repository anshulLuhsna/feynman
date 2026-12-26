export function Markdown({
  text,
  onWikiLink,
}: {
  text: string;
  onWikiLink?: (slug: string) => void;
}) {
  const cleaned = text.replace(/^---[\s\S]*?---\s*/, "").trim();
  const blocks = cleaned.split(/\n{2,}/);
  return (
    <div className="max-w-measure space-y-5 text-[1.075rem] leading-[1.7] text-ink">
      {blocks.map((block, index) => {
        if (block.startsWith("# ")) {
          return (
            <h2 key={index} className="font-display text-3xl font-medium tracking-tight text-ink">
              {block.slice(2)}
            </h2>
          );
        }
        if (block.startsWith("## ")) {
          return (
            <h2 key={index} className="font-display text-[1.85rem] font-medium tracking-tight text-ink">
              {block.slice(3)}
            </h2>
          );
        }
        if (block.startsWith("### ")) {
          return (
            <h3 key={index} className="font-display text-xl font-medium text-ink">
              {block.slice(4)}
            </h3>
          );
        }
        if (/^\d+\.\s/m.test(block) || block.startsWith("- ")) {
          const items = block.split("\n").filter(Boolean);
          const ordered = /^\d+\.\s/.test(items[0] || "");
          const List = ordered ? "ol" : "ul";
          return (
            <List key={index} className={`${ordered ? "list-decimal" : "list-disc"} space-y-2 pl-5 text-ink`}>
              {items.map((item) => (
                <li key={item}>{renderInline(item.replace(/^(\d+\.|-)\s/, ""), onWikiLink)}</li>
              ))}
            </List>
          );
        }
        return (
          <p key={index} className="text-ink">
            {renderInline(block, onWikiLink)}
          </p>
        );
      })}
    </div>
  );
}

function renderInline(text: string, onWikiLink?: (slug: string) => void) {
  const parts = text.split(/(\[\[[^\]]+\]\]|https?:\/\/\S+)/g);
  return parts.map((part, index) => {
    if (part.startsWith("[[") && part.endsWith("]]")) {
      const slug = part.slice(2, -2);
      if (onWikiLink) {
        return (
          <button
            key={index}
            type="button"
            className="text-clay-deep underline decoration-clay/40 underline-offset-4"
            onClick={() => onWikiLink(slug)}
          >
            {slug}
          </button>
        );
      }
      return (
        <span key={index} className="text-clay-deep">
          {slug}
        </span>
      );
    }
    if (part.startsWith("http")) {
      return (
        <a
          key={index}
          href={part}
          className="text-clay-deep underline decoration-clay/40 underline-offset-4"
          target="_blank"
          rel="noreferrer"
        >
          {part}
        </a>
      );
    }
    return <span key={index}>{part}</span>;
  });
}
