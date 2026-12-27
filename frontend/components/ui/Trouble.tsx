"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { countdown, kindOf, type Problem } from "@/lib/problem";
import { Icon, type IconName } from "./Icon";

// The three shapes for problems. A toast fixes itself, a banner lasts a while, and a dialog needs a choice.

type Tone = "amber" | "red" | "info" | "green";

const ROUND: Record<Tone, string> = {
  amber: "bg-amber-tint text-amber-text",
  red: "bg-red-tint text-red-text",
  info: "bg-info-tint text-info",
  green: "bg-green-tint text-green-text",
};
const EDGE: Record<Tone, string> = {
  amber: "border-l-amber [[data-theme=dark]_&]:border-amber",
  red: "border-l-red [[data-theme=dark]_&]:border-red",
  info: "border-l-info-edge [[data-theme=dark]_&]:border-info-edge",
  green: "border-l-green [[data-theme=dark]_&]:border-green",
};
const STRIP: Record<Tone, string> = {
  amber: "border-amber bg-amber-tint text-amber-text",
  red: "border-red bg-red-tint text-red-text",
  info: "border-info-edge bg-info-tint text-info",
  green: "border-green bg-green-tint text-green-text",
};

const LOOKS = {
  primary: "border-blue bg-blue text-white hover:border-blue-hover hover:bg-blue-hover",
  secondary: "border-edge bg-card text-ink hover:bg-sand",
  quiet: "border-transparent bg-transparent text-blue-deep hover:bg-blue-tint",
};

/** The rounder button of the pop-ups: 36 px in toasts and banners, 40 in dialogs. */
export function Choice({ look = "secondary", big, icon, children, onClick, autoFocus }: {
  look?: keyof typeof LOOKS;
  big?: boolean;
  icon?: IconName;
  children: ReactNode;
  onClick: () => void;
  autoFocus?: boolean;
}) {
  return (
    <button
      type="button"
      autoFocus={autoFocus}
      onClick={onClick}
      className={`inline-flex flex-none items-center justify-center gap-2 whitespace-nowrap rounded-full border font-semibold leading-none transition-colors ${big ? "h-10 px-[18px] text-[15px]" : "h-9 px-3.5 text-[14px]"} ${LOOKS[look]}`}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

function Round({ tone, icon }: { tone: Tone; icon: IconName }) {
  return (
    <span className={`inline-flex h-10 w-10 flex-none items-center justify-center rounded-full ${ROUND[tone]}`}>
      <Icon name={icon} size={20} />
    </span>
  );
}

function Dismiss({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" aria-label="Dismiss" onClick={onClick} className="inline-flex h-8 w-8 flex-none items-center justify-center rounded-full border-0 bg-transparent p-0 text-mute hover:bg-sand">
      <Icon name="close" size={18} />
    </button>
  );
}

// ---------- toasts ----------

/** `progress` is a share from 0 to 1, or "moving" when nobody knows how long it takes. */
export function Toast({ tone, icon, title, children, progress, actions, onClose }: {
  tone: Tone;
  icon: IconName;
  title: string;
  children: ReactNode;
  progress?: number | "moving";
  actions?: ReactNode;
  onClose: () => void;
}) {
  return (
    <div role="status" className={`pointer-events-auto flex w-full max-w-[420px] items-start gap-3.5 rounded-2xl border border-l-4 border-line bg-card py-4 pl-[18px] pr-4 text-left shadow-pop ${EDGE[tone]}`}>
      <Round tone={tone} icon={icon} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <strong className="text-[16px] leading-[1.4] text-ink">{title}</strong>
        <div className="text-[14px] leading-[1.55] text-ink2 [overflow-wrap:anywhere]">{children}</div>
        {progress !== undefined && (
          <span aria-hidden="true" className="relative mt-2 block h-1.5 overflow-hidden rounded-full bg-sand">
            <span
              className="absolute inset-y-0 left-0 rounded-full bg-amber"
              style={progress === "moving" ? { width: "40%", animation: "fy-slide 1.6s ease-in-out infinite" } : { width: `${progress * 100}%`, transition: "width 1s linear" }}
            />
          </span>
        )}
        {actions && <div className="mt-2.5 flex flex-wrap gap-2">{actions}</div>}
      </div>
      <Dismiss onClick={onClose} />
    </div>
  );
}

/** Where toasts sit on a page with no voice dock. */
export function ToastSpot({ children }: { children: ReactNode }) {
  return <div className="pointer-events-none fixed inset-x-0 bottom-6 z-30 flex flex-col items-center gap-3 px-6 max-sm:px-4 min-[1000px]:items-end">{children}</div>;
}

function RateToast({ seconds, onRetry, onClose }: { seconds: number; onRetry: () => void; onClose: () => void }) {
  const [left, setLeft] = useState(seconds);
  const retry = useRef(onRetry);
  retry.current = onRetry;
  useEffect(() => {
    const ends = Date.now() + seconds * 1000; // a background tab gets few ticks, so go by the clock
    const timer = setInterval(() => {
      const now = Math.max(0, Math.ceil((ends - Date.now()) / 1000));
      setLeft(now);
      if (now) return;
      clearInterval(timer);
      retry.current();
    }, 1000);
    return () => clearInterval(timer);
  }, [seconds]);
  return (
    <Toast tone="amber" icon="gauge" title="Let’s take a short breath" progress={1 - left / seconds} onClose={onClose} actions={<Choice onClick={onRetry}>Try now</Choice>}>
      Feynman is getting a lot of questions right now. It will try again by itself in <strong aria-hidden="true" className="font-mono font-medium">{countdown(left)}</strong><span className="sr-only">{seconds} seconds</span>.
    </Toast>
  );
}

const SLOW = 8000;

/** True once `busy` has lasted too long to say nothing about it. `step` starts the wait again. */
export function useSlow(busy: boolean, step: unknown = null, after = SLOW): [boolean, () => void] {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), after);
    return () => clearTimeout(timer);
  }, [busy, step, after]);
  return [slow, () => setSlow(false)];
}

