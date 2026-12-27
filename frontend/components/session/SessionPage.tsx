"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Avatar, Badge, Button, ButtonLink, CARD, Icon, IconButton, Notice, Page, TopBar, type IconName, type Mood, type Tone } from "@/components/ui";
import { Spot } from "@/components/ui/Art";
import { Banner, Choice, RateLimit, SlowToast, Toast, Trouble } from "@/components/ui/Trouble";
import { skipGap } from "@/lib/api";
import type { Material, Session, StartingPoint } from "@/lib/contract";
import { kindOf } from "@/lib/problem";
import type { Settings } from "@/lib/settings";
import { count, lastQuestion } from "@/lib/text";
import { useSettings } from "@/lib/useSettings";
import { Chat, SystemNote } from "./Chat";
import { Dock } from "./Dock";
import { Results } from "./Results";
import { TestProgress } from "./Score";
import type { Mark } from "./state";
import { useVoiceSession, type VoiceSession } from "./useVoiceSession";

export function SessionPage() {
  return (
    <Suspense fallback={<Page><TopBar /></Page>}>
      <Loader />
    </Suspense>
  );
}

function Loader() {
  const id = useSearchParams().get("id") ?? "";
  // A new session gets fresh state, for example after "Test me again".
  return id ? <Live key={id} id={id} /> : <Missing message="Start with a topic, and Feynman takes it from there." />;
}

function Missing({ message }: { message: string }) {
  return (
    <Page>
      <TopBar />
      <Notice art={<Spot name="empty" className="w-full" />} title="There is no session here">
        <p className="m-0 text-[17px] text-mute">{message}</p>
        <ButtonLink href="/" kind="primary" after="arrow">Start a session</ButtonLink>
      </Notice>
    </Page>
  );
}

function Live({ id }: { id: string }) {
  const { settings, still } = useSettings();
  const router = useRouter();
  const voice = useVoiceSession(id, settings);
  const { state, session } = voice;

  if (voice.missing) return <Missing message={voice.missing} />;
  if (!session) {
    return (
      <Page>
        <TopBar />
        <Trouble problem={voice.popup} onRetry={voice.retry} onClose={voice.dismiss} saved="Your session is saved, so you can pick up where you stopped." />
      </Page>
    );
  }
  if (state.result?.final) return <Results session={session} result={state.result} onRefresh={voice.refresh} />;

  const testing = ["gap", "grill", "repair"].includes(state.stage);
  const end = () => {
    if (voice.status !== "open") router.push("/");
    else if (state.stage === "pretest") voice.skip();
    else if (state.stage === "grill" || state.stage === "repair") voice.end();
    else router.push("/");
  };
  const props = { voice, session, settings, still, end };
  const heard = state.messages.findLast((m) => m.role === "learner" && m.final);
  return (
    <>
      {testing ? <Test {...props} /> : <Probe {...props} />}
      <Trouble
        problem={voice.popup} topic={session.topic} toast={false}
        answer={heard?.role === "learner" ? heard.text : undefined}
        saved="Your session and everything you’ve said so far are saved, so you can pick up right where you stopped."
        onRetry={voice.retry}
        onType={["pretest", "grill", "repair"].includes(state.stage) ? () => {
          voice.retry();
          if (!voice.typing) voice.toggleTyping();
        } : undefined}
        onClose={voice.dismiss}
      />
    </>
  );
}

type ScreenProps = { voice: VoiceSession; session: Session; settings: Settings; still: boolean; end: () => void };

function openDoc(id: string) {
  window.open(`/doc/?session=${id}`, `feynman-doc-${id}`);
}

/** The problem in its place in the conversation: after its pop-up is closed, or if it needs none. */
function Problem({ voice }: { voice: VoiceSession }) {
  const { error } = voice.state;
  if (!error || (voice.popup && kindOf(error) !== "plain")) return null;
  const again = error.retryable || error.code === "disconnected";
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <Alert>{error.message}</Alert>
      {again && <Button size="small" icon="replay" onClick={voice.retry}>Try again</Button>}
      {!again && voice.status === "closed" && <Button size="small" icon="replay" onClick={voice.connect}>Reconnect</Button>}
    </div>
  );
}

