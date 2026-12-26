"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { GraphView } from "@/components/GraphView";
import { Markdown } from "@/components/Markdown";
import { createSession, fileSession, getGraph, getNote, getSession, hideBrief, skipGap } from "@/lib/api";
import type { AvatarState, Gap, GraphPayload, Note, Phase, Result, Session, Stage } from "@/lib/contract";
import { SessionSocket } from "@/lib/sessionSocket";

type Line = { role: "learner" | "feynman"; text: string };

const STAGE_LABEL: Record<Stage, string> = {
  pretest: "Pretest",
  research: "Research",
  brief: "Reading brief",
  gap: "Hide and think",
  grill: "Voice grill",
  repair: "Repair",
  filed: "Filed",
};

export function SessionApp() {
  const [topic, setTopic] = useState("How HTTPS keeps a login safe");
  const [goal, setGoal] = useState("Explain it to a 12-year-old with one analogy");
  const [byom, setByom] = useState(false);
  const [sourceText, setSourceText] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [avatar, setAvatar] = useState<AvatarState>("idle");
  const [phase, setPhase] = useState<Phase | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [live, setLive] = useState("");
  const [jargon, setJargon] = useState<string | null>(null);
  const [gap, setGap] = useState<Gap | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(false);
  const [countdown, setCountdown] = useState(10);
  const [note, setNote] = useState<Note | null>(null);
  const [graph, setGraph] = useState<GraphPayload | null>(null);
  const socketRef = useRef<SessionSocket | null>(null);
  const started = useRef<string>("");

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("session");
    if (!id) return;
    getSession(id).then(setSession).catch((err: Error) => setError(err.message));
  }, []);

  const stage = session?.stage;

  useEffect(() => {
    if (!session) return;
    const timer = setInterval(() => {
      getSession(session.id).then(setSession).catch((err: Error) => setError(err.message));
    }, 1000);
    return () => clearInterval(timer);
  }, [session?.id]);

  useEffect(() => {
    if (!session || !stage) return;
    if (!["pretest", "grill", "repair"].includes(stage)) return;
    if (!socketRef.current) {
      const socket = new SessionSocket(session.id, {
        onReady: (_readyStage, readyPhase) => {
          setPhase(readyPhase);
          if (readyPhase) socket.start(readyPhase);
        },
        onStage: (nextStage) => {
          if (!["pretest", "grill", "repair"].includes(nextStage)) setPhase(null);
          getSession(session.id).then(setSession).catch(() => undefined);
        },
        onAvatar: setAvatar,
        onTranscript: (text, final) => {
          setLive(text);
          if (final) {
            setLines((prev) => [...prev, { role: "learner", text }]);
            setLive("");
          }
        },
        onSpeech: (_turn, text) => setLines((prev) => [...prev, { role: "feynman", text }]),
        onJargon: setJargon,
        onGap: setGap,
        onResult: setResult,
        onError: (message, canRetry) => {
          setError(message);
          setRetryable(canRetry);
        },
      });
      socket.connect();
      socketRef.current = socket;
    }
    const key = `${session.id}:${stage}`;
    if (started.current !== key && stage !== "pretest") {
      const nextPhase: Phase = stage === "repair" ? "repair" : "recall";
      socketRef.current.start(nextPhase);
      started.current = key;
      setPhase(nextPhase);
    }
    if (stage === "pretest") started.current = key;
  }, [session, stage]);

  useEffect(() => {
    if (stage !== "gap") return;
    setCountdown(10);
    const timer = setInterval(() => setCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => clearInterval(timer);
  }, [stage]);

  useEffect(() => {
    if (stage !== "repair" && stage !== "filed") return;
    if (stage === "repair" && result && !result.final) return;
    if (!session) return;
    if (stage === "repair" && result?.final) {
      fileSession(session.id).then(setSession).catch((err: Error) => setError(err.message));
    }
  }, [result, session, stage]);

  useEffect(() => {
    if (stage !== "filed" || !session?.note_slug) return;
    Promise.all([getNote(session.note_slug), getGraph()]).then(([nextNote, nextGraph]) => {
      setNote(nextNote);
      setGraph(nextGraph);
    });
  }, [session?.note_slug, stage]);

  useEffect(() => () => socketRef.current?.close(), []);

  const briefReady = Boolean(session?.brief?.markdown);
  const sources = session?.brief?.sources || [];

  async function begin() {
    setError(null);
    setLines([]);
    setResult(null);
    setNote(null);
    setJargon(null);
    setGap(null);
    setPhase(null);
    started.current = "";
    socketRef.current?.close();
    socketRef.current = null;
    const created = await createSession({
      topic,
      goal,
      ...(byom && sourceText.trim() ? { source_text: sourceText.trim() } : {}),
    });
    setSession(created);
    setAvatar("idle");
  }

  async function openNote(slug: string) {
    setNote(await getNote(slug));
  }

  async function reinterview(slug: string) {
    const created = await createSession({ note_slug: slug });
    setSession(created);
    setLines([]);
    setResult(null);
    setNote(null);
    setJargon(null);
    setGap(null);
    setPhase(null);
    setAvatar("idle");
    started.current = "";
    socketRef.current?.close();
    socketRef.current = null;
  }

  const voiceLive = stage === "pretest" || stage === "grill" || stage === "repair";

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-8 px-5 py-8">
      <header className="flex items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.28em] text-amber">Sarvam Year-End Hackathon</p>
          <h1 className="font-display text-5xl text-chalk">Feynman</h1>
          <p className="mt-2 max-w-xl text-dust">If you cannot say it plainly, you do not own it yet.</p>
        </div>
        <Link href="/vault/" className="rounded-full border border-amber/40 px-4 py-2 text-sm text-amber">
          Knowledge vault
        </Link>
      </header>

      {!session && (
        <section className="chalk-panel rounded-[28px] p-8">
          <h2 className="font-display text-3xl">Name the thing. Then defend it.</h2>
          <div className="mt-6 grid gap-4">
            <label className="grid gap-2 text-sm text-dust">
              Topic
              <input
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
                className="rounded-2xl border border-white/10 bg-ink px-4 py-3 text-chalk outline-none"
              />
            </label>
            <label className="grid gap-2 text-sm text-dust">
              Goal
              <textarea
                value={goal}
                onChange={(event) => setGoal(event.target.value)}
                rows={2}
                className="rounded-2xl border border-white/10 bg-ink px-4 py-3 text-chalk outline-none"
              />
            </label>
            <label className="flex items-center gap-3 text-sm text-chalk">
              <input type="checkbox" checked={byom} onChange={(event) => setByom(event.target.checked)} />
              Bring Your Own Material
            </label>
            {byom && (
              <textarea
                value={sourceText}
                onChange={(event) => setSourceText(event.target.value)}
                placeholder="Paste your notes or an agent's output. Feynman will skip the lesson and grill you on this."
                className="min-h-40 rounded-2xl border border-white/10 bg-ink px-4 py-3 text-chalk outline-none"
              />
            )}
            <button onClick={() => void begin()} className="w-fit rounded-full bg-amber px-6 py-3 font-semibold text-ink">
              Start the interview
            </button>
          </div>
        </section>
      )}

      {session && (
        <section className="grid gap-6 lg:grid-cols-[280px_1fr]">
          <aside className="chalk-panel rounded-[28px] p-6">
            <Avatar state={avatar} />
            <p className="mt-4 text-center text-xs uppercase tracking-[0.2em] text-dust">
              {STAGE_LABEL[session.stage]}
              {phase && phase !== session.stage && ["pretest", "grill", "repair"].includes(session.stage)
                ? ` · ${phase}`
                : ""}
            </p>
            {jargon && voiceLive && <p className="mt-3 text-center text-sm text-clay">Called out: {jargon}</p>}
          </aside>

          <div className="chalk-panel chalk-rule rounded-[28px] p-8">
            <p className="text-sm text-dust">{session.topic}</p>
            <h2 className="font-display text-3xl text-chalk">{session.goal}</h2>

            {session.stage === "pretest" && (
              <p className="mt-6 text-lg text-dust">
                {session.pretest.question || "Feynman is writing the first question."}
              </p>
            )}

            {session.stage === "research" && (
              <div className="mt-6 space-y-3">
                <p className="text-dust">Research is running. Sources land first.</p>
                <SourceList sources={sources} />
              </div>
            )}

            {session.stage === "brief" && (
              <div className="mt-6 space-y-5">
                <SourceList sources={sources} />
                {briefReady ? <Markdown text={session.brief?.markdown || ""} /> : <p>The brief is still landing.</p>}
                <button
                  onClick={() => session && hideBrief(session.id).then(setSession)}
                  className="rounded-full bg-amber px-5 py-2 font-semibold text-ink"
                >
                  Hide and think
                </button>
              </div>
            )}

            {session.stage === "gap" && (
              <div className="mt-10 text-center">
                <p className="text-sm uppercase tracking-[0.3em] text-amber">Gap Effect</p>
                <p className="font-display text-7xl text-chalk">{countdown}</p>
                <p className="mt-3 text-dust">Hide and think. The mic stays closed.</p>
                <button
                  onClick={() => session && skipGap(session.id).then(setSession)}
                  className="mt-6 rounded-full border border-amber/40 px-5 py-2 text-amber"
                >
                  Skip
                </button>
              </div>
            )}

            {voiceLive && (
              <div className="mt-6 space-y-4">
                <div className="min-h-48 space-y-3">
                  {lines.map((line, index) => (
                    <p key={`${line.role}-${index}`} className={line.role === "feynman" ? "text-amber" : "text-chalk"}>
                      <span className="mr-2 text-xs uppercase tracking-widest text-dust">{line.role}</span>
                      {line.text}
                    </p>
                  ))}
                  {live && <p className="text-dust">{live}</p>}
                </div>
                {gap && session.stage === "repair" && <p className="text-clay">Repair this: {gap.prompt}</p>}
                <div className="flex flex-wrap gap-2">
                  <VoiceButton label="I'm done" onClick={() => socketRef.current?.done()} />
                  <VoiceButton label="Tap to interrupt" onClick={() => socketRef.current?.interrupt()} />
                  <VoiceButton label="Skip" onClick={() => socketRef.current?.skip()} />
                  <VoiceButton label="Retry" onClick={() => socketRef.current?.retry()} />
                  <VoiceButton label="End session" onClick={() => socketRef.current?.end()} />
                </div>
              </div>
            )}

            {session.stage === "filed" && (
              <div className="mt-6 space-y-6">
                <p className="text-moss">Filed as {session.note_slug}. Mastery: {result?.mastery || session.result?.mastery}.</p>
                {note && <Markdown text={note.markdown} onWikiLink={(slug) => void openNote(slug)} />}
                {note && note.slug !== session.note_slug && (
                  <button
                    onClick={() => void reinterview(note.slug)}
                    className="rounded-full border border-amber/40 px-5 py-2 text-amber"
                  >
                    Re-interview this note
                  </button>
                )}
                {graph && <GraphView nodes={graph.nodes} links={graph.links} onSelect={(slug) => void openNote(slug)} />}
                {session.note_slug && (
                  <button
                    onClick={() => void reinterview(session.note_slug || "")}
                    className="rounded-full border border-amber/40 px-5 py-2 text-amber"
                  >
                    Re-interview
                  </button>
                )}
                <button
                  onClick={() => {
                    socketRef.current?.close();
                    socketRef.current = null;
                    setSession(null);
                    setJargon(null);
                    setPhase(null);
                    setAvatar("idle");
                  }}
                  className="rounded-full bg-amber px-5 py-2 font-semibold text-ink"
                >
                  New topic
                </button>
              </div>
            )}

            {error && (
              <p className="mt-4 text-rust">
                {error}{" "}
                {retryable && (
                  <button className="underline" onClick={() => socketRef.current?.retry()}>
                    Retry
                  </button>
                )}
              </p>
            )}
          </div>
        </section>
      )}
    </main>
  );
}

function SourceList({ sources }: { sources: { title: string; url: string }[] }) {
  if (!sources.length) return null;
  return (
    <ul className="space-y-1 text-sm text-dust">
      {sources.map((source) => (
        <li key={source.url}>
          <a href={source.url} className="text-amber underline" target="_blank" rel="noreferrer">
            {source.title}
          </a>
        </li>
      ))}
    </ul>
  );
}

function VoiceButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="rounded-full border border-white/15 px-4 py-2 text-sm text-chalk hover:border-amber">
      {label}
    </button>
  );
}
