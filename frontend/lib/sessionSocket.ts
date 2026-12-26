/**
 * Temporary session WebSocket helper for VOICE_MOCK=1 and the contract messages.
 * Anish owns frontend/lib/voice/. This file stays outside that folder so the UI
 * can run now, and so the real mic/playback client can replace it later.
 */
import { wsBase } from "./api";
import type { AvatarState, Gap, Phase, Result, Stage, VoiceEvent } from "./contract";

export type TranscriptLine = { role: "learner" | "feynman"; text: string; final?: boolean };

export type SocketHandlers = {
  onReady?: (stage: Stage, phase: Phase | null) => void;
  onAvatar?: (state: AvatarState) => void;
  onTranscript?: (text: string, final: boolean) => void;
  onSpeech?: (turn: number, text: string, kind: string) => void;
  onJargon?: (phrase: string) => void;
  onGap?: (gap: Gap) => void;
  onStage?: (stage: Stage) => void;
  onResult?: (result: Result) => void;
  onError?: (message: string, retryable: boolean) => void;
};

const OUT_RATE = 24000;

export class SessionSocket {
  private ws: WebSocket | null = null;
  private handlers: SocketHandlers;
  private sessionId: string;
  private turn = 0;
  private speaking = false;
  private dropping = false;
  private playCtx: AudioContext | null = null;
  private playTime = 0;
  private queued = 0;
  private mic: MediaStream | null = null;
  private capture: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sendingMic = false;

  constructor(sessionId: string, handlers: SocketHandlers) {
    this.sessionId = sessionId;
    this.handlers = handlers;
  }

  connect(): void {
    this.close();
    const ws = new WebSocket(`${wsBase()}/api/sessions/${this.sessionId}/voice`);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onmessage = (event) => {
      if (typeof event.data !== "string") {
        if (!this.dropping) this.enqueueAudio(event.data as ArrayBuffer);
        return;
      }
      const payload = JSON.parse(event.data) as VoiceEvent;
      this.handle(payload);
    };
    ws.onerror = () => this.handlers.onError?.("The voice socket failed.", true);
  }

  start(phase: Phase): void {
    this.send({ type: "start", phase });
    void this.openMic();
  }

  done(): void {
    this.send({ type: "done" });
  }

  interrupt(): void {
    if (!this.turn) return;
    this.dropping = true;
    this.stopPlayback();
    this.send({ type: "interrupt", turn: this.turn });
  }

  skip(): void {
    this.send({ type: "skip" });
  }

  retry(): void {
    this.send({ type: "retry" });
  }

  end(): void {
    this.send({ type: "end" });
  }

  close(): void {
    this.stopMic();
    this.stopPlayback();
    this.ws?.close();
    this.ws = null;
  }

  private send(payload: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload));
  }

  private handle(event: VoiceEvent): void {
    switch (event.type) {
      case "ready":
        this.handlers.onReady?.(event.stage, event.phase);
        break;
      case "avatar":
        this.handlers.onAvatar?.(event.state);
        if (event.state === "listening") this.sendingMic = true;
        if (event.state !== "listening") this.sendingMic = false;
        break;
      case "transcript":
        this.handlers.onTranscript?.(event.text, event.final);
        break;
      case "speech.start":
        this.turn = event.turn;
        this.speaking = true;
        this.dropping = false;
        this.sendingMic = false;
        this.playTime = 0;
        break;
      case "speech.text":
        this.handlers.onSpeech?.(event.turn, event.text, "speech");
        break;
      case "speech.end":
        this.speaking = false;
        if (event.interrupted) {
          this.dropping = false;
          this.send({ type: "playback.done", turn: event.turn });
        } else {
          void this.finishPlayback(event.turn);
        }
        break;
      case "jargon":
        this.handlers.onJargon?.(event.phrase);
        break;
      case "gap":
        this.handlers.onGap?.(event.gap);
        break;
      case "stage":
        this.handlers.onStage?.(event.stage);
        break;
      case "result":
        this.handlers.onResult?.(event.result);
        break;
      case "error":
        this.handlers.onError?.(event.message, event.retryable);
        break;
    }
  }

  private enqueueAudio(buffer: ArrayBuffer): void {
    const ctx = this.ensurePlay();
    const pcm = new Int16Array(buffer);
    const audio = ctx.createBuffer(1, pcm.length, OUT_RATE);
    const channel = audio.getChannelData(0);
    for (let i = 0; i < pcm.length; i += 1) channel[i] = pcm[i] / 32768;
    const source = ctx.createBufferSource();
    source.buffer = audio;
    source.connect(ctx.destination);
    const startAt = Math.max(ctx.currentTime + 0.02, this.playTime || ctx.currentTime + 0.02);
    source.start(startAt);
    this.playTime = startAt + audio.duration;
    this.queued += 1;
    source.onended = () => {
      this.queued = Math.max(0, this.queued - 1);
    };
  }

  private async finishPlayback(turn: number): Promise<void> {
    const ctx = this.playCtx;
    const waitMs = ctx ? Math.max(0, (this.playTime - ctx.currentTime) * 1000) + 40 : 0;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    this.send({ type: "playback.done", turn });
  }

  private ensurePlay(): AudioContext {
    if (!this.playCtx) this.playCtx = new AudioContext({ sampleRate: OUT_RATE });
    if (this.playCtx.state === "suspended") void this.playCtx.resume();
    return this.playCtx;
  }

  private stopPlayback(): void {
    this.playCtx?.close().catch(() => undefined);
    this.playCtx = null;
    this.playTime = 0;
    this.queued = 0;
  }

  private async openMic(): Promise<void> {
    if (this.mic || typeof navigator === "undefined" || !navigator.mediaDevices) return;
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      this.capture = new AudioContext();
      const source = this.capture.createMediaStreamSource(this.mic);
      this.processor = this.capture.createScriptProcessor(4096, 1, 1);
      this.processor.onaudioprocess = (event) => {
        if (!this.sendingMic || this.speaking || this.ws?.readyState !== WebSocket.OPEN) return;
        const input = event.inputBuffer.getChannelData(0);
        const pcm = downsample(input, this.capture?.sampleRate || 48000, 16000);
        this.ws.send(pcm.buffer);
      };
      source.connect(this.processor);
      this.processor.connect(this.capture.destination);
    } catch {
      // Mock mode still runs without a microphone.
    }
  }

  private stopMic(): void {
    this.processor?.disconnect();
    this.capture?.close().catch(() => undefined);
    this.mic?.getTracks().forEach((track) => track.stop());
    this.processor = null;
    this.capture = null;
    this.mic = null;
  }
}

function downsample(input: Float32Array, fromRate: number, toRate: number): Int16Array {
  const ratio = fromRate / toRate;
  const length = Math.floor(input.length / ratio);
  const out = new Int16Array(length);
  for (let i = 0; i < length; i += 1) {
    const sample = input[Math.floor(i * ratio)] || 0;
    out[i] = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
  }
  return out;
}