function Top({ voice, context }: { voice: VoiceSession; context: string }) {
  const tryVoice = () => {
    voice.speak();
    if (voice.state.error) voice.retry();
  };
  return (
    <>
      <TopBar context={context} lost={voice.lost} />
      {voice.state.voiceDown && !voice.lost && (
        <Banner
          tone="amber" icon="micOff" title="Voice is taking a break."
          action={voice.typing
            ? <Choice icon="mic" onClick={tryVoice}>Try the voice again</Choice>
            : <Choice icon="keyboard" onClick={voice.toggleTyping}>Type instead</Choice>}
        >
          You can type your answers for now. Feynman will speak again when it’s back.
        </Banner>
      )}
    </>
  );
}

/** Problems that need no choice. They sit above the voice dock. */
function Toasts({ voice, session }: { voice: VoiceSession; session: Session }) {
  const [read, setRead] = useState(false);
  const { popup } = voice;
  return (
    <>
      {popup && kindOf(popup) === "rate" && <RateLimit problem={popup} onRetry={voice.retry} onClose={voice.dismiss} />}
      {voice.slow && (
        <SlowToast onClose={voice.hideSlow} onType={voice.typing ? undefined : () => {
          voice.toggleTyping();
          voice.hideSlow();
        }} />
      )}
      {session.brief?.search_failed && !read && !voice.slow && !popup && ["pretest", "research"].includes(voice.state.stage) && (
        <Toast tone="info" icon="link" title="Couldn’t search the web" onClose={() => setRead(true)}>
          {session.materials.length
            ? "Your study doc will use only what you added."
            : "Your study doc will use what Feynman already knows, so check the facts that matter to you."}
        </Toast>
      )}
    </>
  );
}

// ---------- before the test: talk, research, study doc ----------

