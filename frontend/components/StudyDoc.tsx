"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Alert, Badge, Button, ButtonLink, CARD, Icon, Logo, Notice, Page, ThemeToggle } from "@/components/ui";
import { Banner, Choice, Connection, inPlace, ReadingTrouble, Trouble } from "@/components/ui/Trouble";
import { problemOf, type Problem } from "@/lib/problem";
import { Spot } from "@/components/ui/Art";
import { Figure } from "@/components/ui/Picture";
import { Prose } from "@/components/ui/Prose";
import { Seek } from "@/components/ui/Seek";
import { getNote, getSession, retrySession, hideBrief, saveDoc } from "@/lib/api";
import type { Visual } from "@/lib/contract";
import { clock, parseMarkdown, splitSources, spoken } from "@/lib/text";
import { useNarration } from "@/lib/useNarration";
import { useReview } from "@/lib/useReview";
import { useSettings } from "@/lib/useSettings";

type DocSource = { title: string; url: string; detail: string };
type Doc = {
  title: string;
  markdown: string;
  sources: DocSource[];
  visual: Visual | null;
  session?: string;
  note?: string;
  stage?: string;
  saved?: boolean;
};

const RATES = [0.75, 1, 1.25, 1.5, 2];
const READ_WPM = 200;

export function StudyDoc() {
  return (
    <Suspense fallback={<Page>{null}</Page>}>
      <Loader />
    </Suspense>
  );
}

function Loader() {
  const params = useSearchParams();
  const session = params.get("session");
  const note = params.get("note");
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState<Problem | null>(null);
  const [closed, setClosed] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!session && !note) return setError({ code: "not_found", message: "There is no study doc here.", retryable: false });
    setError(null);
    setClosed(false);
    if (note) {
      getNote(note).then((found) => {
        const { body, sources } = splitSources(found.markdown);
        setDoc({ title: String(found.frontmatter.title ?? note), markdown: body, sources, visual: found.visual, note });
      }).catch((problem) => setError(problemOf(problem)));
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    const load = () => getSession(session!).then((s) => {
      if (s.error && !s.brief?.markdown) return setError(s.error);
      if (s.brief?.markdown) {
        setDoc({
          title: s.topic, markdown: s.brief.markdown, sources: s.brief.sources, visual: s.visual,
          session: s.id, stage: s.stage, saved: s.doc_saved,
        });
      }
      timer = setTimeout(load, s.brief?.markdown ? 3000 : 1000); // the visual and the stage can still change
    }).catch((failed) => {
      const problem = problemOf(failed);
      setError(problem); // shown only if there is no doc yet
      if (problem.code !== "not_found") timer = setTimeout(load, 5000);
    });
    void load();
    return () => clearTimeout(timer);
  }, [session, note, tries]);

  if (!doc) {
    const retry = () => {
      const again = () => setTries(tries + 1);
      // The research may have failed, or only the way to it.
      if (session) retrySession(session).then(again, (failed) => setError(problemOf(failed)));
      else again();
    };
    return (
      <Page>
        <Connection />
        <Notice art={<Spot name={error ? "empty" : "research"} className="w-full" />} title={error ? "This doc did not open" : "Writing your study doc"}>
          <p className="m-0 text-[17px] text-mute">{error?.message ?? "It opens here as soon as it is ready."}</p>
          {error && (
            <div className="flex flex-wrap justify-center gap-2.5">
              {error.code !== "not_found" && <Button kind="primary" icon="refresh" onClick={retry}>Try again</Button>}
              <ButtonLink href="/">Go to the start page</ButtonLink>
            </div>
          )}
          <Trouble problem={closed ? null : error} onRetry={retry} onClose={() => setClosed(true)} />
        </Notice>
      </Page>
    );
  }
  // The test hides the doc on purpose: recall only works from memory.
  if (doc.session && !["research", "brief", "filed"].includes(doc.stage ?? "")) return <Hidden session={doc.session} />;
  return <Reader doc={doc} />;
}

/** The session is in the window that opened this one, if that is still there. */
function backToSession(id: string, go: (path: string) => void) {
  const opener = window.opener as Window | null;
  try {
    if (opener && !opener.closed && opener.location.search.includes(id)) {
      opener.focus();
      window.close();
      return;
    }
  } catch {
    // the opener went to another site
  }
  go(`/session/?id=${id}`);
}

function Hidden({ session }: { session: string }) {
  const router = useRouter();
  return (
    <Page>
      <Notice title="The doc is hidden now">
        <p className="m-0 text-[17px] text-mute">Your test is on. Explain it from memory, and the doc comes back when you are done.</p>
        <Button kind="primary" icon="back" onClick={() => backToSession(session, router.push)}>Back to session</Button>
      </Notice>
    </Page>
  );
}

