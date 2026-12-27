"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useSlow } from "@/components/ui/Trouble";
import { apiBase, getSession, getSpeech, retrySession } from "@/lib/api";
import type { Session } from "@/lib/contract";
import { problemOf, type Problem } from "@/lib/problem";
import type { Settings } from "@/lib/settings";
import { MicError, VoiceClient, type ServerEvent, type StartPhase, type VoiceStatus } from "@/lib/voice";
import { EMPTY, reduce, type Said } from "./state";

const LATE = 55_000; // the server says so itself after 45 seconds, unless it is gone
const PHASES: Partial<Record<Session["stage"], StartPhase>> = { pretest: "pretest", grill: "recall", repair: "repair" };

/** Everything the session screens need: the session, the conversation, and what the buttons do. */
export function useVoiceSession(id: string, settings: Settings) {
  const [state, dispatch] = useReducer(reduce, EMPTY);
  const [session, setSession] = useState<Session | null>(null);
  const [missing, setMissing] = useState("");
  const [unread, setUnread] = useState<Problem | null>(null); // the session itself does not load
  const [hidden, setHidden] = useState<Problem | null>(null); // the pop-up that was dismissed
  const [status, setStatus] = useState<VoiceStatus | "off">("off");
  const [speaking, setSpeaking] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [blocked, setBlocked] = useState("");
  const [typing, setTyping] = useState(false);
  const [level, setLevel] = useState(0);
  const [replaying, setReplaying] = useState<number | null>(null);
  const voice = useRef<VoiceClient | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const held = useRef(false); // we closed the mic ourselves, and will open it again
  // Voice callbacks outlive a render, so they read the newest values from here.
  const now = useRef({ settings, session, micOn, typing, blocked, speaking });
  now.current = { settings, session, micOn, typing, blocked, speaking };
  const statusNow = useRef(status);
  statusNow.current = status;

  // ---------- microphone ----------

  const listen = useCallback(async (on: boolean) => {
    if (!voice.current) return;
    if (!on) dispatch({ type: "quiet" });
    try {
      await voice.current.setMic(on);
      if (on) setBlocked("");
    } catch (error) {
      setBlocked((error as Error).message);
    }
  }, []);

  /** Close the mic while some other sound plays, so that it does not hear itself. */
  const hold = useCallback((on: boolean) => {
    if (on && now.current.micOn) {
      held.current = true;
      void listen(false);
    } else if (!on && held.current) {
      held.current = false;
      if (!now.current.typing) void listen(true);
    }
  }, [listen]);

  const stopReplay = useCallback(() => {
    player.current?.pause();
    setReplaying(null);
    hold(false);
  }, [hold]);

  // ---------- connection ----------

  const refresh = useCallback(async () => {
    const found = await getSession(id);
    setSession(found);
    dispatch({ type: "session", session: found });
    return found;
  }, [id]);

  const onEvent = useCallback((event: ServerEvent) => {
    if (event.type === "error" && event.code === "disconnected" && !navigator.onLine) return; // the banner says so
    const { settings: chosen, micOn: open, typing: byHand, blocked: noMic } = now.current;
    if (event.type === "visual") {
      if (!chosen.visuals) return voice.current?.visualDone();
      if (!now.current.session?.visual) {
        void refresh().then((s) => (s.visual ? dispatch(event) : voice.current?.visualDone())).catch(() => voice.current?.visualDone());
        return;
      }
    }
    if (event.type === "speech.start") {
      // Not when the answer looks finished: they may go on until Feynman speaks. "Go on" keeps it open too.
      if (!chosen.autoListen && open && event.kind !== "go_on") void voice.current?.setMic(false);
      player.current?.pause();
      setReplaying(null);
      held.current = false;
      // The server closes the mic after a long silence. A new question opens it again.
      if (chosen.autoListen && !open && !byHand && !noMic) void voice.current?.setMic(true).catch(() => {});
    }
    dispatch(event);
  }, [refresh]);

  const connect = useCallback(async () => {
    voice.current?.close();
    const client = new VoiceClient({
      sessionId: id,
      baseUrl: apiBase() || undefined,
      onEvent,
      onSpeaking: setSpeaking,
      onLevel: setLevel,
      onMic: setMicOn,
      onStatus: (next) => voice.current === client && setStatus(next),
    });
    voice.current = client;
    setStatus("connecting");
    dispatch({ type: "clear" });
    if (!now.current.settings.autoListen) await client.setMic(false);
    try {
      await client.open();
      setMicOn(now.current.settings.autoListen);
    } catch (error) {
      if (voice.current !== client) return;
      setMicOn(false);
      setBlocked(error instanceof MicError && error.problem === "denied"
        ? "Mic is blocked. Allow it in the browser, or type instead."
        : (error as Error).message);
      setTyping(true);
      await client.open(false).catch(() => dispatch({ type: "fail", problem: { code: "client", message: "Sound is not available in this browser.", retryable: false } }));
    }
  }, [id, onEvent]);

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    let misses = 0;
    const poll = async (first: boolean) => {
      try {
        const found = await refresh();
        misses = 0;
        if (gone) return;
        setUnread(null);
        const over = found.stage === "filed" || found.result?.final;
        // Sound needs a click on this page first. Coming from the start page, there was one.
        if (first && !over && navigator.userActivation?.hasBeenActive) void connect();
        if (found.stage !== "filed") timer = setTimeout(() => poll(false), 1500);
      } catch (error) {
        if (gone) return;
        const problem = problemOf(error);
        if (problem.code === "not_found") return setMissing(problem.message);
        // Keep asking. Say so at once if there is nothing to show yet, or when it goes on for long.
        if (++misses === (first ? 1 : 5)) setUnread(problem);
        timer = setTimeout(() => poll(first), Math.min(2000 * misses, 10000));
      }
    };
    void poll(true);
    return () => {
      gone = true;
      clearTimeout(timer);
      player.current?.pause();
      voice.current?.close();
      voice.current = null;
    };
  }, [refresh, connect]);

  const phase = PHASES[state.stage];
  const finished = !!state.result?.final;
  useEffect(() => {
    if (status === "open" && phase && !finished) voice.current?.start(phase);
  }, [status, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- trouble ----------

  useEffect(() => {
    // The old connection often does not notice that the network went away.
    const back = () => {
      if (!voice.current) return;
      if (statusNow.current === "closed") void connect();
      else voice.current.reconnect();
    };
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [connect]);

  const waiting = status === "open" && !!phase && !finished && !speaking && !state.error && !state.visual
    && (state.avatar === "thinking" || !state.messages.length);
  const step = `${state.avatar} ${state.messages.length}`;
  const [slow, hideSlow] = useSlow(waiting, step);
  const [late] = useSlow(waiting, step, LATE);
  useEffect(() => {
    if (late && navigator.onLine) {
      dispatch({ type: "fail", from: "late", problem: { code: "timeout", message: "Feynman took too long to answer.", retryable: true } });
    }
  }, [late]);
  const [lost] = useSlow(status === "reconnecting", null, 1200); // most breaks are over before anyone sees them

  const problem = state.error ?? unread;

  const retry = () => {
    const { error } = state;
    setUnread(null);
    dispatch({ type: "clear" });
    if (error?.from === "session") {
      retrySession(id).then(setSession, (failed) => dispatch({ type: "fail", from: "session", problem: problemOf(failed) }));
    } else if (error?.from === "late") voice.current?.reconnect();
    else if (error?.from === "voice") {
      if (status === "open") voice.current?.retry();
      else void connect();
    }
  };

  // ---------- buttons ----------

  const listening = state.avatar === "listening" && !speaking && !!phase;
  // After a voice failure the server also takes a typed answer.
  const canType = listening || (state.voiceDown && state.error?.from === "voice");

  const tapMic = () => {
    if (status === "off" || status === "closed") return void connect();
    if (replaying !== null) return stopReplay();
    if (typing) setTyping(false);
    if (state.voiceDown && state.error?.from === "voice") {
      if (!micOn) void listen(true);
      return retry();
    }
    if (speaking) voice.current?.interrupt();
    if (!micOn) return void listen(true);
    if (listening) voice.current?.done();
  };

  const toggleTyping = () => {
    if (status === "off" || status === "closed") void connect();
    setTyping(!typing);
    void listen(typing);
  };

  const answer = (reply: { text?: string; choices?: number[] }) => {
    if (replaying !== null) stopReplay();
    dispatch({ type: "quiet" });
    voice.current?.answer(reply);
  };

  const replay = async (message: Said) => {
    if (replaying === message.key) return stopReplay();
    if (speaking) return;
    hold(true);
    setReplaying(message.key);
    const audio = (player.current ??= new Audio());
    try {
      const sound = (message.turn && voice.current?.recording(message.turn)) || (await getSpeech(message.text, now.current.settings.voice));
      const url = URL.createObjectURL(sound);
      audio.src = url;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        stopReplay();
      };
      await audio.play();
    } catch (error) {
      stopReplay();
      if ((error as Error).name !== "AbortError") dispatch({ type: "fail", problem: problemOf(error) });
    }
  };

  return {
    state, session, missing, lost, slow: slow && !lost, hideSlow, canType, retry,
    problem, popup: problem === hidden ? null : problem, dismiss: () => setHidden(problem),
    status, speaking, listening, micOn, blocked, typing, level, replaying,
    dispatch, refresh, connect, hold, tapMic, toggleTyping, answer, replay,
    skip: () => voice.current?.skip(),
    end: () => voice.current?.end(),
    visualDone: () => voice.current?.visualDone(),
    speak: () => {
      setTyping(false);
      void listen(true);
    },
  };
}
export type VoiceSession = ReturnType<typeof useVoiceSession>;
