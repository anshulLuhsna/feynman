"use client";

import { useEffect, useState } from "react";
import { Alert, Badge, Button, CARD, Icon, Page, Switch, TopBar, type IconName } from "@/components/ui";
import { getExport, getFolder, setFolder } from "@/lib/api";
import type { Folder, Strictness, Voice } from "@/lib/contract";
import { LINES, MAX_WEIGHT, PACES, PARTS, rebalance, VOICES } from "@/lib/settings";
import { useSettings } from "@/lib/useSettings";

const SECTIONS: { id: string; name: string; icon: IconName }[] = [
  { id: "strict", name: "Strictness", icon: "sliders" },
  { id: "score", name: "Scoring", icon: "award" },
  { id: "voice", name: "Voice", icon: "mic" },
  { id: "visuals", name: "Visuals", icon: "play" },
  { id: "know", name: "Knowledge folder", icon: "folder" },
];
const LEVELS: { id: Strictness; name: string; about: string }[] = [
  { id: "low", name: "Low", about: "Accepts the main idea in your own words. Gives hints sooner." },
  { id: "medium", name: "Medium", about: "Wants plain words and the key details. Waits before helping." },
  { id: "hard", name: "Hard", about: "No unexplained jargon. Follow-ups on every edge case. Hints only when asked." },
];

