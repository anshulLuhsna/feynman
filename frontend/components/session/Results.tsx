"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Avatar, Badge, Button, ButtonLink, CARD, Icon, Page, TopBar } from "@/components/ui";
import { Banner, Choice } from "@/components/ui/Trouble";
import { Rays } from "@/components/ui/Art";
import { fileSession, getNote } from "@/lib/api";
import type { Note, Result, Session } from "@/lib/contract";
import { count } from "@/lib/text";
import { problemOf, type Problem } from "@/lib/problem";
import { useReview } from "@/lib/useReview";
import { LEVEL, Parts } from "./Score";

export function Results({ session, result, onRefresh }: { session: Session; result: Result; onRefresh: () => Promise<Session> }) {
  const router = useRouter();
  const [note, setNote] = useState<Note | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saving, setSaving] = useState(false);
  const { begin, busy, trouble } = useReview();
  const asked = useRef(false);

  const file = async () => {
    setProblem(null);
    setSaving(true);
    try {
      const filed = session.stage === "filed" ? session : await fileSession(session.id);
      if (filed.note_slug) setNote(await getNote(filed.note_slug));
      void onRefresh().catch(() => {});
    } catch (e) {
      setProblem(problemOf(e));
    }
    setSaving(false);
  };
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void file();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const { score } = result;
  const mastered = result.mastery === "mastered";
  const topic = session.topic;
  const inside = topic.slice(0, 2) === topic.slice(0, 2).toUpperCase() ? topic : topic[0].toLowerCase() + topic.slice(1);
  const closed = result.gaps.filter((g) => g.status === "repaired").length;
  const open = result.gaps.filter((g) => g.status !== "repaired");
  const took = `It took ${count(result.minutes, "minute")}, ${count(result.questions, "question")} and ${count(closed, "gap", true)} closed.`;
  const line = result.clearest ?? result.analogy;
  const sources = session.brief?.sources.length ?? 0;
  const level = score ? LEVEL[score.strictness] : "";

  return (
    <Page>
      <TopBar context={topic} />
      {problem && !saving && (
        <Banner stick tone="red" icon="save" title="Your note didn’t save." action={<Choice icon="refresh" onClick={file}>Save again</Choice>}>
          It’s still here, so nothing is lost yet.
        </Banner>
      )}
      <main className="flex flex-1 justify-center px-6 pb-16 pt-10 max-sm:px-4">
        <div className="flex w-full max-w-[760px] flex-col items-center gap-7 text-center">
          <div className="relative flex h-[280px] w-[280px] items-center justify-center">
            {mastered && <Rays />}
            <Avatar mood={mastered ? "done" : "idle"} size={150} />
          </div>
          <div className="flex flex-col items-center gap-2.5">
            <Badge tone={mastered ? "green" : result.mastery === "shaky" ? "amber" : "sand"} icon={mastered ? "award" : "flag"}>
              {mastered ? "Mastered" : result.mastery === "shaky" ? "Shaky" : "Still learning"}{level && ` · ${level} strictness`}
            </Badge>
            <h1 className="m-0 text-[48px] leading-[1.15] max-sm:text-[36px]">
              {mastered ? "You can say it plainly." : result.mastery === "shaky" ? "Close, but not yours yet." : "Not there yet."}
            </h1>
            <p className="m-0 max-w-[560px] text-[19px] text-ink2">
              {mastered ? `You own ${inside} now. ${took}` : `You cannot say ${inside} plainly yet, so I will not call it learned. ${took}`}
            </p>
          </div>

          {score && (
            <div className="flex w-full flex-wrap gap-5 text-left">
              <div className={`${CARD} flex flex-[1_1_200px] flex-col gap-1 p-[22px]`}>
                <span className="text-[13px] font-semibold text-mute">Final score</span>
                <span className="text-[15px] text-mute">
                  <span className={`text-[56px] font-bold leading-[1.1] ${mastered ? "text-green-text" : "text-ink"}`}>{score.total}</span> / 100
                </span>
                <span className="text-[14px] text-ink2">Mastery line was {score.line}</span>
              </div>
              <div className={`${CARD} flex-[999_1_360px] p-[22px] max-sm:flex-[999_1_260px]`}>
                <Parts score={score} tone={mastered ? "green" : "blue"} grid="gap-x-6 gap-y-4 [grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr))]" />
              </div>
            </div>
          )}

          {line && (
            <figure className="m-0 flex w-full flex-col gap-2.5 rounded-[20px] bg-sand px-6 py-[22px]">
              <span className="text-[13px] font-semibold text-mute">Your clearest line today</span>
              <blockquote className="m-0 text-[21px] font-medium leading-[1.55] text-ink [text-wrap:pretty]">“{line}”</blockquote>
            </figure>
          )}

          {open.length > 0 && (
            <div className={`${CARD} flex w-full flex-col gap-2.5 p-[22px] text-left`}>
              <Badge tone="amber">Still open</Badge>
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {open.map((g) => (
                  <li key={g.id} className="flex items-start gap-2.5 text-[15px] leading-[1.5]">
                    <span aria-hidden="true" className="mt-[9px] h-1.5 w-1.5 flex-none rounded-full bg-amber" />
                    {g.prompt}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className={`${CARD} flex w-full flex-col gap-3.5 p-[22px] text-left`}>
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-blue-tint text-blue-deep"><Icon name="file" size={20} /></span>
              <div className="flex min-w-0 flex-col">
                <span className="break-all font-mono text-[14px] font-medium">{note ? `knowledge/${note.path}` : problem ? "Your note is not saved yet" : "Writing your note…"}</span>
                <span className="text-[13px] text-mute">
                  {note ? `Saved just now${sources ? ` · ${count(sources, "source")} at the bottom` : ""}` : problem ? "Nothing is lost. Save it again above." : "This takes a few seconds"}
                </span>
              </div>
            </div>
            {!!note?.links_to.length && (
              <div className="flex flex-wrap gap-2">
                {note.links_to.map((l, i) => (
                  <Badge key={l.slug} tone="blue" icon="link" onClick={() => router.push(`/note/?slug=${l.slug}`)}>{i ? l.slug : `Links to ${l.slug}`}</Badge>
                ))}
              </div>
            )}
            {trouble}
            <div className="flex flex-wrap gap-2.5">
              {note && <ButtonLink icon="graph" href={`/knowledge/?note=${note.slug}`}>Open in knowledge</ButtonLink>}
              {note && !mastered && <Button kind="primary" icon="replay" disabled={busy} onClick={() => begin({ note_slug: note.slug, mode: "test" })}>Test me again</Button>}
              <ButtonLink kind={mastered ? "primary" : "secondary"} after="arrow" href="/">Learn something new</ButtonLink>
            </div>
          </div>
        </div>
      </main>
    </Page>
  );
}