export function SlowToast({ onType, onClose, children }: { onType?: () => void; onClose: () => void; children?: ReactNode }) {
  return (
    <Toast
      tone="amber" icon="hourglass" title={children ? "Still working on it" : "Still thinking about that"} progress="moving" onClose={onClose}
      actions={<>
        <Choice onClick={onClose}>Keep waiting</Choice>
        {onType && <Choice look="quiet" icon="keyboard" onClick={onType}>Type it instead</Choice>}
      </>}
    >
      {children ?? "This is taking longer than usual. Your answer is safe, and Feynman will reply as soon as it can."}
    </Toast>
  );
}

// ---------- banners ----------

export function Banner({ tone, icon, title, children, action, stick }: {
  tone: Tone;
  icon: IconName;
  title: string;
  children: ReactNode;
  action?: ReactNode;
  stick?: boolean; // stays in view on a page that scrolls
}) {
  return (
    <div className={`flex-none px-8 pb-2 pt-1 max-sm:px-4 ${stick ? "sticky top-0 z-20" : ""}`}>
      <div role="status" className={`flex w-full items-center gap-3 rounded-xl border px-4 py-2.5 text-left max-sm:flex-wrap ${STRIP[tone]}`}>
        <Icon name={icon} size={18} />
        <span className="min-w-0 flex-1 text-[15px] leading-[1.5] max-sm:basis-[230px]"><strong>{title}</strong> {children}</span>
        {action && <div className="flex flex-none max-sm:pl-[30px]">{action}</div>}
      </div>
    </div>
  );
}

/** Says when the connection is gone, and when it is back. `lost` is for a server that cannot be reached. */
export function Connection({ lost }: { lost?: boolean }) {
  const [offline, setOffline] = useState(false);
  const [back, setBack] = useState(false);
  const down = offline || !!lost;
  const was = useRef(false);
  useEffect(() => {
    const look = () => setOffline(!navigator.onLine);
    look();
    window.addEventListener("online", look);
    window.addEventListener("offline", look);
    return () => {
      window.removeEventListener("online", look);
      window.removeEventListener("offline", look);
    };
  }, []);
  useEffect(() => {
    if (down) {
      was.current = true;
      return setBack(false);
    }
    if (!was.current) return;
    was.current = false;
    setBack(true);
    const timer = setTimeout(() => setBack(false), 6000);
    return () => clearTimeout(timer);
  }, [down]);
  if (down) {
    return (
      <Banner
        tone="info" icon="offline" title={offline ? "You’re offline." : "The connection dropped."}
        action={<span className="inline-flex items-center gap-1.5 text-[14px] font-semibold"><Icon name="refresh" />Reconnecting</span>}
      >
        Feynman will reconnect by itself. Everything up to your last answer is saved.
      </Banner>
    );
  }
  return back ? (
    <div className={`pointer-events-none fixed inset-x-0 z-30 flex justify-center px-6 ${lost === undefined ? "bottom-6" : "bottom-[136px] max-sm:bottom-[150px]"}`}>
      <Toast tone="green" icon="wifi" title="You’re back online" onClose={() => setBack(false)}>
        Your progress is saved.{lost !== undefined && " If you were in the middle of an answer, say it once more."}
      </Toast>
    </div>
  ) : null;
}

// ---------- dialogs ----------

type Panel = { tone: Tone; icon: IconName; title: string; text: ReactNode; children?: ReactNode; actions: ReactNode; onClose?: () => void };

export function DialogCard({ tone, icon, title, text, children, actions, onClose }: Panel) {
  return (
    <div className="flex w-full max-w-[440px] flex-col gap-[18px] rounded-[20px] border border-line bg-card p-7 text-left text-ink shadow-pop max-sm:p-5">
      <div className="flex items-start justify-between">
        <Round tone={tone} icon={icon} />
        {onClose && <Dismiss onClick={onClose} />}
      </div>
      <div className="flex flex-col gap-2">
        <h2 id="trouble" className="m-0 text-[26px] leading-[1.2]">{title}</h2>
        <p className="m-0 text-[16px] leading-[1.6] text-ink2">{text}</p>
      </div>
      {children}
      <div className="flex flex-wrap justify-end gap-2.5">{actions}</div>
    </div>
  );
}

