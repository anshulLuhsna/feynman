import { Badge, CARD } from "@/components/ui";
import type { Progress, Score } from "@/lib/contract";
import { PARTS } from "@/lib/settings";

export const LEVEL = { low: "Low", medium: "Medium", hard: "Hard" };

export function Parts({ score, tone, grid }: { score: Score; tone: "blue" | "green"; grid: string }) {
  return (
    <div className={`grid ${grid}`}>
      {PARTS.map(({ id, name }) => (
        <div key={id} className="flex min-w-0 flex-col gap-1.5">
          <div className="flex justify-between gap-2 text-[13px]">
            <span className="font-semibold text-ink2">{name}</span>
            <span className="whitespace-nowrap text-ink">{score.parts[id] ?? 0} <span className="text-mute">· {score.weights[id]}%</span></span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-sand">
            <div className={`h-full rounded-full transition-[width] duration-700 ${tone === "blue" ? "bg-blue" : "bg-green"}`} style={{ width: `${score.parts[id] ?? 0}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** The live score at the top of the test. */
export function Understanding({ progress }: { progress: Progress }) {
  const { total, line, strictness, n, of, answered } = progress;
  return (
    <div className={`${CARD} flex flex-col gap-4 p-5`}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <span className="text-[13px] font-semibold text-mute">Understanding</span>
          <span className="text-[15px] text-mute">
            <span className="text-[32px] font-bold leading-[1.2] text-ink">{total}</span> of {line} needed
          </span>
        </div>
        <Badge icon="sliders">Strictness: {LEVEL[strictness]}</Badge>
      </div>
      <div role="progressbar" aria-label="Understanding" aria-valuenow={total} aria-valuemin={0} aria-valuemax={100} className="relative h-3.5 rounded-full bg-sand">
        <div className="absolute inset-y-0 left-0 rounded-full bg-blue transition-[width] duration-700" style={{ width: `${total}%` }} />
        <div aria-hidden="true" className="absolute -bottom-[5px] -top-[5px] w-0.5 bg-ink" style={{ left: `${line}%` }} />
      </div>
      <div className="flex justify-between gap-3 text-[13px] text-mute">
        <span>{answered >= of ? `All ${of} questions answered` : `Question ${n} of about ${of}`}</span>
        <span>Mastery line at {line}</span>
      </div>
      <div aria-hidden="true" className="flex gap-1">
        {Array.from({ length: of }, (_, i) => (
          <span key={i} className={`h-2 flex-1 rounded-full border ${i < answered ? "border-blue bg-blue" : i === answered ? "border-blue bg-blue-tint" : "border-line bg-sand"}`} />
        ))}
      </div>
      <div className="border-t border-line pt-3.5">
        <Parts score={progress} tone="blue" grid="gap-x-5 gap-y-3.5 [grid-template-columns:repeat(auto-fit,minmax(min(140px,100%),1fr))]" />
      </div>
    </div>
  );
}
