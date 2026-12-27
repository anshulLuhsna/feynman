"use client";

import { useEffect, useMemo, useState } from "react";
import { Alert, Badge, Button, ButtonLink, CARD, Icon, IconLink, Notice, Page, TopBar } from "@/components/ui";
import { Trouble } from "@/components/ui/Trouble";
import { problemOf, type Problem } from "@/lib/problem";
import { Spot } from "@/components/ui/Art";
import { inline } from "@/components/ui/Prose";
import { getFolder, getGraph, getNote } from "@/lib/api";
import type { GraphNode, GraphPayload, Note } from "@/lib/contract";
import { BOX, clusterColors, layout, reviseIn, shortDate, type Place } from "@/lib/graph";
import { count, parseMarkdown, splitSources } from "@/lib/text";
import { useReview } from "@/lib/useReview";

const MASTERY = { mastered: "Mastered", shaky: "Shaky", learning: "Learning" };

export function Knowledge() {
  const [graph, setGraph] = useState<GraphPayload | null>(null);
  const [folder, setFolder] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"graph" | "list">("graph");
  const [error, setError] = useState<Problem | null>(null);
  const [closed, setClosed] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("note");
    getGraph()
      .then((found) => {
        setGraph(found);
        const degree = (slug: string) => found.links.filter((l) => l.source === slug || l.target === slug).length;
        const real = found.nodes.filter((n) => !n.stub).sort((a, b) => degree(b.slug) - degree(a.slug));
        setPicked(found.nodes.find((n) => n.slug === wanted)?.slug ?? real[0]?.slug ?? null);
      })
      .catch((problem) => setError(problemOf(problem)));
    getFolder().then((f) => setFolder(f.path)).catch(() => {}); // only a label
  }, [tries]);
  const retry = () => {
    setError(null);
    setClosed(false);
    setTries(tries + 1);
  };

  const pick = (slug: string) => {
    setPicked(slug);
    window.history.replaceState(null, "", `/knowledge/?note=${encodeURIComponent(slug)}`);
  };

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (node: GraphNode) => words.every((w) => `${node.title} ${node.slug} ${node.cluster}`.toLowerCase().includes(w));
  const nodes = graph?.nodes.filter(matches) ?? [];
  const chosen = graph?.nodes.find((n) => n.slug === picked);

  if (error || (graph && !graph.nodes.length)) {
    return (
      <Page>
        <TopBar context="Your knowledge" home />
        <Notice art={<Spot name="empty" className="w-full" />} title={error ? "Your notes did not load" : "Nothing here yet"}>
          <p className="m-0 text-[17px] text-mute">{error?.message ?? "Every topic you finish becomes a note here, linked to related ones."}</p>
          <div className="flex flex-wrap justify-center gap-2.5">
            {error && <Button kind="primary" icon="refresh" onClick={retry}>Try again</Button>}
            <ButtonLink href="/" kind={error ? "secondary" : "primary"} after="arrow">Learn something</ButtonLink>
          </div>
          <Trouble problem={closed ? null : error} onRetry={retry} onClose={() => setClosed(true)} />
        </Notice>
      </Page>
    );
  }

  return (
    <Page>
      <TopBar context="Your knowledge" home />
      <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-wrap items-start gap-7 px-8 pb-10 pt-7 max-sm:px-4">
        <aside aria-label="Knowledge folder" className="flex min-w-0 max-w-[300px] flex-[1_1_260px] flex-col gap-3.5 max-[720px]:max-w-none">
          <label className="flex h-11 items-center gap-2 rounded-xl border border-edge bg-card px-3 text-mute focus-within:border-blue">
            <Icon name="search" size={18} />
            <input
              type="search"
              placeholder="Search notes"
              aria-label="Search notes"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="min-w-0 flex-1 border-0 bg-transparent text-[15px] text-ink outline-none"
            />
          </label>
          <div className="flex items-center justify-between gap-2 px-1 text-[13px] text-mute">
            <span title={folder} className="truncate font-mono">{folder}</span>
            <span className="flex-none">{graph ? count(graph.nodes.filter((n) => !n.stub).length, "note") : "…"}</span>
          </div>
          <Tree nodes={nodes} picked={picked} onPick={pick} />
          {graph && !nodes.length && <p className="m-0 px-1 text-[14px] text-mute">No note matches “{query}”.</p>}
        </aside>

        <section aria-label="Graph" className="flex min-w-0 flex-[999_1_480px] flex-col gap-4 max-sm:flex-[999_1_280px]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="m-0 text-[28px] leading-[1.3]">Knowledge</h1>
            <div role="tablist" aria-label="View" className="inline-flex gap-1 rounded-xl bg-sand p-1">
              {(["graph", "list"] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={view === id}
                  onClick={() => setView(id)}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg border-0 px-3.5 text-[14px] font-semibold ${
                    view === id ? "bg-card text-ink shadow-soft" : "bg-transparent text-ink2"
                  }`}
                >
                  <Icon name={id === "graph" ? "graph" : "file"} />
                  {id === "graph" ? "Graph" : "List"}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-stretch gap-5 max-[1200px]:flex-col">
            <div className="flex min-w-0 flex-1 flex-col gap-4">
              {graph && (view === "graph"
                ? <Graph graph={graph} picked={picked} faded={(n) => !matches(n)} onPick={pick} />
                : <List nodes={nodes} picked={picked} onPick={pick} />)}
            </div>
            {chosen && (chosen.stub ? <Stub node={chosen} /> : <Preview key={chosen.slug} node={chosen} onPick={pick} />)}
          </div>
        </section>
      </main>
    </Page>
  );
}

/** Notes grouped by folder, in the order of the biggest folder first. */
function groups(nodes: GraphNode[]): [string, GraphNode[]][] {
  const found = new Map<string, GraphNode[]>();
  nodes.forEach((n) => {
    const name = n.path.includes("/") ? n.path.split("/")[0] : n.cluster.toLowerCase().replace(/\s+/g, "-");
    found.set(name, [...(found.get(name) ?? []), n]);
  });
  return [...found]
    .map(([name, list]): [string, GraphNode[]] => [name, list.sort((a, b) => +a.stub - +b.stub || a.slug.localeCompare(b.slug))])
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
}

function Tree({ nodes, picked, onPick }: { nodes: GraphNode[]; picked: string | null; onPick: (slug: string) => void }) {
  const [closed, setClosed] = useState<string[]>([]);
  const row = "flex w-full items-center gap-2 min-h-9 rounded-lg border-0 text-left text-[14px]";
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {groups(nodes).map(([name, list]) => (
        <li key={name} className="contents">
          <button
            type="button"
            aria-expanded={!closed.includes(name)}
            onClick={() => setClosed((old) => (old.includes(name) ? old.filter((x) => x !== name) : [...old, name]))}
            className={`${row} bg-transparent px-2.5 font-semibold text-ink2 hover:bg-sand`}
          >
            <Icon name="folder" />
            <span className="truncate">{name}</span>
          </button>
          {!closed.includes(name) && list.map((node) => {
            const on = node.slug === picked;
            return (
              <button
                key={node.slug}
                type="button"
                aria-current={on ? "page" : undefined}
                onClick={() => onPick(node.slug)}
                className={`${row} pl-7 pr-2.5 font-mono ${on ? "bg-blue-tint font-semibold text-blue-deep" : "bg-transparent font-medium text-ink2 hover:bg-sand"}`}
              >
                <Icon name="file" />
                <span className="truncate">{node.slug}.md</span>
                <span className="ml-auto pl-1 text-[12px] text-mute">{node.stub ? "stub" : (node.score ?? "")}</span>
              </button>
            );
          })}
        </li>
      ))}
    </ul>
  );
}

function Graph({ graph, picked, faded, onPick }: {
  graph: GraphPayload;
  picked: string | null;
  faded: (node: GraphNode) => boolean;
  onPick: (slug: string) => void;
}) {
  const places = useMemo(() => layout(graph.nodes, graph.links), [graph]);
  const colors = useMemo(() => clusterColors(graph.nodes), [graph]);
  const touching = (l: { source: string; target: string }) => l.source === picked || l.target === picked;
  const links = [...graph.links].sort((a, b) => +touching(b) - +touching(a)); // the picked note's lines first, as designed
  const seen = new Set<string>();
  return (
    <>
      <div className={`${CARD} p-4`}>
        <svg role="group" aria-label="Knowledge graph" viewBox={`${BOX.x} ${BOX.y} ${BOX.width} ${BOX.height}`} width="100%" className="block">
          {links.map((link) => {
            const pair = [link.source, link.target].sort().join(" ");
            const a = places.get(link.source);
            const b = places.get(link.target);
            if (!a || !b || seen.has(pair)) return null;
            seen.add(pair);
            const on = touching(link);
            return (
              <path key={pair} d={`M${a.x} ${a.y} L ${b.x} ${b.y}`} stroke={on ? "var(--blue)" : "var(--edge)"} strokeWidth={on ? 1.8 : 1.2} opacity={on ? 0.8 : 0.5} />
            );
          })}
          {graph.nodes.map((node) => (
            <Dot
              key={node.slug}
              node={node}
              at={places.get(node.slug)!}
              color={colors.get(node.cluster)!}
              on={node.slug === picked}
              faded={faded(node)}
              onPick={() => onPick(node.slug)}
            />
          ))}
        </svg>
      </div>
      <div className="flex flex-wrap gap-4 text-[13px] text-mute">
        {[...colors].map(([name, [fill, stroke]]) => (
          <span key={name} className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full border-[1.5px]" style={{ background: fill, borderColor: stroke }} />
            {name}
          </span>
        ))}
      </div>
    </>
  );
}

function Dot({ node, at, color, on, faded, onPick }: {
  node: GraphNode;
  at: Place;
  color: string[];
  on: boolean;
  faded: boolean;
  onPick: () => void;
}) {
  const title = node.title.length > 26 ? `${node.title.slice(0, 25).trimEnd()}…` : node.title;
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={node.title}
      aria-pressed={on}
      opacity={faded ? 0.25 : 1}
      onClick={onPick}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onPick();
      }}
      className="group cursor-pointer outline-none"
    >
      <title>{node.title}</title>
      <circle cx={at.x} cy={at.y} r="36" fill="none" stroke="var(--blue)" strokeWidth="1.5" className={on ? "opacity-[0.35]" : "opacity-0 group-hover:opacity-20 group-focus-visible:opacity-60"} />
      {on ? (
        <>
          <circle cx={at.x} cy={at.y} r="26" fill="var(--blue)" stroke="var(--blue)" strokeWidth="1.6" />
          <path d={`M${at.x} ${at.y} c2 -5 4 -5 6 0 s4 5 6 0 s4 -5 6 0 s4 5 6 0`} stroke="#FFFFFF" strokeWidth="2" fill="none" strokeLinecap="round" transform="translate(-12 0)" />
        </>
      ) : (
        <circle cx={at.x} cy={at.y} r="15" fill={color[0]} stroke={color[1]} strokeWidth="1.6" strokeDasharray={node.stub ? "3 3" : undefined} />
      )}
      <text
        x={at.x}
        y={at.y + (on ? 48 : 37)}
        textAnchor="middle"
        fontSize={on ? 18 : 16}
        fontWeight={on ? 700 : 500}
        fill={on ? "var(--ink)" : "var(--ink2)"}
        stroke="var(--card)"
        strokeWidth="5"
        paintOrder="stroke"
        strokeLinejoin="round"
      >
        {title}
      </text>
    </g>
  );
}

function List({ nodes, picked, onPick }: { nodes: GraphNode[]; picked: string | null; onPick: (slug: string) => void }) {
  return (
    <ul className={`${CARD} m-0 flex list-none flex-col p-2`}>
      {[...nodes].sort((a, b) => +a.stub - +b.stub || a.title.localeCompare(b.title)).map((node) => (
        <li key={node.slug} className="border-t border-line first:border-t-0">
          <button
            type="button"
            onClick={() => onPick(node.slug)}
            className={`flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border-0 px-3 py-3 text-left ${node.slug === picked ? "bg-blue-tint" : "bg-transparent hover:bg-sand"}`}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[16px] font-semibold text-ink">{node.title}</span>
              <span className="text-[13px] text-mute">{node.cluster}{reviseIn(node.next_review) && ` · ${reviseIn(node.next_review)}`}</span>
            </span>
            {node.stub ? <Badge>No note yet</Badge> : (
              <Badge tone={node.mastery === "mastered" ? "green" : node.mastery === "shaky" ? "amber" : "sand"} icon={node.mastery === "mastered" ? "award" : undefined}>
                {MASTERY[node.mastery]}{node.score != null && ` · ${node.score}`}
              </Badge>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

const PREVIEW = `${CARD} flex min-w-0 flex-[0_0_360px] flex-col gap-[18px] px-[22px] py-5 max-[1200px]:flex-auto`;
const REST = "flex flex-1 flex-col gap-4 border-t border-line pt-4";

function Stub({ node }: { node: GraphNode }) {
  const { begin, busy, trouble } = useReview();
  return (
    <section aria-label="Note preview" className={PREVIEW}>
      <div className="flex flex-col items-start gap-2.5">
        <span className="max-w-full truncate font-mono text-[13px] text-mute">{node.slug}.md</span>
        <Badge>No note yet</Badge>
        <h2 className="m-0 text-[24px] leading-[1.3]">{node.title}</h2>
        <p className="m-0 text-[15px] leading-[1.7] text-ink2">One of your notes points here, but you have not explained this topic yet.</p>
      </div>
      <div className={REST}>
        <div className="mt-auto">
          <Button kind="primary" size="small" icon="mic" disabled={busy} onClick={() => begin({ topic: node.title })}>
            {busy ? "Starting…" : "Learn this"}
          </Button>
        </div>
        {trouble}
      </div>
    </section>
  );
}

/** The start of a note, next to the graph. The whole note is one click away. */
function Preview({ node, onPick }: { node: GraphNode; onPick: (slug: string) => void }) {
  const [note, setNote] = useState<Note | null>(null);
  const [failed, setFailed] = useState("");
  const load = () => {
    setFailed("");
    getNote(node.slug).then(setNote).catch((problem) => setFailed(problemOf(problem).message));
  };
  const { begin, busy, trouble } = useReview();
  useEffect(load, [node.slug]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!note) {
    return (
      <section aria-label="Note preview" className={`${PREVIEW} min-h-[320px] items-start text-[15px] text-mute`}>
        {failed ? <><Alert>{failed}</Alert><Button size="small" icon="refresh" onClick={load}>Try again</Button></> : "Opening the note…"}
      </section>
    );
  }

  const blocks = parseMarkdown(splitSources(note.markdown).body).filter((b) => b.type !== "h1");
  const lead = blocks[0]?.type === "p" ? blocks[0].text : "";
  const lines = blocks.slice(lead ? 1 : 0).flatMap((b) => ("items" in b ? b.items : b.type === "p" ? [b.text] : []));
  const mastered = node.mastery === "mastered";
  const revise = reviseIn(note.frontmatter.next_review);
  return (
    <section aria-label="Note preview" className={PREVIEW}>
      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-mono text-[13px] text-mute">{note.path}</span>
          <IconLink icon="out" label="Open full note" size="h-9 w-9 flex-none" href={`/note/?slug=${node.slug}`} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={mastered ? "green" : node.mastery === "shaky" ? "amber" : "sand"} icon={mastered ? "award" : "flag"}>
            {MASTERY[node.mastery]}
            {mastered && note.frontmatter.mastered ? ` ${shortDate(note.frontmatter.mastered)}` : ""}
            {node.score != null && ` · ${node.score}`}
          </Badge>
          {revise && <Badge icon="replay">{revise}</Badge>}
        </div>
        <h2 className="m-0 text-[24px] leading-[1.3]">{node.title}</h2>
        {lead && <p className="m-0 text-[16px] font-semibold leading-[1.65] text-ink">{inline(lead, "panel")}</p>}
        {lines.length > 0 && (
          <div className="line-clamp-4 text-[15px] leading-[1.7] text-ink2">
            {lines.map((line, i) => <p key={i} className="m-0">{inline(line, "panel")}</p>)}
          </div>
        )}
      </div>
      <div className={REST}>
        {note.linked_from.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-bold text-ink">Linked from</span>
            <div className="flex flex-wrap gap-1.5">
              {note.linked_from.map((l) => <Badge key={l.slug} tone="blue" icon="link" onClick={() => onPick(l.slug)}>{l.slug}</Badge>)}
            </div>
          </div>
        )}
        <div className="mt-auto flex flex-wrap gap-2.5">
          <Button kind="primary" size="small" icon="mic" disabled={busy} onClick={() => begin({ note_slug: node.slug, mode: "talk" })}>Talk it through</Button>
          <Button size="small" disabled={busy} onClick={() => begin({ note_slug: node.slug, mode: "test" })}>Test me</Button>
          <ButtonLink kind="quiet" size="small" icon="book" href={`/doc/?note=${node.slug}`}>Read</ButtonLink>
        </div>
        {trouble}
      </div>
    </section>
  );
}
