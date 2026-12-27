"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Badge, CARD, IconButton } from "@/components/ui";
import { Picture } from "@/components/ui/Picture";
import { Seek } from "@/components/ui/Seek";
import type { Visual, Voice } from "@/lib/contract";
import { clock } from "@/lib/text";
import { useNarration } from "@/lib/useNarration";

/** The visual, its caption and its voice move together. */
export function VisualPanel({ visual: latest, voice, still, onPlaying, onDone, onClose }: {
  visual: Visual;
  voice: Voice;
  still: boolean;
  onPlaying: (playing: boolean) => void;
  onDone: () => void;
  onClose: () => void;
}) {
  const [visual] = useState(latest); // polling brings equal copies, which must not restart it
  const passages = useMemo(() => visual.scenes.map((s) => `${s.before} ${s.key} ${s.after}`.trim()), [visual]);
  const read = useNarration(passages, voice, onDone);
  const scene = visual.scenes[read.index];
  const calls = useRef({ onPlaying, onDone });
  calls.current = { onPlaying, onDone };

  useEffect(() => {
    void read.play(0);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    calls.current.onPlaying(read.playing);
    return () => calls.current.onPlaying(false);
  }, [read.playing]);
  useEffect(() => {
    if (read.error) calls.current.onDone(); // no voice, so do not keep the learner waiting
  }, [read.error]);

  return (
    <aside aria-label="Visual explanation" className={`${CARD} flex flex-col gap-4 p-5`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <span className="text-[13px] font-semibold text-mute">Visual · in sync with voice</span>
          <span className="text-[17px] font-bold">{visual.title}</span>
        </div>
        <IconButton icon="close" label="Close visual" onClick={onClose} />
      </div>
      <div className="rounded-xl bg-sand px-3 pb-3 pt-5">
        <Picture visual={visual} scene={still ? visual.scenes.length - 1 : read.index} />
      </div>
      <p className="m-0 min-h-[54px] text-[17px] leading-[1.6] text-ink2">
        {scene.before && <span>{scene.before} </span>}
        <span className="rounded-[4px] bg-blue-tint px-[3px] font-semibold text-blue-deep">{scene.key}</span>
        {scene.after && <span className="text-mute"> {scene.after}</span>}
      </p>
      <div className="flex items-center gap-3">
        <IconButton icon={read.playing ? "pause" : "play"} label={read.playing ? "Pause voice and visual" : "Play voice and visual"} onClick={read.toggle} />
        <Seek time={read.time} total={read.total} onSeek={read.seek} track="bg-line" marks={read.starts.slice(1)} />
        <span className="font-mono text-[13px] text-mute">{clock(read.time)} / {clock(read.total)}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Badge>Scene {read.index + 1} of {visual.scenes.length}</Badge>
        <Badge icon="replay" onClick={() => read.play(0)}>Replays with the voice</Badge>
      </div>
      {read.error && <Alert>{read.error.message}</Alert>}
    </aside>
  );
}
