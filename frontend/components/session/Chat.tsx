import { useState, type ReactNode } from "react";
import { Avatar, Badge, Button, CARD, Icon, type IconName } from "@/components/ui";
import type { Graded } from "@/lib/contract";
import { clock, splitTerms } from "@/lib/text";
import type { Card, Heard, Message, Said } from "./state";
import type { VoiceSession } from "./useVoiceSession";

type ChatProps = {
  messages: Message[];
  voice: VoiceSession;
  captions: boolean;
  /** Feynman's lines sit on sand in the first conversation, and on the page itself in the test. */
  plain?: boolean;
  mark: (stage: Message & { role: "mark" }) => ReactNode;
};

export function Chat({ messages, voice, captions, plain, mark }: ChatProps) {
  const lastSaid = messages.findLast((m) => m.role === "feynman")?.key;
  const lastCard = messages.findLast((m) => m.role === "card")?.key;
  return messages.map((m) => {
    if (m.role === "mark") return <div key={m.key} className="empty:hidden">{mark(m)}</div>;
    if (m.role === "learner") return <Learner key={m.key} message={m} />;
    if (m.role === "card") return <QuestionCard key={m.key} card={m} open={m.key === lastCard && !m.graded} voice={voice} />;
    return (
      <Feynman
        key={m.key}
        message={m}
        live={voice.speaking && m.key === lastSaid}
        replaying={voice.replaying === m.key}
        onReplay={() => voice.replay(m)}
        onSkip={m.gap && m.gap === voice.state.gap?.id && !voice.state.result?.final ? voice.skip : undefined}
        captions={captions}
        plain={plain}
      />
    );
  });
}

function Feynman({ message, live, replaying, onReplay, onSkip, captions, plain }: {
  message: Said;
  live: boolean;
  replaying: boolean;
  onReplay: () => void;
  onSkip?: () => void;
  captions: boolean;
  plain?: boolean;
}) {
  const { text, terms, toUnpack, goalClear, seconds } = message;
  return (
    <div className="flex max-w-[720px] items-start gap-3">
      <Avatar mood="idle" size={32} />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex items-center gap-2.5 text-[13px] text-mute">
          <span className="font-bold text-ink">Feynman</span>
          <button
            type="button"
            aria-label={replaying ? "Stop the replay" : "Replay this message"}
            disabled={live}
            onClick={onReplay}
            className="inline-flex h-6 items-center gap-1 border-0 bg-transparent p-0 text-[13px] text-mute enabled:hover:text-blue"
          >
            <Icon name={replaying ? "pause" : "sound"} size={14} />
            {live ? "Speaking now" : replaying ? "Playing" : seconds ? `Spoken · ${clock(seconds)}` : "Replay"}
          </button>
        </div>
        {captions && (
          <div className={`text-[17px] leading-[1.65] text-ink [text-wrap:pretty] ${plain ? "" : "rounded-[8px_20px_20px_20px] bg-sand px-[18px] py-3.5"}`}>
            {splitTerms(text, terms).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}
          </div>
        )}
        {(toUnpack > 0 || goalClear || onSkip) && (
          <div className="flex flex-wrap gap-2 pt-1">
            {toUnpack > 0 && <Badge tone="amber" icon="flag">{toUnpack} term{toUnpack > 1 && "s"} to unpack</Badge>}
            {goalClear && <Badge tone="green" icon="check">Goal is clear</Badge>}
            {onSkip && <Badge icon="next" onClick={onSkip}>Skip this one</Badge>}
          </div>
        )}
      </div>
    </div>
  );
}

