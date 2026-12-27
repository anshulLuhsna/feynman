"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Alert, Badge, Button, ButtonLink, CARD, Icon, Notice, Page, TopBar } from "@/components/ui";
import { inPlace, ReadingTrouble, Trouble } from "@/components/ui/Trouble";
import { problemOf, type Problem } from "@/lib/problem";
import { Spot } from "@/components/ui/Art";
import { Figure } from "@/components/ui/Picture";
import { inline, Prose } from "@/components/ui/Prose";
import { getNote } from "@/lib/api";
import type { Note, NoteLink } from "@/lib/contract";
import { parseMarkdown, splitSources, spoken } from "@/lib/text";
import { useNarration } from "@/lib/useNarration";
import { useReview } from "@/lib/useReview";
import { useSettings } from "@/lib/useSettings";

const FACTS = [["mastered", "mastered"], ["score", "score"], ["strictness", "strictness"], ["next_review", "revise"]];

export function NoteView() {
  return (
    <Suspense fallback={<Page><TopBar context="Knowledge" /></Page>}>
      <Loader />
    </Suspense>
  );
}

function Loader() {
  const slug = useSearchParams().get("slug") ?? "";
  const [note, setNote] = useState<Note | null>(null);
  const [error, setError] = useState<Problem | null>(null);
  const [closed, setClosed] = useState(false);
  const [tries, setTries] = useState(0);
  const { begin, busy, trouble } = useReview();
  useEffect(() => {
    setNote(null);
    setError(null);
    setClosed(false);
    if (slug) getNote(slug).then(setNote).catch((problem) => setError(problemOf(problem)));
    else setError({ code: "not_found", message: "That note does not exist.", retryable: false });
  }, [slug, tries]);
  const retry = () => setTries(tries + 1);
  const topic = slug.replace(/-/g, " ");
  return (
    <Page>
      <TopBar context="Knowledge" />
      {note ? <Body key={note.slug} note={note} /> : error && error.code !== "not_found" ? (
        <Notice art={<Spot name="empty" className="w-full" />} title="This note did not open">
          <p className="m-0 text-[17px] text-mute">{error.message}</p>
          <div className="flex flex-wrap justify-center gap-2.5">
            <Button kind="primary" icon="refresh" onClick={retry}>Try again</Button>
            <ButtonLink href="/knowledge/">Back to knowledge</ButtonLink>
          </div>
          <Trouble problem={closed ? null : error} onRetry={retry} onClose={() => setClosed(true)} />
        </Notice>
      ) : error && (
        <Notice art={<Spot name="empty" className="w-full" />} title={slug ? `${topic[0].toUpperCase()}${topic.slice(1)}` : "No note here"}>
          <p className="m-0 text-[17px] text-mute">{slug ? "You have not explained this topic yet, so it has no note." : error.message}</p>
          <div className="flex flex-wrap justify-center gap-2.5">
            {slug && <Button kind="primary" icon="mic" disabled={busy} onClick={() => begin({ topic })}>Learn this</Button>}
            <ButtonLink href="/knowledge/">Back to knowledge</ButtonLink>
          </div>
          {trouble}
        </Notice>
      )}
    </Page>
  );
}