function Reader({ doc }: { doc: Doc }) {
  const router = useRouter();
  const { settings, still } = useSettings();
  const { begin, busy, trouble } = useReview();
  const [saved, setSaved] = useState(doc.saved);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const [current, setCurrent] = useState("");
  const [open, setOpen] = useState(false);

  const { title, blocks } = useMemo(() => {
    const all = parseMarkdown(doc.markdown);
    const heading = all.find((b) => b.type === "h1");
    return { title: heading && "text" in heading ? heading.text : doc.title, blocks: all.filter((b) => b.type !== "h1") };
  }, [doc.markdown, doc.title]);
  const passages = useMemo(() => blocks.map(spoken), [blocks]);
  const read = useNarration(passages, settings.voice);
  const words = passages.join(" ").split(/\s+/).length;
  const minutes = (n: number) => Math.max(1, Math.round(n));

  const sections = blocks.flatMap((b, i) => (b.type === "h2" ? [{ id: `s${i}`, name: b.text }] : []));
  const lead = blocks[0]?.type === "p" ? blocks[0].text : "";
  const body = lead ? blocks.slice(1) : blocks;
  const first = lead ? 1 : 0;
  // The picture closes the first section.
  const starts = body.flatMap((b, i) => (b.type === "h2" ? [i] : []));
  const figureAt = first + ((starts[1] ?? body.length) - 1);

  useEffect(() => {
    if (read.playing) document.querySelector("[data-doc] .bg-blue-tint.transition-colors")?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  }, [read.index, read.playing, still]);

  useEffect(() => {
    const spot = () => {
      const end = window.innerHeight + window.scrollY >= document.body.scrollHeight - 4 && window.scrollY > 0;
      const passed = sections.filter((s) => (document.getElementById(s.id)?.getBoundingClientRect().top ?? 1e9) < 180);
      setCurrent((end ? sections.at(-1) : (passed.at(-1) ?? sections[0]))?.id ?? "");
    };
    spot();
    window.addEventListener("scroll", spot, { passive: true });
    return () => window.removeEventListener("scroll", spot);
  }, [blocks]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setSaving(true);
    setUnsaved(false);
    try {
      await saveDoc(doc.session!);
      setSaved(true);
    } catch {
      setUnsaved(true);
    }
    setSaving(false);
  };

  const test = async () => {
    read.stop();
    setProblem(null);
    if (!doc.session) return begin({ note_slug: doc.note, mode: "test" });
    try {
      await hideBrief(doc.session);
      backToSession(doc.session, router.push);
    } catch (e) {
      setProblem(problemOf(e));
    }
  };

  const done = doc.stage === "filed";
  return (
    <Page>
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-line px-8 py-3 max-sm:px-4">
        <div className="flex flex-wrap items-center gap-x-3">
          <Logo size={24} />
          <span className="text-[15px] font-semibold">Study doc</span>
          <span className="text-[14px] text-mute">{doc.session ? "opened from your session in a new window" : "from your knowledge folder"}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {doc.session ? (
            <>
              <Button size="small" icon="back" onClick={() => backToSession(doc.session!, router.push)}>Back to session</Button>
              <Button size="small" kind="quiet" icon={saved ? "check" : "graph"} disabled={saved || saving || done} onClick={save}>
                {saved || done ? "Saved to knowledge" : saving ? "Saving…" : "Save to knowledge"}
              </Button>
            </>
          ) : (
            <ButtonLink size="small" icon="back" href={`/note/?slug=${doc.note}`}>Back to note</ButtonLink>
          )}
          <ThemeToggle size="h-10 w-10" />
        </div>
      </header>
      <Connection />
      {unsaved && (
        <Banner stick tone="red" icon="save" title="Your doc didn’t save." action={<Choice icon="refresh" onClick={save}>Save again</Choice>}>
          It’s still here, so nothing is lost yet.
        </Banner>
      )}
      <ReadingTrouble read={read} />
      <main className="mx-auto flex w-full max-w-[1280px] flex-1 flex-wrap items-start justify-center gap-12 px-8 pb-16 pt-10 max-[1180px]:gap-8 max-sm:px-4">
        {sections.length > 0 && (
          <nav aria-label="Contents" className="sticky top-6 flex min-w-0 flex-[0_0_200px] flex-col gap-1.5 max-[900px]:hidden">
            <span className="px-3 text-[13px] font-semibold text-mute">Contents</span>
            <ul className="m-0 list-none p-0">
              {sections.map((s) => (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    aria-current={current === s.id || undefined}
                    className={`block rounded-lg px-3 py-2 text-[15px] no-underline ${
                      current === s.id ? "bg-blue-tint font-semibold text-blue-deep" : "font-medium text-ink2 hover:bg-sand hover:text-ink2"
                    }`}
                  >
                    {s.name}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}
        <div className="flex min-w-0 flex-[999_1_560px] justify-center max-sm:flex-[999_1_280px]">
          <article
            data-doc
            onClick={(event) => (event.target as Element).closest('a[href="#src"]') && setOpen(true)}
            className="flex min-w-0 max-w-[680px] flex-col gap-[18px]"
          >
            <div className="flex flex-wrap gap-2">
              <Badge tone="blue" icon="book">Study doc</Badge>
              <Badge icon="sound">{minutes(words / READ_WPM)} min read · {minutes(read.total / 60)} min listen</Badge>
            </div>
            <h1 className="m-0 text-[40px] leading-[1.2] max-sm:text-[32px]">{title}</h1>
            {lead && <p className="m-0 text-[20px] leading-[1.6] text-ink2"><Lead text={lead} on={read.playing && read.index === 0} /></p>}
            <Prose
              blocks={body}
              style="doc"
              first={first}
              cites={doc.sources.length}
              reading={read.playing ? read.index : undefined}
              after={doc.visual && settings.visuals ? {
                index: figureAt,
                node: <Figure visual={doc.visual} still={still} caption className="mx-0 my-2 flex flex-col gap-3 px-6 pb-4 pt-6" />,
              } : undefined}
            />
            {doc.sources.length > 0 && (
              <div id="src" className="mt-2 scroll-mt-6 border-t border-line pt-[18px]">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpen(!open)}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-card px-3 text-[14px] font-semibold text-ink2 hover:border-edge"
                >
                  <Icon name="book" />
                  Sources · {doc.sources.length}
                  <Icon name="up" className={`transition-transform duration-150 ${open ? "" : "rotate-180"}`} />
                </button>
                {open && <Sources list={doc.sources} />}
              </div>
            )}
          </article>
        </div>
        <aside className="sticky top-6 flex min-w-0 max-w-[300px] flex-[1_1_260px] flex-col gap-5 max-[1180px]:static max-[1180px]:-order-1 max-[1180px]:max-w-none max-[1180px]:basis-full">
          <div className={`${CARD} flex flex-col gap-3.5 p-[18px]`}>
            <span className="text-[13px] font-semibold text-mute">Listen to this doc</span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label={read.playing ? "Pause" : "Play"}
                onClick={read.toggle}
                className="flex h-12 w-12 flex-none items-center justify-center rounded-full border-0 bg-blue text-white hover:bg-blue-hover"
              >
                <Icon name={read.playing ? "pause" : "play"} size={20} />
              </button>
              <div className="flex flex-1 flex-col gap-1.5">
                <Seek time={read.time} total={read.total} onSeek={read.seek} track="bg-sand" />
                <div className="flex justify-between font-mono text-[12px] text-mute">
                  <span>{clock(read.time)}</span>
                  <span>{clock(read.total)}</span>
                </div>
              </div>
            </div>
            <div role="group" aria-label="Playback speed" className="flex gap-1 rounded-full bg-sand p-[3px]">
              {RATES.map((rate) => {
                const on = rate === read.rate;
                return (
                  <button
                    key={rate}
                    type="button"
                    aria-pressed={on}
                    onClick={() => read.changeRate(rate)}
                    className={`h-[30px] flex-1 whitespace-nowrap rounded-full border-0 p-0 text-[12px] ${on ? "bg-card font-bold text-blue-deep shadow-[0_1px_2px_rgb(26_20_10/0.12)]" : "bg-transparent font-medium text-ink2 hover:text-ink"}`}
                  >
                    {Number.isInteger(rate) ? rate.toFixed(1) : rate}×
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge tone="blue" icon="check">Highlights as it reads</Badge>
            </div>
            {inPlace(read.error) && <Alert>{inPlace(read.error)}</Alert>}
          </div>
          {!done && (
            <div className={`${CARD} flex flex-col gap-3 p-[18px]`}>
              <span className="text-[15px] leading-[1.5] text-ink2">When you’re ready, Feynman will ask you to explain it back.</span>
              <Button wide kind="primary" after="arrow" disabled={busy || doc.stage === "research"} onClick={test}>I’m ready to be tested</Button>
            </div>
          )}
          {trouble}
          {inPlace(problem) && <Alert>{inPlace(problem)}</Alert>}
          <Trouble problem={problem} onRetry={test} onClose={() => setProblem(null)} />
        </aside>
      </main>
    </Page>
  );
}

function Lead({ text, on }: { text: string; on: boolean }) {
  return <span className={on ? "rounded-[4px] bg-blue-tint transition-colors [box-decoration-break:clone]" : ""}>{text}</span>;
}

function Sources({ list }: { list: DocSource[] }) {
  return (
    <ol className="mb-0 mt-2 list-none px-1">
      {list.map((s, i) => (
        <li key={i} className="flex items-start gap-3 border-t border-line py-2.5">
          <span className="w-[22px] flex-none pt-0.5 font-mono text-[13px] text-mute">[{i + 1}]</span>
          <span className="pt-0.5 text-mute"><Icon name={!s.url ? "file" : s.detail.includes("your link") ? "link" : "globe"} /></span>
          <span className="flex min-w-0 flex-col text-[15px] leading-[1.5]">
            {s.url
              ? <a href={s.url} target="_blank" rel="noreferrer" className="font-semibold text-blue no-underline">{s.title}</a>
              : <span className="font-semibold text-ink">{s.title}</span>}
            <span className="text-[13px] text-mute">{s.detail}</span>
          </span>
          {s.url && <span className="ml-auto pt-0.5 text-mute"><Icon name="out" /></span>}
        </li>
      ))}
    </ol>
  );
}