function Learner({ message }: { message: Heard }) {
  return (
    <div className="flex justify-end">
      <div className="flex min-w-0 max-w-[600px] flex-col items-end gap-1.5">
        <div className="flex items-center gap-1 text-[13px] text-mute">
          <Icon name={message.typed ? "keyboard" : "mic"} size={14} />
          {message.typed ? "You typed" : message.final ? `You said${message.seconds ? ` · ${clock(message.seconds)}` : ""}` : "Listening…"}
        </div>
        <div className={`max-w-full break-words rounded-[20px_8px_20px_20px] bg-blue-tint px-[18px] py-3.5 text-[17px] leading-[1.65] text-ink [text-wrap:pretty] ${message.final ? "" : "opacity-70"}`}>
          {splitTerms(message.text, message.terms).map((part, i) => (i % 2 ? (
            <mark key={i} className="rounded-[4px] border-b-2 border-amber bg-amber-tint px-1 py-px text-amber-text">{part}</mark>
          ) : part))}
        </div>
      </div>
    </div>
  );
}

/** A thin line across the conversation, such as "Researching your gaps". */
export function SystemNote({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <div className="flex items-center justify-center gap-2.5 py-1 text-[14px] text-mute">
      <span className="h-px max-w-[120px] flex-1 bg-line" />
      <Icon name={icon} />
      {children}
      <span className="h-px max-w-[120px] flex-1 bg-line" />
    </div>
  );
}

// ---------- question cards ----------

const KINDS: Record<Card["question"]["kind"], [IconName, string]> = {
  multi: ["check", "Choose all that apply"],
  single: ["next", "Choose one"],
  tf: ["help", "True or false"],
  explain: ["chat", "In your own words"],
};

function QuestionCard({ card, open, voice }: { card: Card; open: boolean; voice: VoiceSession }) {
  const { question, n, of, graded } = card;
  const [picked, setPicked] = useState<number[]>([]);
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  const locked = !open || sent;
  const [icon, name] = KINDS[question.kind];
  const send = (reply: { text?: string; choices?: number[] }) => {
    setSent(true);
    voice.answer(reply);
  };
  const choose = (i: number) => setPicked((old) => (question.kind === "single" ? [i] : old.includes(i) ? old.filter((x) => x !== i) : [...old, i]));

  return (
    <div className={`${CARD} max-w-[640px] p-6`}>
      <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[13px] font-semibold text-mute">Question {n} of {of}</span>
          <Badge tone="blue" icon={icon}>{name}</Badge>
        </div>
        <legend className="float-left w-full p-0 text-[19px] font-semibold leading-[1.45] text-ink">{question.prompt}</legend>

        {(question.kind === "single" || question.kind === "multi") && (
          <div className="flex flex-col gap-2.5">
            {question.options.map((option, i) => (
              <Option key={i} name={question.id} letter={"ABCD"[i]} text={option} multi={question.kind === "multi"} graded={graded} index={i} on={picked.includes(i)} onPick={() => choose(i)} />
            ))}
          </div>
        )}
        {question.kind === "tf" && (
          <div className="flex flex-wrap gap-3">
            {question.options.map((option, i) => (
              <button
                key={option}
                type="button"
                aria-pressed={graded ? graded.chosen.includes(i) : picked.includes(i)}
                onClick={() => {
                  setPicked([i]);
                  send({ choices: [i] });
                }}
                className={`flex min-h-16 flex-[1_1_160px] items-center justify-center gap-2.5 rounded-xl border text-[18px] font-semibold ${tone(graded, i, picked.includes(i))}`}
              >
                <Icon name={i ? "close" : "check"} size={22} />
                {option}
              </button>
            ))}
          </div>
        )}
        {question.kind === "explain" && !graded && (
          <div className="flex flex-col gap-2">
            <label htmlFor={question.id} className="text-[14px] font-semibold text-ink2">Your explanation</label>
            <textarea
              id={question.id}
              rows={3}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Explain it as you would to a 12-year-old"
              className="w-full resize-y rounded-xl border border-edge bg-sand px-4 py-3.5 text-[16px] leading-[1.6] text-ink"
            />
          </div>
        )}

        {graded ? <Feedback graded={graded} /> : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[14px] text-mute">
              <Icon name="mic" />
              <span>
                {question.kind === "tf" ? "Say “true” or “false”, then say why" : question.kind === "explain" ? "Talking works better than typing here" : question.kind === "multi" ? "Say the letters, or tap" : "Say a letter, or tap"}
              </span>
            </div>
            {question.kind === "explain" ? (
              <div className="flex gap-2.5">
                {!voice.micOn && !voice.blocked && <Button icon="mic" onClick={voice.speak}>Speak</Button>}
                <Button kind="primary" disabled={!text.trim()} onClick={() => send({ text: text.trim() })}>Submit</Button>
              </div>
            ) : question.kind !== "tf" && (
              <Button kind="primary" disabled={!picked.length} onClick={() => send({ choices: [...picked].sort() })}>Submit</Button>
            )}
          </div>
        )}
      </fieldset>
    </div>
  );
}

