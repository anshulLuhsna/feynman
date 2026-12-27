"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui";
import type { VoiceSession } from "./useVoiceSession";

const BARS = [28, 20, 25, 24, 21, 27, 17, 29, 12, 29, 13, 29, 18, 27, 22, 24, 26, 20, 28, 15, 29, 10];
const pill = "inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-card px-5 text-[16px] max-sm:px-3.5 max-sm:text-[15px] font-semibold leading-none";

/** The bar at the bottom of every session screen: type, talk or end. */
export function Dock({ voice, topic, since, onEnd, sticky, above }: {
  voice: VoiceSession;
  topic: string;
  since: number;
  onEnd: () => void;
  sticky?: boolean;
  above?: ReactNode; // toasts
}) {
  const { status, speaking, listening, canType, micOn, blocked, typing, level, state } = voice;
  const [minutes, setMinutes] = useState(1);
  const [text, setText] = useState("");
  useEffect(() => {
    const tick = () => setMinutes(Math.max(1, Math.round((Date.now() / 1000 - since) / 60)));
    tick();
    const timer = setInterval(tick, 15000);
    return () => clearInterval(timer);
  }, [since]);

  const active = listening && micOn;
  const off = status === "off" || status === "closed";
  const talks = ["pretest", "grill", "repair"].includes(state.stage);
  const hint = blocked && !micOn ? blocked
    : off ? "Tap the mic to start"
      : status !== "open" ? (status === "reconnecting" ? "Reconnecting…" : "Connecting…")
        : !talks ? "" : state.voiceDown && canType && !listening ? "Tap the mic to try the voice again" : speaking ? "Tap the mic to interrupt"
          : active ? "Listening… pause to finish"
            : listening ? (typing ? "" : "Tap the mic to talk") : "Thinking…";

  const send = () => {
    if (!text.trim() || !canType) return; // otherwise the words would be lost
    voice.answer({ text: text.trim() });
    setText("");
  };

  return (
    <div className={`flex-none border-t border-line bg-card px-8 py-4 max-sm:px-4 max-sm:py-3 ${sticky ? "sticky bottom-0 z-10" : "relative z-10"}`}>
      {above && <div className="pointer-events-none absolute inset-x-0 bottom-full flex flex-col items-center gap-3 px-6 pb-4 max-sm:px-4">{above}</div>}
      <div className="mx-auto flex max-w-[1120px] flex-col gap-3">
        {typing && talks && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
            className="flex items-end gap-2.5"
          >
            <label htmlFor="answer" className="sr-only">Your answer</label>
            <textarea
              id="answer"
              autoFocus
              rows={2}
              value={text}
              maxLength={4000}
              placeholder="Explain it as you would to a 12-year-old"
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                send();
              }}
              className="min-w-0 flex-1 resize-none rounded-xl border border-edge bg-sand px-4 py-3 text-[16px] leading-[1.5] text-ink"
            />
            <button type="submit" disabled={!text.trim() || !canType} className="h-12 rounded-full border border-blue bg-blue px-6 text-[16px] font-semibold text-white hover:bg-blue-hover disabled:opacity-60">
              Send
            </button>
          </form>
        )}
        <div className="flex flex-wrap items-center justify-between gap-5 max-sm:justify-center max-sm:gap-3">
          <div className="flex min-w-0 flex-[1_1_220px] items-center gap-2.5 max-sm:hidden">
            <span className="truncate text-[14px] text-mute">{topic} · {minutes} min</span>
          </div>
          <button type="button" onClick={voice.toggleTyping} className={`${pill} border border-ink2 text-ink2 hover:bg-sand`}>
            <Icon name={typing ? "mic" : "keyboard"} size={20} />
            {typing ? "Talk instead" : "Type instead"}
          </button>
          <div className="relative h-[72px] w-[72px] flex-none">
            {active && (
              <div aria-hidden="true" className="absolute -inset-2 rounded-full border-2 border-blue opacity-30" style={{ animation: "fy-ring 1.6s cubic-bezier(0.45,0,0.55,1) infinite" }} />
            )}
            <button
              type="button"
              aria-label={blocked && !micOn ? "Microphone blocked. Try again" : off ? "Start" : speaking ? "Interrupt and talk" : active ? "I’m done talking" : "Start talking"}
              aria-pressed={active}
              onClick={voice.tapMic}
              className={`absolute inset-0 flex items-center justify-center rounded-full border-2 shadow-soft ${
                blocked && !micOn ? "border-edge bg-sand text-mute" : active || off ? "border-blue bg-blue text-white" : "border-blue bg-card text-blue hover:bg-blue-tint"
              }`}
            >
              <Icon name="mic" size={30} />
            </button>
          </div>
          <button type="button" onClick={onEnd} className={`${pill} border-[1.5px] border-red text-red-stop hover:bg-red-tint`}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" className="block flex-none">
              <rect width="14" height="14" x="5" y="5" rx="2" fill="var(--stop-icon)" />
            </svg>
            End
          </button>
          <div role="status" className="flex min-w-0 flex-[1_1_220px] flex-col justify-center gap-1 max-sm:basis-full max-sm:items-center">
            <span className={`text-[14px] ${active ? "font-semibold text-ink" : "text-mute"}`}>{hint}</span>
            {active && (
              <div aria-hidden="true" className="flex h-[30px] items-center gap-[3px]">
                {BARS.map((height, i) => (
                  <div key={i} className="w-[3px] rounded-[2px] bg-blue transition-transform duration-150" style={{ height, transform: `scaleY(${0.25 + Math.min(0.75, level * (0.6 + (i % 5) * 0.25))})` }} />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
