"use client";

import { useEffect, useMemo, useState } from "react";
import type { GraphLink, GraphNode } from "@/lib/contract";

const COLOR: Record<string, string> = {
  mastered: "#8aa37a",
  shaky: "#e2b657",
  learning: "#c4622d",
};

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
      nodes.map((node, index) => ({
        ...node,
        x: 280 + Math.cos((index / Math.max(nodes.length, 1)) * Math.PI * 2) * 140,
        y: 160 + Math.sin((index / Math.max(nodes.length, 1)) * Math.PI * 2) * 90,
        vx: 0,
        vy: 0,
      })),
    [nodes],
  );

  useEffect(() => {
    let frame = 0;
    let current = seeded.map((node) => ({ ...node }));
    const tick = () => {
      for (let i = 0; i < current.length; i += 1) {
        for (let j = i + 1; j < current.length; j += 1) {
          const a = current[i];
          const b = current[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dist = Math.hypot(dx, dy) || 0.1;
          const force = 900 / (dist * dist);
          a.vx += (dx / dist) * force;
          a.vy += (dy / dist) * force;
          b.vx -= (dx / dist) * force;
          b.vy -= (dy / dist) * force;
        }
      }
      for (const link of links) {
        const a = current.find((node) => node.slug === link.source);
        const b = current.find((node) => node.slug === link.target);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        a.vx += dx * 0.01;
        a.vy += dy * 0.01;
        b.vx -= dx * 0.01;
        b.vy -= dy * 0.01;
      }
      current = current.map((node) => {
        const x = Math.min(520, Math.max(40, node.x + node.vx * 0.08 + (280 - node.x) * 0.01));
        const y = Math.min(300, Math.max(40, node.y + node.vy * 0.08 + (170 - node.y) * 0.01));
        return { ...node, x, y, vx: node.vx * 0.8, vy: node.vy * 0.8 };
      });
      setPoints(current);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [links, seeded]);

  return (
    <svg viewBox="0 0 560 340" className="h-[340px] w-full rounded-2xl bg-[#16130f]">
      {links.map((link) => {
        const a = points.find((node) => node.slug === link.source);
        const b = points.find((node) => node.slug === link.target);
        if (!a || !b) return null;
        return <line key={`${link.source}-${link.target}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#5c5144" />;
      })}
      {points.map((node) => (
        <g key={node.slug} className="cursor-pointer" onClick={() => onSelect(node.slug)}>
          <circle cx={node.x} cy={node.y} r="16" fill={COLOR[node.mastery] || "#cbbfa8"} />
          <text x={node.x} y={node.y + 32} textAnchor="middle" fill="#f3ead7" fontSize="11">
            {node.title}
          </text>
        </g>
      ))}
    </svg>
  );
}