function tone(graded: Graded | undefined, i: number, on: boolean): string {
  if (graded?.correct.includes(i)) return "border-green bg-green-tint text-green-text";
  if (graded?.chosen.includes(i)) return "border-red bg-red-tint text-red-text";
  return on ? "border-blue bg-blue-tint text-ink" : "border-edge bg-card text-ink enabled:hover:bg-sand";
}

function Option({ name, letter, text, multi, graded, index, on, onPick }: {
  name: string;
  letter: string;
  text: string;
  multi: boolean;
  graded?: Graded;
  index: number;
  on: boolean;
  onPick: () => void;
}) {
  const right = graded?.correct.includes(index);
  const chosen = graded ? graded.chosen.includes(index) : on;
  const look = !chosen
    ? `m-px border ${right ? "border-green" : "border-edge"} bg-card`
    : !graded ? "border-2 border-blue bg-blue-tint" : right ? "border-2 border-green bg-green-tint" : "border-2 border-red bg-red-tint";
  const box = !chosen ? "border-edge bg-card" : !graded ? "border-blue bg-blue" : right ? "border-green bg-green" : "border-red bg-red";
  return (
    <label className={`relative flex min-h-14 items-center gap-3.5 rounded-xl px-4 py-3 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue ${graded ? "" : "cursor-pointer"} ${look}`}>
      <input type={multi ? "checkbox" : "radio"} name={name} checked={chosen} onChange={onPick} className="absolute h-px w-px opacity-0" />
      <span aria-hidden="true" className={`flex h-[26px] w-[26px] flex-none items-center justify-center border-[1.5px] ${multi ? "rounded-[6px]" : "rounded-full"} ${box}`}>
        {!chosen ? <span className="text-[13px] font-bold text-ink2">{letter}</span>
          : graded || multi ? <Icon name={graded && !right ? "close" : "check"} size={14} weight={3} className="text-white" />
            : <span className="h-2.5 w-2.5 rounded-full bg-white" />}
      </span>
      <span className="flex-1 text-[16px] leading-[1.5] text-ink">{text}</span>
      {graded && right && <Badge tone="green" icon={chosen ? "check" : undefined}>{chosen ? "Correct" : "You missed this"}</Badge>}
      {graded && chosen && !right && <Badge tone="red" icon="close">Not this one</Badge>}
    </label>
  );
}

function Feedback({ graded }: { graded: Graded }) {
  const some = graded.ok || graded.chosen.some((i) => graded.correct.includes(i)) || graded.headline === "Close";
  return (
    <div role="status" className="flex flex-col gap-2.5 border-t border-line pt-3.5">
      <div className={`flex items-center gap-2 text-[15px] font-semibold ${some ? "text-green-text" : "text-red-text"}`}>
        <Icon name={some ? "check" : "close"} size={18} />
        {graded.headline}
      </div>
      <p className="m-0 text-[15px] leading-[1.6] text-ink2">{graded.feedback}</p>
    </div>
  );
}
