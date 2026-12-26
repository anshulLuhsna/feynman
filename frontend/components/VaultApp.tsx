"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { GraphView } from "@/components/GraphView";
import { Markdown } from "@/components/Markdown";
import { createSession, getGraph, getNote } from "@/lib/api";
import type { GraphPayload, Note } from "@/lib/contract";

export function VaultApp() {
  const [graph, setGraph] = useState<GraphPayload | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getGraph()
      .then(setGraph)
      .catch((err: Error) => setError(err.message));
  }, []);

  async function open(slug: string) {
    setNote(await getNote(slug));
  }

  async function reinterview(slug: string) {
    const session = await createSession({ note_slug: slug });
    window.location.href = `/?session=${session.id}`;
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-8 px-5 py-8">
      <header className="flex items-end justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.28em] text-amber">Knowledge vault</p>
          <h1 className="font-display text-5xl">What you can actually explain</h1>
        </div>
        <Link href="/" className="rounded-full border border-amber/40 px-4 py-2 text-sm text-amber">
          Back to the board
        </Link>
      </header>
      {error && <p className="text-rust">{error}</p>}
      {graph && <GraphView nodes={graph.nodes} links={graph.links} onSelect={(slug) => void open(slug)} />}
      {note && (
        <section className="chalk-panel rounded-[28px] p-8">
          <p className="text-sm uppercase tracking-[0.2em] text-amber">{String(note.frontmatter.cluster || "")}</p>
          <h2 className="font-display text-4xl">{String(note.frontmatter.title || note.slug)}</h2>
          <p className="mt-2 text-dust">
            Mastery {String(note.frontmatter.mastery || "learning")} · next review {String(note.frontmatter.next_review || "")}
          </p>
          <div className="mt-6">
            <Markdown text={note.markdown} onWikiLink={(slug) => void open(slug)} />
          </div>
          <button
            onClick={() => void reinterview(note.slug)}
            className="mt-6 rounded-full bg-amber px-5 py-2 font-semibold text-ink"
          >
            Re-interview
          </button>
        </section>
      )}
    </main>
  );
}
