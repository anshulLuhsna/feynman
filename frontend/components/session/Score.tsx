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

/** How far into the test we are. The score itself waits for the results. */
export function TestProgress({ progress }: { progress: Progress }) {
  const { strictness, n, of, answered } = progress;
  return (
    <div className={`${CARD} flex flex-col gap-3 px-5 py-4`}>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[15px] font-semibold text-ink">
          {answered >= of ? `All ${of} questions answered` : <>Question {n} <span className="font-medium text-mute">of about {of}</span></>}
        </span>
        <Badge icon="sliders">Strictness: {LEVEL[strictness]}</Badge>
      </div>
      <div aria-hidden="true" className="flex gap-1">
        {Array.from({ length: of }, (_, i) => (
          <span key={i} className={`h-2 flex-1 rounded-full border ${i < answered ? "border-blue bg-blue" : i === answered ? "border-blue bg-blue-tint" : "border-line bg-sand"}`} />
        ))}
      </div>
    </div>
  );
}
