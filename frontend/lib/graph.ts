// Graph layout and cluster colours. No React, so it can be tested with node.

import type { GraphLink, GraphNode } from "./contract";

export const BOX = { x: 40, y: 80, width: 860, height: 460 };
export type Place = { x: number; y: number };

/** Fill and stroke for each cluster, biggest cluster first. */
const COLORS = [
  ["var(--blue-tint)", "var(--blue)"],
  ["var(--sand)", "var(--edge)"],
  ["var(--amber-tint)", "var(--amber)"],
  ["var(--green-tint)", "var(--green)"],
  ["var(--info-tint)", "var(--info)"],
  ["var(--red-tint)", "var(--red)"],
];

export function clusterColors(nodes: GraphNode[]): Map<string, string[]> {
  const sizes = new Map<string, number>();
  nodes.forEach((n) => sizes.set(n.cluster, (sizes.get(n.cluster) ?? 0) + 1));
  const order = [...sizes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return new Map(order.map(([name], i) => [name, COLORS[i % COLORS.length]]));
}

/** Number the groups of connected notes, so that separate groups can stay apart. */
function components(nodes: GraphNode[], links: GraphLink[]): Map<string, number> {
  const group = new Map(nodes.map((n, i) => [n.slug, i]));
  for (let changed = true; changed; ) {
    changed = false;
    for (const { source, target } of links) {
      const [a, b] = [group.get(source), group.get(target)];
      if (a === undefined || b === undefined || a === b) continue;
      group.set(source, Math.min(a, b));
      group.set(target, Math.min(a, b));
      changed = true;
    }
  }
  return group;
}

/** A small force layout. The same notes always give the same picture. */
export function layout(nodes: GraphNode[], links: GraphLink[]): Map<string, Place> {
  const wide = 1.7; // spread sideways, since the box is wider than it is tall
  const group = components(nodes, links);
  const ordered = [...nodes].sort((a, b) => group.get(a.slug)! - group.get(b.slug)!);
  const points = ordered.map((node, i) => {
    const angle = i * 2.399963; // the golden angle fills a disc evenly
    const radius = 60 * Math.sqrt(i + 0.5);
    return { slug: node.slug, group: group.get(node.slug), x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
  });
  const at = new Map(points.map((p, i) => [p.slug, i]));
  const edges = links.flatMap((l) => {
    const a = at.get(l.source);
    const b = at.get(l.target);
    return a === undefined || b === undefined || a === b ? [] : [[a, b]];
  });
  for (let step = 0; step < 400; step++) {
    const heat = 14 * (1 - step / 400) + 0.2;
    const moves = points.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const dx = points[i].x - points[j].x || 0.01;
        const dy = points[i].y - points[j].y || 0.01;
        const far = Math.hypot(dx, dy);
        const push = (points[i].group === points[j].group ? 16000 : 60000) / (far * far) + (far < 110 ? 6 : 0);
        moves[i].x += (dx / far) * push;
        moves[i].y += (dy / far) * push;
        moves[j].x -= (dx / far) * push;
        moves[j].y -= (dy / far) * push;
      }
      const pull = 0.018;
      moves[i].x -= points[i].x * pull;
      moves[i].y -= points[i].y * pull;
    }
    for (const [a, b] of edges) {
      const dx = points[a].x - points[b].x;
      const dy = points[a].y - points[b].y;
      const far = Math.hypot(dx, dy) || 0.01;
      const pull = (far - 130) * 0.06;
      moves[a].x -= (dx / far) * pull;
      moves[a].y -= (dy / far) * pull;
      moves[b].x += (dx / far) * pull;
      moves[b].y += (dy / far) * pull;
    }
    points.forEach((p, i) => {
      const size = Math.hypot(moves[i].x, moves[i].y) || 1;
      const go = Math.min(size, heat) / size;
      p.x += moves[i].x * go;
      p.y += moves[i].y * go;
    });
  }
  const xs = points.map((p) => p.x * wide);
  const ys = points.map((p) => p.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // Fit inside the box, with room for the labels at the sides and underneath.
  const inner = { x: BOX.x + 90, y: BOX.y + 45, width: BOX.width - 180, height: BOX.height - 100 };
  const scaleX = Math.min(1.6, inner.width / Math.max(1, right - left));
  const scaleY = Math.min(1.6, inner.height / Math.max(1, bottom - top));
  return new Map(points.map((p) => [p.slug, {
    x: Math.round(inner.x + inner.width / 2 + (p.x * wide - (left + right) / 2) * scaleX),
    y: Math.round(inner.y + inner.height / 2 + (p.y - (top + bottom) / 2) * scaleY),
  }]));
}

export function shortDate(value: unknown): string {
  const [year, month, day] = String(value ?? "").split("-").map(Number);
  if (!year || !month || !day) return "";
  return new Date(year, month - 1, day).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** "Revise in 7 days", from an ISO date. */
export function reviseIn(value: unknown, today = new Date()): string {
  const [year, month, day] = String(value ?? "").split("-").map(Number);
  if (!year || !month || !day) return "";
  const days = Math.round((Date.UTC(year, month - 1, day) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 864e5);
  if (days < 1) return days ? "Revision is due" : "Revise today";
  return days === 1 ? "Revise tomorrow" : `Revise in ${days} days`;
}
