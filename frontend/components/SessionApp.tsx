"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { GraphView } from "@/components/GraphView";
import { Markdown } from "@/components/Markdown";
import { apiBase, createSession, fileSession, getGraph, getNote, getSession, hideBrief, skipGap } from "@/lib/api";
import type { AvatarState, Gap, GraphPayload, Note, Phase, Result, Session, Stage } from "@/lib/contract";
import { HttpVoiceClient } from "@/lib/httpVoice";
import { isVercelApp } from "@/lib/mode";
import { downloadNote, type StoredNote } from "@/lib/vaultStore";
import { MicError, VoiceClient, type ServerEvent, type StartPhase } from "@/lib/voice";

type VoiceHandle = {
  open: () => Promise<void>;
  start: (phase: StartPhase) => void;
  done: () => void;
  interrupt: () => void;
  retry: () => void;
  skip: () => void;
  end: () => void;
  close: () => void;
};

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

const VOICE_STAGES: Stage[] = ["pretest", "grill", "repair"];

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
  const [speaking, setSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const voiceRef = useRef<VoiceHandle | null>(null);
  const sessionIdRef = useRef("");
  const started = useRef("");

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("session");
    if (!id) return;
    getSession(id)
      .then((next) => {
        sessionIdRef.current = next.id;
        setSession(next);
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  const stage = session?.stage;

  useEffect(() => {
    if (!session) return;
    sessionIdRef.current = session.id;
    const timer = setInterval(() => {
      getSession(session.id).then(setSession).catch((err: Error) => setError(err.message));
    }, 1000);
    return () => clearInterval(timer);
  }, [session?.id]);

  useEffect(() => {
    if (!session || !stage || !voiceOpen) return;
    if (!VOICE_STAGES.includes(stage)) return;
    const key = `${session.id}:${stage}`;
    if (started.current === key) return;
    const nextPhase: StartPhase = stage === "repair" ? "repair" : stage === "grill" ? "recall" : "pretest";
    voiceRef.current?.start(nextPhase);
    started.current = key;
    setPhase(nextPhase);
  }, [session, stage, voiceOpen]);

  useEffect(() => {
    if (stage !== "gap") return;
    setCountdown(10);
    const timer = setInterval(() => {
      setCountdown((value) => {
        if (value <= 1 && isVercelApp() && session) {
          void skipGap(session.id).then(setSession).catch((err: Error) => setError(err.message));
        }
        return Math.max(0, value - 1);
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [session, stage]);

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

  useEffect(() => () => voiceRef.current?.close(), []);

  const briefReady = Boolean(session?.brief?.markdown);
  const sources = session?.brief?.sources || [];
  const voiceLive = Boolean(stage && VOICE_STAGES.includes(stage));

  function onVoiceEvent(event: ServerEvent) {
    switch (event.type) {
      case "ready":
        setPhase(event.phase);
        break;
      case "avatar":
        setAvatar(event.state);
        if (event.state !== "listening") setMicLevel(0);
        break;
      case "transcript":
        setLive(event.text);
        if (event.final) {
          setLines((prev) => [...prev, { role: "learner", text: event.text }]);
          setLive("");
        }
        break;
      case "speech.text":
        setLines((prev) => [...prev, { role: "feynman", text: event.text }]);
        break;
      case "jargon":
        setJargon(event.phrase);
        break;
      case "gap":
        setGap(event.gap);
        break;
      case "stage":
        if (!VOICE_STAGES.includes(event.stage)) setPhase(null);
        if (event.stage !== "grill") setJargon(null);
        if (event.stage !== "repair") setGap(null);
        setMicLevel(0);
        if (sessionIdRef.current) {
          getSession(sessionIdRef.current).then(setSession).catch(() => undefined);
        }
        break;
      case "result":
        setResult(event.result as Result);
        break;
      case "error":
        setError(event.message);
        setRetryable(event.retryable);
        break;
    }
  }

  async function attachVoice(sessionId: string) {
    voiceRef.current?.close();
    const voice: VoiceHandle = isVercelApp()
      ? new HttpVoiceClient({
          sessionId,
          onEvent: onVoiceEvent,
          onSpeaking: setSpeaking,
          onLevel: (level) => setMicLevel(level),
          onStatus: (status) => {
            if (status === "closed") setVoiceOpen(false);
          },
          onSession: setSession,
        })
      : new VoiceClient({
          sessionId,
          baseUrl: apiBase() || undefined,
          onEvent: onVoiceEvent,
          onSpeaking: setSpeaking,
          onLevel: (level) => setMicLevel(level),
          onStatus: (status) => {
            if (status === "closed") setVoiceOpen(false);
          },
        });
    voiceRef.current = voice;
    await voice.open();
    setVoiceOpen(true);
  }

  function resetVoice() {
    voiceRef.current?.close();
    voiceRef.current = null;
    started.current = "";
    setVoiceOpen(false);
    setSpeaking(false);
    setMicLevel(0);
  }

  async function begin() {
    setError(null);
    setRetryable(false);
    setLines([]);
    setResult(null);
    setNote(null);
    setJargon(null);
    setGap(null);
    setPhase(null);
    setBusy(true);
    resetVoice();
    try {
      const created = await createSession({
        topic,
        goal,
        ...(byom && sourceText.trim() ? { source_text: sourceText.trim() } : {}),
      });
      sessionIdRef.current = created.id;
      setSession(created);
      setAvatar("idle");
      await attachVoice(created.id);
    } catch (err) {
      setError(err instanceof MicError || err instanceof Error ? err.message : "The session could not start.");
    } finally {
      setBusy(false);
    }
  }

  async function connectVoice() {
    if (!session) return;
    setError(null);
    try {
      await attachVoice(session.id);
    } catch (err) {
      setError(err instanceof MicError || err instanceof Error ? err.message : "The microphone could not start.");
    }
  }

  async function openNote(slug: string) {
    setNote(await getNote(slug));
  }

  async function reinterview(slug: string) {
    setBusy(true);
    setError(null);
    resetVoice();
    try {
      const created = await createSession({ note_slug: slug });
      sessionIdRef.current = created.id;
      setSession(created);
      setLines([]);
      setResult(null);
      setNote(null);
      setJargon(null);
      setGap(null);
      setPhase(null);
      setAvatar("idle");
      await attachVoice(created.id);
    } catch (err) {
      setError(err instanceof MicError || err instanceof Error ? err.message : "The re-interview could not start.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-10 px-5 py-10 sm:px-8">
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.22em] text-mute">Sarvam Year-End Hackathon</p>
          <h1 className="mt-2 font-display text-5xl font-medium tracking-tight text-ink">Feynman</h1>
          <p className="mt-3 max-w-xl text-lg leading-relaxed text-mute">
            If you cannot say it plainly, you do not own it yet.
          </p>
        </div>
        <Link href="/vault/" className="btn-ghost w-fit whitespace-nowrap text-sm">
          Knowledge vault
        </Link>
      </header>

      {!session && (
        <section className="paper-panel rounded-[28px] p-7 sm:p-10">
          <h2 className="font-display text-3xl font-medium tracking-tight">Name the thing. Then defend it.</h2>
          <p className="mt-3 max-w-measure text-mute">
            Paste a topic and a goal. Feynman will research it, hide the notes, and ask you to explain it out loud.
          </p>
          <div className="mt-8 grid gap-5">
            <label className="grid gap-2 text-sm font-medium text-mute">
              Topic
              <input value={topic} onChange={(event) => setTopic(event.target.value)} className="field text-base text-ink" />
            </label>
            <label className="grid gap-2 text-sm font-medium text-mute">
              Goal
              <textarea
                value={goal}
                onChange={(event) => setGoal(event.target.value)}
                rows={2}
                className="field resize-none text-base text-ink"
              />
            </label>
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-stone px-4 py-3">
              <div>
                <p className="font-medium text-ink">Bring Your Own Material</p>
                <p className="text-sm text-mute">Skip the lesson and grill yourself on notes you already have.</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={byom}
                aria-label="Bring Your Own Material"
                className="toggle"
                onClick={() => setByom((value) => !value)}
              >
                <span className="toggle-knob" />
              </button>
            </div>
            {byom && (
              <textarea
                value={sourceText}
                onChange={(event) => setSourceText(event.target.value)}
                placeholder="Paste your notes or an agent's output. Feynman will skip the lesson and grill you on this."
                className="field min-h-40 resize-y text-base text-ink"
              />
            )}
            <button onClick={() => void begin()} disabled={busy} className="btn-primary w-fit disabled:opacity-60">
              {busy ? "Starting…" : "Start the interview"}
            </button>
          </div>
        </section>
      )}

      {session && (
        <section className="grid gap-6 lg:grid-cols-[300px_1fr]">
          <aside className="paper-panel rounded-[28px] p-6">
            <Avatar state={avatar} speaking={speaking} level={micLevel} />
            <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-stone">
              <div
                className="h-full rounded-full bg-clay transition-[width] duration-100"
                style={{
                  width: `${voiceLive && avatar === "listening" ? Math.round(Math.min(micLevel, 1) * 100) : 0}%`,
                }}
              />
            </div>
            <p className="mt-4 text-center text-xs font-medium uppercase tracking-[0.18em] text-mute">
              {STAGE_LABEL[session.stage]}
              {phase && phase !== session.stage && VOICE_STAGES.includes(session.stage) ? ` · ${phase}` : ""}
            </p>
            {jargon && session.stage === "grill" && (
              <p className="mt-3 text-center text-sm text-clay-deep">Called out: {jargon}</p>
            )}
          </aside>

          <div className="paper-panel rounded-[28px] p-7 sm:p-9">
            <p className="text-sm text-mute">{session.topic}</p>
            <h2 className="mt-1 font-display text-3xl font-medium tracking-tight text-ink">{session.goal}</h2>

            {voiceLive && !voiceOpen && (
              <div className="mt-6 rounded-2xl border border-line bg-stone px-4 py-4">
                <p className="text-mute">The microphone needs a tap before Feynman can listen.</p>
                <button onClick={() => void connectVoice()} className="btn-primary mt-3">
                  Start listening
                </button>
              </div>
            )}

            {session.stage === "pretest" && !lines.length && (
              <p className="mt-6 max-w-measure text-lg leading-relaxed text-ink">
                {session.pretest.question || "Feynman is writing the first question."}
              </p>
            )}

            {session.stage === "research" && (
              <div className="mt-6 space-y-4">
                <p className="text-mute">Research is running. Sources land first.</p>
                <SourceList sources={sources} />
              </div>
            )}

            {session.stage === "brief" && (
              <div className="mt-6 space-y-6">
                <SourceList sources={sources} />
                {briefReady ? <Markdown text={session.brief?.markdown || ""} /> : <p className="text-mute">The brief is still landing.</p>}
                <button onClick={() => session && hideBrief(session.id).then(setSession)} className="btn-primary">
                  Hide and think
                </button>
              </div>
            )}

            {session.stage === "gap" && (
              <div className="mt-12 text-center">
                <p className="text-xs font-medium uppercase tracking-[0.24em] text-clay-deep">Gap Effect</p>
                <p className="mt-3 font-display text-7xl font-medium text-ink">{countdown}</p>
                <p className="mt-4 text-mute">Hide and think. The mic stays closed.</p>
                <button
                  onClick={() => session && skipGap(session.id).then(setSession)}
                  className="btn-ghost mt-7"
                >
                  Skip
                </button>
              </div>
            )}

            {voiceLive && (
              <div className="mt-6 space-y-5">
                <div className="min-h-48 space-y-4">
                  {lines.map((line, index) => (
                    <div key={`${line.role}-${index}`} className="max-w-measure">
                      <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-mute">{line.role}</p>
                      <p
                        className={
                          line.role === "feynman"
                            ? "mt-1 font-display text-xl leading-relaxed text-ink"
                            : "mt-1 text-[1.05rem] leading-relaxed text-ink"
                        }
                      >
                        {line.text}
                      </p>
                    </div>
                  ))}
                  {live && <p className="max-w-measure text-mute">{live}</p>}
                </div>
                {gap && session.stage === "repair" && (
                  <div className="rounded-2xl border border-line bg-stone px-4 py-4">
                    <p className="text-xs font-medium uppercase tracking-[0.16em] text-clay-deep">Repair this</p>
                    <p className="mt-2 font-display text-xl leading-relaxed text-ink">{gap.prompt}</p>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => voiceRef.current?.done()} className="btn-primary text-sm">
                    I&apos;m done
                  </button>
                  {speaking && (
                    <button onClick={() => voiceRef.current?.interrupt()} className="btn-ghost text-sm">
                      Tap to interrupt
                    </button>
                  )}
                  <button onClick={() => voiceRef.current?.skip()} className="btn-ghost text-sm">
                    Skip
                  </button>
                  {retryable && (
                    <button onClick={() => voiceRef.current?.retry()} className="btn-ghost text-sm">
                      Retry
                    </button>
                  )}
                  <button onClick={() => voiceRef.current?.end()} className="btn-quiet text-sm">
                    End session
                  </button>
                </div>
              </div>
            )}

            {session.stage === "filed" && (
              <div className="mt-6 space-y-7">
                <p className="text-sage">
                  Filed as {session.note_slug}. Mastery: {result?.mastery || session.result?.mastery}.
                </p>
                {note && (
                  <article className="rounded-[22px] border border-line bg-stone/60 p-6">
                    <p className="text-xs font-medium uppercase tracking-[0.16em] text-mute">
                      {String(note.frontmatter.cluster || "Note")}
                    </p>
                    <h3 className="mt-2 font-display text-3xl font-medium">
                      {String(note.frontmatter.title || note.slug)}
                    </h3>
                    <div className="mt-5">
                      <Markdown text={note.markdown} onWikiLink={(slug) => void openNote(slug)} />
                    </div>
                  </article>
                )}
                {note && isVercelApp() && (
                  <button onClick={() => downloadNote(note as StoredNote)} className="btn-ghost">
                    Download note
                  </button>
                )}
                {note && note.slug !== session.note_slug && (
                  <button onClick={() => void reinterview(note.slug)} className="btn-ghost">
                    Re-interview this note
                  </button>
                )}
                {graph && (
                  <div className="-mx-4 sm:mx-0">
                    <GraphView nodes={graph.nodes} links={graph.links} onSelect={(slug) => void openNote(slug)} />
                  </div>
                )}
                <div className="flex flex-wrap gap-3">
                  {session.note_slug && (
                    <button onClick={() => void reinterview(session.note_slug || "")} className="btn-ghost">
                      Re-interview
                    </button>
                  )}
                  <button
                    onClick={() => {
                      resetVoice();
                      setSession(null);
                      setJargon(null);
                      setPhase(null);
                      setAvatar("idle");
                      setNote(null);
                      setGraph(null);
                    }}
                    className="btn-primary"
                  >
                    New topic
                  </button>
                </div>
              </div>
            )}

            {error && (
              <p className="mt-5 text-clay-deep">
                {error}{" "}
                {retryable && (
                  <button className="underline underline-offset-4" onClick={() => voiceRef.current?.retry()}>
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
    <ul className="space-y-2 text-sm">
      {sources.map((source) => (
        <li key={source.url}>
          <a
            href={source.url}
            className="text-clay-deep underline decoration-clay/40 underline-offset-4"
            target="_blank"
            rel="noreferrer"
          >
            {source.title}
          </a>
        </li>
      ))}
    </ul>
  );
}
