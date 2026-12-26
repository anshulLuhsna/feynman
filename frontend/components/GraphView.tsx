"use client";

import { useEffect, useMemo, useState } from "react";
import type { GraphLink, GraphNode } from "@/lib/contract";

const COLOR: Record<string, string> = {
  mastered: "#8aa37a",
  shaky: "#e2b657",
  learning: "#c4622d",
};

const WIDTH = 640;
const HEIGHT = 380;
const REST = 150;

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

  const seeded = useMemo(
    () =>
      nodes.map((node, index) => {
        const angle = (index / Math.max(nodes.length, 1)) * Math.PI * 2 - Math.PI / 2;
        return {
          ...node,
          x: WIDTH / 2 + Math.cos(angle) * 170,
          y: HEIGHT / 2 + Math.sin(angle) * 110,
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
          const force = 4200 / (dist * dist);
          a.vx += (dx / dist) * force;
          a.vy += (dy / dist) * force;
          b.vx -= (dx / dist) * force;
          b.vy -= (dy / dist) * force;
          if (dist < 72) {
            const push = (72 - dist) * 0.08;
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
        const x = Math.min(WIDTH - 56, Math.max(56, node.x + node.vx * 0.12 + (WIDTH / 2 - node.x) * 0.004));
        const y = Math.min(HEIGHT - 48, Math.max(40, node.y + node.vy * 0.12 + (HEIGHT / 2 - node.y) * 0.004));
        return { ...node, x, y, vx: node.vx * 0.72, vy: node.vy * 0.72 };
      });
      setPoints(current);
      if (ticks < 180) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [links, seeded]);

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-[380px] w-full rounded-2xl bg-[#16130f]">
      {links.map((link) => {
        const a = points.find((node) => node.slug === link.source);
        const b = points.find((node) => node.slug === link.target);
        if (!a || !b) return null;
        return <line key={`${link.source}-${link.target}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#5c5144" />;
      })}
      {points.map((node) => (
        <g key={node.slug} className="cursor-pointer" onClick={() => onSelect(node.slug)}>
          <circle cx={node.x} cy={node.y} r="18" fill={COLOR[node.mastery] || "#cbbfa8"} />
          <text x={node.x} y={node.y + 36} textAnchor="middle" fill="#f3ead7" fontSize="12">
            {node.title}
          </text>
        </g>
      ))}
    </svg>
  );
}
