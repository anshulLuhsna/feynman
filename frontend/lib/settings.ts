// What the Settings page saves. It stays in this browser, and new sessions send the scoring and voice part.

import type { Part, SessionSettings, Strictness, Voice, Weights } from "./contract";

export type Settings = SessionSettings & {
  autoListen: boolean;
  captions: boolean;
  visuals: boolean;
  followMotion: boolean;
};

export const LINES: Record<Strictness, number> = { low: 70, medium: 80, hard: 90 };
export const PARTS: { id: Part; name: string; about: string }[] = [
  { id: "accuracy", name: "Accuracy", about: "Is what you said true?" },
  {
    id: "plain",
    name: "Plain language",
    about: "Could a 12-year-old follow it? Jargon counts against you until you explain it.",
  },
  { id: "completeness", name: "Completeness", about: "Did you cover the parts that matter?" },
  { id: "followups", name: "Follow-ups", about: "Can you handle “why?” and “what if?”" },
];
export const VOICES: { id: Voice; name: string }[] = [
  { id: "calm", name: "Calm · English (India)" },
  { id: "warm", name: "Warm · English (India)" },
  { id: "bright", name: "Bright · English (India)" },
  { id: "steady", name: "Steady · English (India)" },
];
export const PACES = [0.8, 0.9, 1, 1.1, 1.25, 1.5];
export const MAX_WEIGHT = 50;

export const DEFAULTS: Settings = {
  strictness: "medium",
  weights: { accuracy: 35, plain: 25, completeness: 25, followups: 15 },
  voice: "calm",
  pace: 1,
  autoListen: true,
  captions: true,
  visuals: true,
  followMotion: true,
};

const KEY = "feynman.settings";

/** Move one weight, and share the difference between the others so that they still add up to 100. */
export function rebalance(weights: Weights, part: Part, value: number): Weights {
  const next = { ...weights, [part]: Math.min(MAX_WEIGHT, Math.max(0, Math.round(value))) };
  const others = PARTS.map((p) => p.id).filter((id) => id !== part);
  let left = 100 - PARTS.reduce((sum, p) => sum + next[p.id], 0);
  while (left) {
    const step = Math.sign(left);
    const open = others.filter((id) => (step > 0 ? next[id] < MAX_WEIGHT : next[id] > 0));
    if (!open.length) break;
    // Keep the others in proportion: give to, or take from, whichever has drifted the most.
    const drift = (id: Part) => (next[id] - weights[id]) * step;
    open.sort((a, b) => drift(a) - drift(b) || (weights[b] - weights[a]) * -step);
    next[open[0]] += step;
    left -= step;
  }
  return next;
}

/** Read what was saved, and ignore anything that is not valid any more. */
export function parseSettings(raw: string | null): Settings {
  let saved: Partial<Settings> = {};
  try {
    saved = JSON.parse(raw || "{}") || {};
  } catch {
    // keep the defaults
  }
  const weights = PARTS.map((p) => saved.weights?.[p.id]);
  const flag = (key: "autoListen" | "captions" | "visuals" | "followMotion") =>
    typeof saved[key] === "boolean" ? (saved[key] as boolean) : DEFAULTS[key];
  return {
    strictness: saved.strictness && saved.strictness in LINES ? saved.strictness : DEFAULTS.strictness,
    weights:
      weights.every((w) => Number.isInteger(w) && w! >= 0 && w! <= 100) && weights.reduce((a, b) => a! + b!, 0) === 100
        ? (saved.weights as Weights)
        : DEFAULTS.weights,
    voice: VOICES.find((v) => v.id === saved.voice)?.id ?? DEFAULTS.voice,
    pace: PACES.find((p) => p === saved.pace) ?? DEFAULTS.pace,
    autoListen: flag("autoListen"),
    captions: flag("captions"),
    visuals: flag("visuals"),
    followMotion: flag("followMotion"),
  };
}

export function loadSettings(): Settings {
  try {
    return parseSettings(localStorage.getItem(KEY));
  } catch {
    return DEFAULTS; // storage is blocked
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // storage is blocked, so the choice lasts until the page closes
  }
}

export function forSession({ strictness, weights, voice, pace }: Settings): SessionSettings {
  return { strictness, weights, voice, pace };
}

/** True if animations should not play. */
export function prefersStill(settings: Settings): boolean {
  return settings.followMotion && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