function Probe({ voice, session, settings, end }: ScreenProps) {
  const { state, status, speaking, listening } = voice;
  const { stage, messages } = state;
  const box = useRef<HTMLDivElement>(null);
  const last = messages.at(-1);
  const [open, setOpen] = useState(() => window.innerWidth > 1000); // on a small screen it covers the conversation
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [messages.length, last && "text" in last ? last.text : "", state.error]);

  const sources = session.brief?.sources.length ?? 0;
  const said = messages.findLast((m) => m.role === "feynman");
  const ready = stage === "brief";
  const mood: Mood = ready ? "idle" : stage === "research" ? "thinking" : speaking ? "speaking" : listening ? "listening" : status === "open" && said ? "thinking" : "idle";
  let label = "Finding out what you already know";
  let icon: IconName = "chat";
  let line: ReactNode = said ? `“${lastQuestion(said.text)}”` : status === "off" ? "Tap the mic, and we start." : "Getting ready…";
  if (stage === "research") {
    [label, icon, line] = ["Researching your gaps", "search", "I am reading up and writing your study doc."];
  } else if (ready) {
    [label, icon, line] = ["Your study doc is ready", "book", "Read it, then explain it back to me."];
  }

  const mark = ({ stage: at }: Mark) => {
    if (at === "research") return <SystemNote icon="search"><span>Researching your gaps{sources > 0 && ` · ${count(sources, "source")}`}</span></SystemNote>;
    if (at === "brief") {
      return (
        <SystemNote icon="book">
          <span>Study doc ready</span>
          <a href={`/doc/?session=${session.id}`} onClick={(event) => {
            event.preventDefault();
            openDoc(session.id);
          }} className="font-semibold">Open in new window</a>
        </SystemNote>
      );
    }
    return null;
  };

  return (
    <Page fixed>
      <Top voice={voice} context={`${session.topic} · ${ready ? "Study doc" : stage === "research" ? "Researching" : "Getting to know you"}`} />
      <main className="mx-auto my-0 relative flex min-h-0 w-full max-w-[1280px] flex-1 items-stretch gap-8 px-8 pb-5 max-sm:px-4 max-sm:pb-3">
        <section aria-label="Conversation" className="flex min-h-0 min-w-0 flex-1 flex-col gap-[22px] max-sm:gap-3">
          <div className="flex items-center gap-6 pb-2 pt-7 max-sm:gap-4 max-sm:pt-4">
            <Avatar mood={mood} size={96} />
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="flex items-center gap-1.5 text-[13px] font-semibold text-blue-deep"><Icon name={icon} />{label}</span>
              <p className="m-0 text-[26px] font-semibold leading-[1.4] [text-wrap:pretty] max-sm:text-[20px]">{line}</p>
              {ready && (
                <div className="flex flex-wrap gap-2.5 pt-1.5">
                  <Button kind="primary" size="small" icon="book" onClick={() => openDoc(session.id)}>Open in new window</Button>
                </div>
              )}
            </div>
            {!open && (
              <button
                type="button"
                aria-label="Show progress"
                onClick={() => setOpen(true)}
                className="ml-auto inline-flex h-10 flex-none items-center gap-2 self-start whitespace-nowrap rounded-full border border-edge bg-card px-4 text-[15px] font-semibold text-ink hover:bg-sand max-sm:px-2.5"
              >
                <Icon name="panelOpen" size={18} />
                <span className="max-sm:hidden">Show progress</span>
              </button>
            )}
          </div>
          <div ref={box} aria-live="polite" className="flex min-h-0 flex-1 flex-col gap-[22px] overflow-y-auto border-t border-line pr-2 pt-6">
            <Chat messages={messages} voice={voice} captions={settings.captions} mark={mark} />
            <Problem voice={voice} />
          </div>
          <Dock voice={voice} onEnd={end} above={<Toasts voice={voice} session={session} />} />
        </section>
        {open && (
          <aside aria-label="Your progress" className="flex min-h-0 min-w-0 flex-[0_0_340px] flex-col overflow-y-auto pt-7 max-[1000px]:absolute max-[1000px]:inset-0 max-[1000px]:z-20 max-[1000px]:bg-bg max-[1000px]:px-8 max-[1000px]:pb-5 max-sm:px-4 max-sm:pt-4">
            <StartCard session={session} point={state.point} stage={stage} onHide={() => setOpen(false)} />
          </aside>
        )}
      </main>
    </Page>
  );
}

const MATERIAL: Record<Material["kind"], IconName> = { pdf: "file", text: "file", image: "image", link: "globe" };