export function Settings() {
  const { settings, change } = useSettings();
  const [current, setCurrent] = useState("strict");

  useEffect(() => {
    const spot = () => {
      const end = window.innerHeight + window.scrollY >= document.body.scrollHeight - 4 && window.scrollY > 0;
      const passed = SECTIONS.filter((s) => (document.getElementById(s.id)?.getBoundingClientRect().top ?? 1e9) < 160);
      setCurrent(end ? "know" : (passed.at(-1)?.id ?? "strict"));
    };
    window.addEventListener("scroll", spot, { passive: true });
    return () => window.removeEventListener("scroll", spot);
  }, []);

  return (
    <Page>
      <TopBar context="Settings" home />
      <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-wrap items-start gap-12 px-8 pb-16 pt-9 max-sm:gap-6 max-sm:px-4">
        <nav aria-label="Settings sections" className="sticky top-6 flex max-w-[240px] flex-[1_1_200px] flex-col gap-3 max-[820px]:static">
          <h1 className="mb-2 mt-0 px-3 text-[28px]">Settings</h1>
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  aria-current={current === s.id || undefined}
                  className={`flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-[15px] font-semibold no-underline ${
                    current === s.id ? "bg-blue-tint text-blue-deep" : "text-ink2 hover:bg-sand hover:text-ink2"
                  }`}
                >
                  <Icon name={s.icon} size={18} />
                  {s.name}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-11 max-sm:flex-[999_1_280px]">
          <Section id="strict" title="Strictness" about="How hard Feynman pushes before it counts a topic as learned.">
            <div role="radiogroup" aria-label="Strictness" className="flex flex-wrap gap-3.5">
              {LEVELS.map((level) => {
                const on = settings.strictness === level.id;
                return (
                  <label
                    key={level.id}
                    className={`flex flex-[1_1_220px] cursor-pointer flex-col gap-2.5 rounded-[20px] ${
                      on ? "border-2 border-blue bg-blue-tint p-[19px]" : "border border-edge bg-card p-5"
                    }`}
                  >
                    <span className="flex min-h-[31px] items-center justify-between gap-2">
                      <span className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="strict"
                          checked={on}
                          onChange={() => change({ strictness: level.id })}
                          className="m-0 h-5 w-5 accent-blue"
                        />
                        <span className="text-[19px] font-bold">{level.name}</span>
                      </span>
                      {on && <Badge tone="blue">Current</Badge>}
                    </span>
                    <span className="text-[15px] leading-[1.6] text-ink2">{level.about}</span>
                    <span className="text-[14px] text-mute">
                      Mastery at <strong className="text-ink">{LINES[level.id]}</strong> / 100
                    </span>
                  </label>
                );
              })}
            </div>
          </Section>

          <Section id="score" title="How your score is worked out" about="A weighted sum of four things Feynman listens for. Weights add up to 100%.">
            <div className={`${CARD} px-[22px] pb-[22px] pt-2`}>
              {PARTS.map((part) => {
                const value = settings.weights[part.id];
                const at = (value / MAX_WEIGHT) * 100;
                return (
                  <div key={part.id} className="flex flex-col gap-2 border-t border-line py-3.5 first:border-t-0">
                    <div className="flex justify-between gap-3">
                      <label htmlFor={`weight-${part.id}`} className="text-[16px] font-semibold">{part.name}</label>
                      <span className="font-mono text-[15px]">{value}%</span>
                    </div>
                    <span className="text-[14px] text-mute">{part.about}</span>
                    <div className="relative h-1.5 rounded-full bg-sand">
                      <div className="h-full rounded-full bg-blue" style={{ width: `${Math.min(100, at)}%` }} />
                      <input
                        id={`weight-${part.id}`}
                        type="range"
                        min={0}
                        max={MAX_WEIGHT}
                        value={value}
                        aria-valuetext={`${value}%`}
                        onChange={(event) => change({ weights: rebalance(settings.weights, part.id, +event.target.value) })}
                        className="peer absolute -inset-x-[11px] -top-2 m-0 h-[22px] w-[calc(100%+22px)] cursor-pointer opacity-0"
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-2 h-[22px] w-[22px] rounded-full border-2 border-blue bg-white shadow-soft peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue"
                        style={{ left: `calc(${Math.min(100, at)}% - 11px)` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </Section>

          <Section id="voice" title="Voice" about="Feynman talks first. You can always type instead.">
            <div className={`${CARD} px-[22px] pb-1.5 pt-[22px]`}>
              <div className="flex flex-wrap gap-3.5 pb-4">
                <Choice label="Voice" value={settings.voice} onChange={(v) => change({ voice: v as Voice })} options={VOICES.map((v) => [v.id, v.name])} />
                <Choice label="Speaking speed" value={String(settings.pace)} onChange={(v) => change({ pace: +v })} options={PACES.map((p) => [String(p), `${Number.isInteger(p) ? p.toFixed(1) : p}×`])} />
              </div>
              <Row title="Listen after Feynman speaks" about="Opens the mic by itself so you can answer straight away." on={settings.autoListen} onChange={(autoListen) => change({ autoListen })} />
              <Row title="Show captions" about="Every spoken line also appears in the conversation." on={settings.captions} onChange={(captions) => change({ captions })} />
            </div>
          </Section>

          <Section id="visuals" title="Visuals" about="Short animations that play in the side panel, in time with the voice.">
            <div className={`${CARD} px-[22px] py-1.5 [&>*:first-child]:border-t-0`}>
              <Row title="Show visual explanations" about="Off means voice and text only." on={settings.visuals} onChange={(visuals) => change({ visuals })} />
              <Row title="Follow my system’s reduce-motion setting" about="Shows the final frame of each visual instead of playing it." on={settings.followMotion} onChange={(followMotion) => change({ followMotion })} />
            </div>
          </Section>

          <KnowledgeFolder />
        </div>
      </main>
    </Page>
  );
}

function Section({ id, title, about, children }: { id: string; title: string; about: string; children: React.ReactNode }) {
  return (
    <section id={id} className="flex scroll-mt-6 flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-[22px]">{title}</h2>
        <p className="m-0 text-[15px] text-mute">{about}</p>
      </div>
      {children}
    </section>
  );
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: string[][]; onChange: (value: string) => void }) {
  return (
    <label className="flex flex-[1_1_200px] flex-col gap-1.5 text-[14px] font-semibold text-ink2">
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value)} className="h-12 rounded-xl border border-edge bg-sand px-3 text-[16px] font-normal text-ink">
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
}

function Row({ title, about, on, onChange }: { title: string; about: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-line py-4">
      <div className="flex min-w-0 flex-col">
        <span className="text-[16px] font-semibold">{title}</span>
        <span className="text-[14px] text-mute">{about}</span>
      </div>
      <Switch label={title} on={on} onChange={onChange} />
    </div>
  );
}

function KnowledgeFolder() {
  const [folder, setCurrent] = useState<Folder | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getFolder().then(setCurrent).catch((problem: Error) => setError(problem.message));
  }, []);

  const download = async () => {
    setError("");
    setExporting(true);
    try {
      const url = URL.createObjectURL(await getExport());
      Object.assign(document.createElement("a"), { href: url, download: "feynman-knowledge.zip" }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (problem) {
      setError((problem as Error).message);
    }
    setExporting(false);
  };

  const save = async () => {
    if (!draft?.trim()) return;
    setError("");
    try {
      const next = await setFolder(draft.trim());
      setCurrent(next);
      setDraft(null);
      setMessage(`New notes go to ${next.path}. Your old notes stay where they were.`);
    } catch (problem) {
      setError((problem as Error).message);
    }
  };

  return (
    <Section id="know" title="Knowledge folder" about="Every topic you master becomes a Markdown file, linked to related ones.">
      <div className={`${CARD} flex flex-col gap-3 p-5`}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
          className="flex flex-wrap items-center gap-3"
        >
          <span className="text-mute"><Icon name="folder" size={20} /></span>
          {draft === null ? (
            <span className="min-w-0 flex-1 truncate font-mono text-[15px]">{folder?.path ?? "…"}</span>
          ) : (
            <input
              autoFocus
              aria-label="Folder path"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => event.key === "Escape" && setDraft(null)}
              className="h-10 min-w-0 flex-1 rounded-xl border border-edge bg-bg px-3 font-mono text-[15px]"
            />
          )}
          {draft === null ? (
            <Button
              key="change"
              size="small"
              disabled={!folder?.editable}
              title={folder && !folder.editable ? "The folder can only be changed on the computer that runs Feynman" : undefined}
              onClick={() => {
                setMessage("");
                setDraft(folder?.path ?? "");
              }}
            >
              Change
            </Button>
          ) : (
            <Button key="save" size="small" kind="primary" type="submit">Save</Button>
          )}
          <button type="button" disabled={exporting} onClick={download} className="inline-flex h-10 items-center rounded-xl px-3.5 text-[15px] font-semibold text-blue-deep hover:bg-blue-tint disabled:opacity-60">
            {exporting ? "Exporting…" : "Export as .zip"}
          </button>
        </form>
        {message && <span role="status" className="text-[14px] text-mute">{message}</span>}
        {error && <Alert>{error}</Alert>}
      </div>
    </Section>
  );
}