/** Covers the page until the learner chooses. The browser keeps the focus inside, and Escape closes it. */
export function Dialog(panel: Panel & { onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = box.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={box}
      role="alertdialog"
      aria-labelledby="trouble"
      onCancel={(event) => {
        event.preventDefault();
        panel.onClose();
      }}
      className="m-auto w-full max-w-[488px] border-0 bg-transparent p-6 max-sm:p-4 backdrop:bg-[rgb(26_20_10/0.45)]"
    >
      <DialogCard {...panel} />
    </dialog>
  );
}

const SARVAM = "https://dashboard.sarvam.ai";
const isLocal = () => ["localhost", "127.0.0.1"].includes(window.location.hostname);

/** The right pop-up for a problem. "voice", "offline" and "plain" ones belong in place, so they show nothing here. */
export function Trouble({ problem, topic, answer, saved = "Nothing you did is lost, so you can try that again.", onRetry, onType, onClose, toast = true }: {
  problem: Problem | null;
  topic?: string;
  answer?: string; // the learner's last words, if the server has them
  saved?: string;
  onRetry?: () => void;
  onType?: () => void;
  onClose: () => void;
  toast?: boolean; // false if the page puts <RateLimit> somewhere else
}) {
  const router = useRouter();
  if (!problem) return null;
  const home = <Choice big onClick={() => (window.location.pathname === "/" ? onClose() : router.push("/"))}>Go home</Choice>;
  const again = (words: string) => onRetry && <Choice big autoFocus look="primary" icon="refresh" onClick={onRetry}>{words}</Choice>;
  switch (kindOf(problem)) {
    case "credits":
      return (
        <Dialog
          key="credits" tone="amber" icon="coin" title="Feynman is out of credits" onClose={onClose}
          text={<>{topic ? `Your progress on ${topic} is saved, and you` : "Nothing you did is lost. You"} can carry on as soon as the credits are topped up.</>}
          actions={isLocal()
            ? <>{onRetry && <Choice big icon="refresh" onClick={onRetry}>Try again</Choice>}<Choice big look="primary" icon="arrow" onClick={() => window.open(SARVAM, "_blank", "noopener")}>Get more credits</Choice></>
            : <>{home}{again("Try again")}</>}
        />
      );
    case "timeout":
      return (
        <Dialog
          key="timeout" tone="amber" icon="clock" title="Feynman didn’t answer in time" onClose={onClose}
          text={onType ? "Feynman took too long to answer. You can ask again, or go on by typing." : "Feynman took too long to answer. You can ask again."}
          actions={<>{onType ? <Choice big icon="keyboard" onClick={onType}>Type instead</Choice> : home}{again("Ask again")}</>}
        >
          {answer && (
            <span className="flex items-center gap-2.5 text-[14px] leading-[1.55] text-ink2">
              <Icon name="check" className="text-green" />
              <span>Your last answer was saved: “{answer.length > 40 ? `${answer.slice(0, 40).trimEnd()}…` : answer}”</span>
            </span>
          )}
        </Dialog>
      );
    case "setup":
      return <Dialog key="setup" tone="amber" icon="server" title="Feynman isn’t set up yet" text={problem.message} onClose={onClose} actions={<>{home}{again("Try again")}</>} />;
    case "broke":
      return <Dialog key="broke" tone="red" icon="server" title="Something broke on our side" text={`It isn’t anything you did. ${saved}`} onClose={onClose} actions={<>{home}{again("Try again")}</>} />;
    case "rate":
      return toast ? <ToastSpot><RateLimit problem={problem} onRetry={onRetry} onClose={onClose} /></ToastSpot> : null;
    default:
      return null;
  }
}

export function RateLimit({ problem, onRetry, onClose }: { problem: Problem; onRetry?: () => void; onClose: () => void }) {
  const [round, setRound] = useState({ problem, n: 0 });
  if (round.problem !== problem) setRound({ problem, n: round.n + 1 }); // a new refusal starts a new wait
  return <RateToast key={round.n} seconds={Math.round(problem.retry_after ?? 20)} onRetry={onRetry ?? onClose} onClose={onClose} />;
}

/** For a page that is read aloud. A broken voice only costs the sound, so it is a banner. */
export function ReadingTrouble({ read }: { read: { error: Problem | null; index: number; play: (from: number) => unknown; forget: () => void } }) {
  if (!read.error) return null;
  const again = () => void read.play(read.index);
  if (kindOf(read.error) !== "voice") return <Trouble problem={read.error} onRetry={again} onClose={read.forget} />;
  return (
    <Banner tone="amber" icon="micOff" title="Voice is taking a break." action={<Choice icon="refresh" onClick={again}>Try again</Choice>}>
      You can read this yourself for now.
    </Banner>
  );
}

/** A problem that is told in place, or null if it has a pop-up. */
export const inPlace = (problem: Problem | null) => (problem && ["plain", "offline"].includes(kindOf(problem)) ? problem.message : "");
