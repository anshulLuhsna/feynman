export function Markdown({
  text,
  onWikiLink,
}: {
  text: string;
  onWikiLink?: (slug: string) => void;
}) {
  const blocks = text.trim().split(/\n{2,}/);
  return (
    <div className="space-y-4 text-[1.05rem] leading-7 text-chalk">
      {blocks.map((block, index) => {
        if (block.startsWith("## ")) {
          return (
            <h2 key={index} className="font-display text-3xl text-amber">
              {block.slice(3)}
            </h2>
          );
        }
        if (block.startsWith("### ")) {
          return (
            <h3 key={index} className="font-display text-xl text-chalk">
              {block.slice(4)}
            </h3>
          );
        }
        if (/^\d+\.\s/m.test(block) || block.startsWith("- ")) {
          const items = block.split("\n").filter(Boolean);
          return (
            <ul key={index} className="list-disc space-y-2 pl-5 text-dust">
              {items.map((item) => (
                <li key={item}>{renderInline(item.replace(/^(\d+\.|-)\s/, ""), onWikiLink)}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={index} className="text-dust">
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
          <button key={index} type="button" className="text-amber underline" onClick={() => onWikiLink(slug)}>
            {slug}
          </button>
        );
      }
      return (
        <span key={index} className="text-amber">
          {slug}
        </span>
      );
    }
    if (part.startsWith("http")) {
      return (
        <a key={index} href={part} className="text-amber underline" target="_blank" rel="noreferrer">
          {part}
        </a>
      );
    }
    return <span key={index}>{part}</span>;
  });
}