function Body({ note }: { note: Note }) {
  const router = useRouter();
  const { settings, still } = useSettings();
  const { begin, busy, trouble } = useReview();
  const { blocks, sources } = useMemo(() => {
    const found = splitSources(note.markdown);
    return { sources: found.sources, blocks: parseMarkdown(found.body).filter((b) => b.type !== "h1") };
  }, [note]);
  const title = String(note.frontmatter.title ?? note.slug);
  const read = useNarration(useMemo(() => [title, ...blocks.map(spoken)], [title, blocks]), settings.voice);
  const reading = read.playing ? read.index - 1 : undefined;
  const lead = blocks[0]?.type === "p" ? blocks[0].text : "";
  const rest = lead ? blocks.slice(1) : blocks;
  const first = lead ? 1 : 0;
  const folders = note.path.split("/");
  const file = folders.pop();
  // The picture goes after the first paragraph of the first section.
  const paragraph = rest.findIndex((b, i) => b.type === "p" && i > 0);
  const quote = rest.findIndex((b) => b.type === "quote");

  const chips = (links: NoteLink[]) => (
    <div className="flex flex-wrap gap-1.5">
      {links.map((l) => (
        <Badge key={l.slug} tone="blue" icon="link" onClick={() => router.push(`/note/?slug=${l.slug}`)}>{l.slug}</Badge>
      ))}
    </div>
  );

  return (
    <>
      <ReadingTrouble read={read} />
      <main className="mx-auto flex w-full max-w-[1240px] flex-1 flex-wrap items-start justify-center gap-14 px-10 pb-[72px] pt-8 max-sm:gap-8 max-sm:px-4">
        <article className="flex min-w-0 max-w-[720px] flex-[999_1_560px] flex-col gap-[18px] max-sm:flex-[999_1_280px]">
          <nav aria-label="Path" className="flex flex-wrap items-center gap-1.5 font-mono text-[14px] text-mute">
            <Link href="/knowledge/" className="no-underline">knowledge</Link>
            <Icon name="next" size={14} />
            {folders.map((name) => (
              <span key={name} className="contents">
                <span>{name}</span>
                <Icon name="next" size={14} />
              </span>
            ))}
            <span className="text-ink">{file}</span>
          </nav>
          <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-xl bg-sand px-[18px] py-3.5 font-mono text-[13px] text-ink2">
            {!note.frontmatter.mastered && <span>mastery: {String(note.frontmatter.mastery ?? "learning")}</span>}
            {FACTS.map(([key, name]) => note.frontmatter[key] != null && note.frontmatter[key] !== "" && (
              <span key={key}>{name}: {String(note.frontmatter[key])}</span>
            ))}
          </div>
          <h1 className={`m-0 text-[56px] leading-[1.08] max-sm:text-[40px] ${reading === -1 ? "text-blue-deep" : ""}`}>{title}</h1>
          {lead && <p className={`m-0 text-[22px] leading-[1.55] text-ink2 ${reading === 0 ? "rounded-[4px] bg-blue-tint shadow-[0_0_0_6px_var(--blue-tint)]" : ""}`}>{inline(lead, "note")}</p>}
          <Prose
            blocks={quote < 0 ? rest : rest.slice(0, quote)}
            style="note"
            first={first}
            reading={reading}
            after={note.visual && settings.visuals && paragraph >= 0
              ? { index: first + paragraph, node: <Figure visual={note.visual} still={still} className="mx-0 my-1 !rounded-[16px] px-6 pb-3.5 pt-6" /> }
              : undefined}
          />
          {quote >= 0 && <Prose blocks={rest.slice(quote)} style="note" first={first + quote} reading={reading} />}
          {sources.length > 0 && (
            <section className="mt-2 flex flex-col gap-2.5 border-t border-line pt-5">
              <h2 className="m-0 text-[22px]">Sources</h2>
              <ol className="m-0 flex list-decimal flex-col gap-1 pl-[22px]">
                {sources.map((s, i) => (
                  <li key={i} className="text-[15px] leading-[1.6] text-ink2">
                    {s.url
                      ? <a href={s.url} target="_blank" rel="noreferrer" className="font-semibold no-underline">{s.title}</a>
                      : <strong className="font-semibold text-ink">{s.title}</strong>}{" "}
                    {s.detail && <span className="text-mute">· {s.detail}</span>}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </article>

        <aside className="flex min-w-0 max-w-[360px] flex-[1_1_300px] flex-col gap-4 max-[1000px]:max-w-[720px]">
          <div className={`${CARD} flex flex-col gap-2.5 p-[18px]`}>
            <span className="text-[13px] font-semibold text-mute">Come back to it</span>
            <Button wide kind="primary" icon="mic" disabled={busy} onClick={() => begin({ note_slug: note.slug, mode: "talk" })}>Talk it through</Button>
            <Button wide disabled={busy} onClick={() => begin({ note_slug: note.slug, mode: "test" })}>Test me again</Button>
            <Button wide kind="quiet" icon={read.playing ? "pause" : "sound"} onClick={read.toggle}>
              {read.playing ? "Pause" : read.started ? "Keep listening" : "Listen to this note"}
            </Button>
            {trouble}
            {inPlace(read.error) && <Alert>{inPlace(read.error)}</Alert>}
          </div>
          {note.links_to.length > 0 && (
            <div className={`${CARD} flex flex-col gap-2.5 p-[18px]`}>
              <span className="text-[13px] font-semibold text-mute">Links to</span>
              {chips(note.links_to)}
            </div>
          )}
          {note.linked_from.length > 0 && (
            <div className={`${CARD} flex flex-col gap-2.5 p-[18px]`}>
              <span className="text-[13px] font-semibold text-mute">Linked from</span>
              {chips(note.linked_from)}
            </div>
          )}
        </aside>
      </main>
    </>
  );
}
