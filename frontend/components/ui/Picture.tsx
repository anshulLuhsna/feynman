"use client";

import { useEffect, useState } from "react";
import type { Visual } from "@/lib/contract";
import { Valley } from "./Art";

const FLOW = [[52, 96], [141, 96], [231, 96], [320, 96]];
const CYCLE = [[186, 38], [292, 100], [186, 162], [80, 100]];

/** Break a label into at most two short lines. */
function lines(label: string): string[] {
  const words = label.split(" ");
  if (label.length <= 11 || words.length < 2) return [label];
  let first = words[0];
  let i = 1;
  while (i < words.length - 1 && `${first} ${words[i]}`.length <= label.length / 2 + 2) first += ` ${words[i++]}`;
  return [first, words.slice(i).join(" ")];
}

/** One scene of a visual. The browser draws it from a few labels, never from markup a model wrote. */
export function Picture({ visual, scene }: { visual: Visual; scene: number }) {
  const now = visual.scenes[scene] ?? visual.scenes[0];
  if (visual.kind === "valley") return <Valley scene={now.focus} />;
  const cycle = visual.kind === "cycle";
  const spots = cycle ? CYCLE : FLOW;
  const lit = Math.min(3, now.focus);
  const caption = `${now.before} ${now.key} ${now.after}`.trim();
  return (
    <svg role="img" aria-label={`${visual.labels.join(", then ")}. ${caption}`} viewBox={cycle ? "0 0 372 200" : "14 52 344 104"} width="100%" className="block overflow-visible">
      {cycle ? (
        <ellipse cx="186" cy="100" rx="106" ry="62" fill="none" stroke="var(--edge)" strokeWidth="1.5" strokeDasharray="4 4" />
      ) : (
        <path d="M52 96 H 320" stroke="var(--edge)" strokeWidth="1.5" strokeDasharray="4 4" />
      )}
      {spots.map(([x, y], i) => {
        const on = i === lit;
        const text = lines(visual.labels[i] ?? "");
        const side = cycle && i % 2 === 1;
        const top = cycle && i === 0;
        const tx = side ? (i === 1 ? x + 26 : x - 26) : x;
        const ty = side ? y + 4 - (text.length - 1) * 7 : top ? y - 24 - (text.length - 1) * 14 : y + 36;
        return (
          <g key={i}>
            <circle cx={x} cy={y} r="18" fill={on ? "var(--blue-tint)" : "var(--card)"} stroke={on ? "var(--blue)" : "var(--edge)"} strokeWidth={on ? 2 : 1.5} className="transition-all duration-500" />
            <text x={x} y={y + 4.5} textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--mute)" opacity={on ? 0 : 1}>{i + 1}</text>
            {text.map((line, n) => (
              <text key={n} x={tx} y={ty + n * 14} textAnchor={side ? (i === 1 ? "start" : "end") : "middle"} fontSize="12" fontWeight={on ? 600 : 400} fill={on ? "var(--blue-deep)" : "var(--mute)"}>
                {line}
              </text>
            ))}
          </g>
        );
      })}
      <g className="transition-transform duration-700 ease-[cubic-bezier(0.2,0,0,1)]" style={{ transform: `translate(${spots[lit][0]}px, ${spots[lit][1]}px)` }}>
        <circle r="9" fill="var(--blue)" />
        <circle r="9" fill="none" stroke="var(--card)" strokeWidth="2" />
      </g>
    </svg>
  );
}

/** The figure inside a doc or a note. It loops through the scenes without sound. */
export function Figure({ visual, still, caption, className }: { visual: Visual; still: boolean; caption?: boolean; className: string }) {
  const valley = visual.kind === "valley";
  const last = valley ? 2 : visual.scenes.length - 1;
  const [scene, setScene] = useState(last);
  useEffect(() => {
    if (still || valley) return;
    const timer = setInterval(() => setScene((old) => (old + 1) % visual.scenes.length), 2600);
    return () => clearInterval(timer);
  }, [still, valley, visual.scenes.length]);
  return (
    <figure className={`rounded-xl bg-sand ${className}`}>
      <Picture visual={visual} scene={scene} />
      {caption && (
        <figcaption className="text-[14px] text-mute">
          {valley
            ? "Each step goes opposite the slope. Steps shrink near the bottom because the ground is flatter there."
            : `${visual.title}: ${visual.labels.join(", ")}.`}
        </figcaption>
      )}
    </figure>
  );
}