function StartCard({ session, point, stage, onHide }: {
  session: Session;
  point: StartingPoint | null;
  stage: Session["stage"];
  onHide: () => void;
}) {
  const groups: [string, Tone, string, string[]][] = [
    ["Solid", "green", "bg-green", point?.solid ?? []],
    ["Fuzzy", "amber", "bg-amber", point?.fuzzy ?? []],
    ["Not yet heard", "sand", "bg-edge", point?.unheard ?? []],
  ];
  return (
    <div className={`${CARD} flex flex-[1_0_auto] flex-col gap-5 p-[22px]`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[13px] font-semibold text-mute">Your starting point</span>
          <span className="break-words text-[17px] font-bold">{session.topic}</span>
        </div>
        <IconButton icon="panelClose" glyph={18} label="Hide progress" size="h-9 w-9 flex-none !rounded-[10px]" onClick={onHide} />
      </div>
      {groups.map(([name, tone, dot, items]) => items.length > 0 && (
        <div key={name} className="flex flex-col items-stretch gap-2.5">
          <Badge tone={tone}>{name}</Badge>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {items.map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-[15px] leading-[1.5]">
                <span aria-hidden="true" className={`mt-[9px] h-1.5 w-1.5 flex-none rounded-full ${dot}`} />
                {item}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {session.materials.length > 0 && (
        <div className={`flex flex-col gap-2.5 ${point ? "border-t border-line pt-4" : ""}`}>
          <span className="text-[13px] font-semibold text-mute">{stage === "pretest" ? "Reading your context" : "Your context"}</span>
          <div className="flex flex-wrap gap-2">
            {session.materials.map((m) => <Badge key={m.id} icon={/\.(md|markdown)$/i.test(m.name) ? "hash" : MATERIAL[m.kind]}>{m.name}</Badge>)}
          </div>
        </div>
      )}
      <p className="m-0 text-[14px] text-mute">
        {stage === "brief" ? "The study doc fills these gaps. When you have read it, I will ask you to explain it back."
          : stage === "research" ? "I am looking into the gaps now. The study doc takes a few seconds."
            : point ? "After two or three more answers I’ll research the gaps and write you a short study doc."
              : "Say what you know, even if it is a guess. I sort it here as you talk."}
      </p>
    </div>
  );
}

// ---------- the test ----------

function Test({ voice, session, settings, still, end }: ScreenProps) {
  const { state } = voice;
  const { stage, messages, progress } = state;
  const bottom = useRef<HTMLDivElement>(null);
  const [checked, setChecked] = useState(false);
  const graded = messages.filter((m) => m.role === "card" && m.graded).length;
  useEffect(() => {
    // Skip the first paint, so that the progress is what you see first.
    if (!checked) return setChecked(true);
    bottom.current?.scrollIntoView({ block: "end", behavior: still ? "auto" : "smooth" });
  }, [messages.length, graded, state.error]); // eslint-disable-line react-hooks/exhaustive-deps

  const from = messages.findIndex((m) => m.role === "mark" && ["gap", "grill"].includes(m.stage));
  const shown = from < 0 ? messages : messages.slice(from);
  const mark = ({ stage: at }: Mark) => {
    if (at === "gap" && stage === "gap") return <Pause id={session.id} />;
    if (at === "grill") return <SystemNote icon="award"><span>Test starts{progress && ` · ${progress.of} questions`}</span></SystemNote>;
    if (at === "repair") return <SystemNote icon="flag"><span>Closing the gaps</span></SystemNote>;
    return null;
  };

  return (
    <Page>
      <Top voice={voice} context={`${session.topic} · ${stage === "repair" ? "Closing gaps" : "Test"}`} />
      <main className="mx-auto my-0 w-full max-w-[880px] flex-1 px-8 pb-8 pt-6 max-sm:px-4">
        <section aria-label="Test conversation" className="flex min-w-0 flex-col gap-[22px]">
          {progress && <TestProgress progress={progress} />}
          <div aria-live="polite" className="flex flex-col gap-[22px]">
            <Chat messages={shown} voice={voice} captions={settings.captions} plain mark={mark} />
            <Problem voice={voice} />
          </div>
          <div ref={bottom} className="-mt-[22px] scroll-mb-[260px]" />
        </section>
      </main>
      <Dock voice={voice} onEnd={end} bar above={<Toasts voice={voice} session={session} />} />
    </Page>
  );
}

/** The pause between reading and recall. It helps memory, so skipping is possible but not the default. */
function Pause({ id }: { id: string }) {
  const [left, setLeft] = useState(10);
  useEffect(() => {
    const timer = setInterval(() => setLeft((old) => Math.max(0, old - 1)), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className={`${CARD} flex max-w-[640px] flex-wrap items-center gap-5 p-6`}>
      <span role="timer" className="w-14 text-center text-[32px] font-bold leading-[1.2] text-blue">{left}</span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-[19px] font-semibold leading-[1.45]">Doc away. Give it ten seconds.</span>
        <span className="text-[15px] text-mute">Let it settle, then explain it from memory.</span>
      </div>
      <Button size="small" onClick={() => skipGap(id).catch(() => {})}>Skip</Button>
    </div>
  );
}
