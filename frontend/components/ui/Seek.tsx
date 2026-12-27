import { clock } from "@/lib/text";

/** A thin progress line that can also be dragged. */
export function Seek({ time, total, onSeek, track, marks = [] }: {
  time: number;
  total: number;
  onSeek: (to: number) => void;
  track: string;
  marks?: number[];
}) {
  return (
    <div className={`relative h-1 min-h-1 flex-1 rounded-full ${track}`}>
      <div className="h-full rounded-full bg-blue" style={{ width: `${total ? (time / total) * 100 : 0}%` }} />
      {marks.map((mark) => (
        <span
          key={mark}
          aria-hidden="true"
          className={`absolute -top-[3px] h-2.5 w-0.5 rounded-[1px] ${mark < time ? "bg-card" : "bg-edge"}`}
          style={{ left: `${(mark / total) * 100}%` }}
        />
      ))}
      <input
        type="range"
        aria-label="Position"
        aria-valuetext={`${clock(time)} of ${clock(total)}`}
        min={0}
        max={Math.max(1, total)}
        step={0.5}
        value={time}
        onChange={(event) => onSeek(+event.target.value)}
        className="absolute -top-2.5 left-0 m-0 h-6 w-full cursor-pointer opacity-0 focus-visible:opacity-40"
      />
    </div>
  );
}
