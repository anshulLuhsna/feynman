"use client";

import { useEffect, useMemo, useState } from "react";
import type { GraphLink, GraphNode } from "@/lib/contract";

const COLOR: Record<string, string> = {
  mastered: "#6F7F62",
  shaky: "#C4A574",
  learning: "#D97757",
};

const WIDTH = 720;
const HEIGHT = 460;
const REST = 196;

type Point = GraphNode & { x: number; y: number; vx: number; vy: number };

export function GraphView({
  nodes,
  links,
  onSelect,
}: {
  nodes: GraphNode[];
  links: GraphLink[];
  onSelect: (slug: string) => void;
}) {
  const [points, setPoints] = useState<Point[]>([]);
  const labels = useMemo(() => layoutLabels(points), [points]);

  const seeded = useMemo(
    () =>
      nodes.map((node, index) => {
        const angle = (index / Math.max(nodes.length, 1)) * Math.PI * 2 - Math.PI / 2;
        return {
          ...node,
          x: WIDTH / 2 + Math.cos(angle) * 210,
          y: HEIGHT / 2 + Math.sin(angle) * 128,
          vx: 0,
          vy: 0,
        };
      }),
    [nodes],
  );

  useEffect(() => {
    let frame = 0;
    let ticks = 0;
    let current = seeded.map((node) => ({ ...node }));
    const tick = () => {
      ticks += 1;
      for (let i = 0; i < current.length; i += 1) {
        for (let j = i + 1; j < current.length; j += 1) {
          const a = current[i];
          const b = current[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dist = Math.hypot(dx, dy) || 0.1;
          const force = 5200 / (dist * dist);
          a.vx += (dx / dist) * force;
          a.vy += (dy / dist) * force;
          b.vx -= (dx / dist) * force;
          b.vy -= (dy / dist) * force;
          if (dist < 96) {
            const push = (96 - dist) * 0.1;
            a.vx += (dx / dist) * push;
            a.vy += (dy / dist) * push;
            b.vx -= (dx / dist) * push;
            b.vy -= (dy / dist) * push;
          }
        }
      }
      for (const link of links) {
        const a = current.find((node) => node.slug === link.source);
        const b = current.find((node) => node.slug === link.target);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.1;
        const pull = (dist - REST) * 0.012;
        a.vx += (dx / dist) * pull;
        a.vy += (dy / dist) * pull;
        b.vx -= (dx / dist) * pull;
        b.vy -= (dy / dist) * pull;
      }
      current = current.map((node) => {
        const x = Math.min(WIDTH - 78, Math.max(78, node.x + node.vx * 0.12 + (WIDTH / 2 - node.x) * 0.003));
        const y = Math.min(HEIGHT - 64, Math.max(48, node.y + node.vy * 0.12 + (HEIGHT / 2 - node.y) * 0.003));
        return { ...node, x, y, vx: node.vx * 0.72, vy: node.vy * 0.72 };
      });
      setPoints(current);
      if (ticks < 180) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [links, seeded]);

  return (
    <div className="overflow-hidden rounded-[22px] border border-line bg-stone">
      <div className="relative w-full" style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }}>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="absolute inset-0 h-full w-full">
          {links.map((link) => {
            const a = points.find((node) => node.slug === link.source);
            const b = points.find((node) => node.slug === link.target);
            if (!a || !b) return null;
            return (
              <line
                key={`${link.source}-${link.target}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke="#D4CFC3"
                strokeWidth="1.5"
              />
            );
          })}
          {points.map((node, index) => (
            <g key={node.slug} className="cursor-pointer" onClick={() => onSelect(node.slug)}>
              <circle cx={node.x} cy={node.y} r="18" fill={COLOR[node.mastery] || "#C4A574"} />
              <circle cx={node.x} cy={node.y} r="18" fill="none" stroke="#fffaf7" strokeWidth="2" />
            </g>
          ))}
        </svg>
        {points.map((node, index) => (
          <span
            key={`${node.slug}-index`}
            className="pointer-events-none absolute grid h-5 w-5 -translate-x-1/2 -translate-y-1/2 place-items-center text-[11px] font-semibold text-[#fffaf7] sm:hidden"
            style={{
              left: `${(node.x / WIDTH) * 100}%`,
              top: `${(node.y / HEIGHT) * 100}%`,
            }}
          >
            {index + 1}
          </span>
        ))}
        {labels.map((node) => (
          <button
            key={`${node.slug}-label`}
            type="button"
            onClick={() => onSelect(node.slug)}
            className="absolute hidden max-w-[9.5rem] -translate-x-1/2 text-center text-[13px] leading-tight text-ink sm:block"
            style={{
              left: `${(node.x / WIDTH) * 100}%`,
              top: `${(node.labelY / HEIGHT) * 100}%`,
            }}
          >
            {node.title}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-line px-3 py-3 sm:hidden">
        {nodes.map((node, index) => (
          <button
            key={`${node.slug}-chip`}
            type="button"
            onClick={() => onSelect(node.slug)}
            className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-3 py-1.5 text-sm text-ink"
          >
            <span
              className="grid h-5 w-5 place-items-center rounded-full text-[11px] font-semibold text-[#fffaf7]"
              style={{ background: COLOR[node.mastery] || "#C4A574" }}
            >
              {index + 1}
            </span>
            {node.title}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-4 border-t border-line px-4 py-3 text-xs text-mute">
        <Legend color="#6F7F62" label="Mastered" />
        <Legend color="#C4A574" label="Shaky" />
        <Legend color="#D97757" label="Learning" />
      </div>
    </div>
  );
}

function layoutLabels(points: Point[]) {
  const items = points.map((node) => ({
    ...node,
    labelY: node.y + 30,
    width: Math.min(136, Math.max(44, node.title.length * 6.2)),
    height: node.title.length > 22 ? 34 : 18,
  }));
  items.sort((a, b) => a.labelY - b.labelY || a.x - b.x);
  for (let i = 0; i < items.length; i += 1) {
    for (let j = 0; j < i; j += 1) {
      const current = items[i];
      const other = items[j];
      const overlapX = Math.abs(current.x - other.x) < (current.width + other.width) / 2 + 8;
      const overlapY = Math.abs(current.labelY - other.labelY) < (current.height + other.height) / 2 + 4;
      if (overlapX && overlapY) {
        current.labelY = other.labelY + (current.height + other.height) / 2 + 6;
      }
    }
  }
  return items;
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}
