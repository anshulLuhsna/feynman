"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSpeech } from "./api";
import type { Voice } from "./contract";
import { problemOf, type Problem } from "./problem";

const WORDS_PER_SECOND = 2.6; // only until the real length is known
const guess = (text: string) => Math.max(1, text.split(/\s+/).length / WORDS_PER_SECOND);

/**
 * Reads a list of passages aloud, one after the other. Shared by the study doc, notes and visuals.
 * `index` is the passage being read, and `time` and `total` run over all of them.
 */
export function useNarration(passages: string[], voice: Voice, onDone?: () => void) {
  const key = passages.join("\u0000");
  const list = useMemo(() => passages, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const [lengths, setLengths] = useState<Record<number, number>>({});
  const [index, setIndex] = useState(0);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [rate, setRate] = useState(1);
  const [error, setError] = useState<Problem | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const clips = useRef(new Map<number, Promise<string>>());
  const run = useRef(0); // a newer play() or stop() makes older ones give up
  const live = useRef({ rate, onDone });
  live.current = { rate, onDone };

  const clip = useCallback((i: number) => {
    let found = clips.current.get(i);
    if (!found) {
      found = getSpeech(list[i], voice).then((blob) => URL.createObjectURL(blob));
      found.catch(() => clips.current.delete(i)); // so that a retry asks again
      clips.current.set(i, found);
    }
    return found;
  }, [list, voice]);

  const halt = useCallback(() => {
    run.current += 1;
    audio.current?.pause();
    setPlaying(false);
  }, []);

  const play = useCallback(async (from: number, offset = 0) => {
    const mine = ++run.current;
    const player = (audio.current ??= new Audio());
    player.pause();
    setPlaying(true);
    setStarted(true);
    setError(null);
    try {
      for (let i = from; i < list.length; i++) {
        setIndex(i);
        setAt(i === from ? offset : 0);
        const url = await clip(i);
        if (mine !== run.current) return;
        if (i + 1 < list.length) void clip(i + 1).catch(() => {});
        player.src = url;
        await new Promise<void>((resolve, reject) => {
          player.onloadedmetadata = () => {
            setLengths((old) => ({ ...old, [i]: player.duration }));
            if (i === from && offset) player.currentTime = Math.min(offset, player.duration);
          };
          player.ontimeupdate = () => mine === run.current && setAt(player.currentTime);
          player.onended = () => resolve();
          player.onerror = () => reject(new Error("The sound could not be played."));
          player.playbackRate = live.current.rate;
          player.play().then(() => (player.playbackRate = live.current.rate), reject);
        });
        if (mine !== run.current) return;
      }
      setPlaying(false);
      live.current.onDone?.();
    } catch (problem) {
      if (mine !== run.current) return;
      setPlaying(false);
      const refused = (problem as Error).name === "NotAllowedError"; // the browser wants a click first
      setError(refused ? { code: "client", message: "Press play to hear it.", retryable: false } : problemOf(problem));
    }
  }, [clip, list]);

  useEffect(() => {
    setIndex(0);
    setAt(0);
    setLengths({});
    setStarted(false);
    const kept = clips.current;
    return () => {
      halt();
      kept.forEach((url) => url.then(URL.revokeObjectURL, () => {}));
      kept.clear();
    };
  }, [list, voice, halt]);

  const sizes = list.map((text, i) => lengths[i] ?? guess(text));
  const starts = sizes.map((_, i) => sizes.slice(0, i).reduce((a, b) => a + b, 0));
  const total = sizes.reduce((a, b) => a + b, 0);
  const time = Math.min(total, (starts[index] ?? 0) + at);

  return {
    index, playing, started, rate, error, forget: () => setError(null), time, total, starts, play, stop: halt,
    toggle: () => {
      if (playing) halt();
      else if (time >= total - 0.3) void play(0);
      else void play(index, at);
    },
    /** Jump to a moment in the whole reading. */
    seek: (to: number) => {
      const i = Math.max(0, starts.findLastIndex((start) => start <= to));
      const offset = Math.max(0, to - starts[i]);
      if (playing) void play(i, offset);
      else {
        setIndex(i);
        setAt(offset);
      }
    },
    changeRate: (next: number) => {
      setRate(next);
      if (audio.current) audio.current.playbackRate = next;
    },
  };
}
export type Narration = ReturnType<typeof useNarration>;
