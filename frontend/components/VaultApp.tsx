"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { GraphView } from "@/components/GraphView";
import { Markdown } from "@/components/Markdown";
import { createSession, getGraph, getNote } from "@/lib/api";
import type { GraphPayload, Note } from "@/lib/contract";
import { isVercelApp } from "@/lib/mode";
import { downloadNote, type StoredNote } from "@/lib/vaultStore";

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
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-10 px-5 py-10 sm:px-8">
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.22em] text-mute">Knowledge vault</p>
          <h1 className="mt-2 font-display text-4xl font-medium tracking-tight sm:text-5xl">What you can actually explain</h1>
        </div>
        <Link href="/" className="btn-ghost w-fit whitespace-nowrap text-sm">
          Back to the board
        </Link>
      </header>
      {error && <p className="text-clay-deep">{error}</p>}
      {graph && <GraphView nodes={graph.nodes} links={graph.links} onSelect={(slug) => void open(slug)} />}
      {note && (
        <section className="paper-panel rounded-[28px] p-7 sm:p-9">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-mute">
            {String(note.frontmatter.cluster || "")}
          </p>
          <h2 className="mt-2 font-display text-4xl font-medium tracking-tight">
            {String(note.frontmatter.title || note.slug)}
          </h2>
          <p className="mt-3 text-mute">
            Mastery {String(note.frontmatter.mastery || "learning")} · next review{" "}
            {String(note.frontmatter.next_review || "")}
          </p>
          <div className="mt-7">
            <Markdown text={note.markdown} onWikiLink={(slug) => void open(slug)} />
          </div>
          <div className="mt-7 flex flex-wrap gap-3">
            <button onClick={() => void reinterview(note.slug)} className="btn-primary">
              Re-interview
            </button>
            {isVercelApp() && (
              <button onClick={() => downloadNote(note as StoredNote)} className="btn-ghost">
                Download note
              </button>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
