import type { Session } from "./contract";
import { loadStoredNotes } from "./vaultStore";
import { loadToken, saveToken } from "./sessionToken";
import type { ServerEvent, StartPhase } from "./voice/types";

export type { StartPhase };

type VoiceOptions = {
  sessionId: string;
  onEvent: (event: ServerEvent) => void;
  onSpeaking?: (speaking: boolean) => void;
  onLevel?: (level: number) => void;
  onStatus?: (status: "connecting" | "open" | "reconnecting" | "closed") => void;
  onSession?: (session: Session) => void;
};

type TurnResponse = {
  session: Session;
  token: string;
  events: ServerEvent[];
  speeches: { turn: number; kind: string; text: string; audio_wav_base64: string | null }[];
  error?: { message: string };
};

const SILENCE_MS: Record<string, number> = { pretest: 1200, recall: 2200, probe: 1200, repair: 1200 };

function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

function downsample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const length = Math.floor(input.length / ratio);
  const output = new Float32Array(length);
  for (let i = 0; i < length; i++) output[i] = input[Math.floor(i * ratio)] || 0;
  return output;
}

export class HttpVoiceClient {
  private options: VoiceOptions;
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private chunks: Float32Array[] = [];
  private recording = false;
  private speaking = false;
  private closed = false;
  private phase: StartPhase | "probe" | null = null;
  private heardSpeech = false;
  private silentMs = 0;
  private audioEl: HTMLAudioElement | null = null;
  private playDone: (() => void) | null = null;

  constructor(options: VoiceOptions) {
    this.options = options;
  }

  async open(): Promise<void> {
    if (!globalThis.navigator?.mediaDevices?.getUserMedia) {
      throw new Error("The microphone needs HTTPS or localhost.");
    }
    this.closed = false;
    this.options.onStatus?.("connecting");
    this.context = new AudioContext();
    await this.context.resume();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.source = this.context.createMediaStreamSource(this.stream);
    this.processor = this.context.createScriptProcessor(4096, 1, 1);
    this.processor.onaudioprocess = (event) => this.onAudio(event.inputBuffer.getChannelData(0), event.inputBuffer.sampleRate);
    this.source.connect(this.processor);
    this.processor.connect(this.context.destination);
    this.options.onStatus?.("open");
    this.options.onEvent({ type: "ready", stage: "pretest", phase: "pretest" });
  }

  start(phase: StartPhase): void {
    this.phase = phase;
    void this.prompt("start", phase);
  }

  done(): void {
    if (this.recording) void this.finishTurn();
  }

  interrupt(): void {
    this.stopPlayback();
  }

  retry(): void {
    void this.prompt("retry");
  }

  skip(): void {
    this.stopPlayback();
    this.stopRecording();
    void this.prompt("skip");
  }

  end(): void {
    this.stopPlayback();
    this.stopRecording();
    void this.prompt("end");
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopPlayback();
    this.stopRecording();
    this.processor?.disconnect();
    this.source?.disconnect();
    this.stream?.getTracks().forEach((track) => track.stop());
    void this.context?.close().catch(() => undefined);
    this.options.onStatus?.("closed");
  }

  private onAudio(input: Float32Array, sampleRate: number) {
    if (!this.recording || this.speaking || this.closed) return;
    const copy = new Float32Array(input.length);
    copy.set(input);
    this.chunks.push(copy);
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
    const level = Math.min(1, Math.sqrt(sum / input.length) * 8);
    this.options.onLevel?.(level);
    const frameMs = (input.length / sampleRate) * 1000;
    if (level > 0.08) {
      this.heardSpeech = true;
      this.silentMs = 0;
    } else if (this.heardSpeech) {
      this.silentMs += frameMs;
      const wait = SILENCE_MS[this.phase || "probe"] || 1200;
      if (this.silentMs >= wait) void this.finishTurn();
    }
  }

  private async prompt(action: "start" | "skip" | "end" | "retry", phase?: StartPhase) {
    try {
      const response = await this.postTurn({ action, phase });
      await this.handleTurn(response);
    } catch (error) {
      this.options.onEvent({
        type: "error",
        code: "voice_failed",
        message: error instanceof Error ? error.message : "The voice turn failed.",
        retryable: true,
      });
    }
  }

  private async finishTurn() {
    if (!this.recording) return;
    const wav = this.collectWav();
    this.stopRecording();
    this.options.onEvent({ type: "avatar", state: "thinking" });
    try {
      const response = await this.postTurn({ action: "heard", audio: wav });
      await this.handleTurn(response);
    } catch (error) {
      this.options.onEvent({
        type: "error",
        code: "voice_failed",
        message: error instanceof Error ? error.message : "The voice turn failed.",
        retryable: true,
      });
    }
  }

  private collectWav(): Blob {
    const rate = this.context?.sampleRate || 48000;
    const total = this.chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const joined = new Float32Array(total);
    let offset = 0;
    for (const chunk of this.chunks) {
      joined.set(chunk, offset);
      offset += chunk.length;
    }
    this.chunks = [];
    return encodeWav(downsample(joined, rate, 16000), 16000);
  }

  private async postTurn(input: { action: string; phase?: string; audio?: Blob }): Promise<TurnResponse> {
    const token = loadToken(this.options.sessionId);
    if (!token) throw new Error("That session does not exist. Start again.");
    const form = new FormData();
    form.set("token", token);
    form.set("id", this.options.sessionId);
    form.set("action", input.action);
    if (input.phase) form.set("phase", input.phase);
    if (input.audio) form.set("audio", input.audio, "turn.wav");
    form.set("notes", JSON.stringify(loadStoredNotes()));
    const response = await fetch("/api/voice/turn/", { method: "POST", body: form });
    const data = (await response.json()) as TurnResponse;
    if (!response.ok) throw new Error(data.error?.message || "The voice turn failed.");
    if (data.token) saveToken(this.options.sessionId, data.token);
    if (data.session) this.options.onSession?.(data.session);
    return data;
  }

  private async handleTurn(data: TurnResponse) {
    for (const event of data.events || []) this.options.onEvent(event);
    for (const speech of data.speeches || []) {
      if (speech.audio_wav_base64) await this.play(speech.audio_wav_base64);
    }
    const stage = data.session?.stage;
    if (stage === "pretest" || stage === "grill" || stage === "repair") {
      if (data.session && (data.events || []).some((event) => event.type === "stage")) return;
      const stillTalking = (data.speeches || []).length > 0 || (data.events || []).some((event) => event.type === "speech.text");
      if (stillTalking || data.session?.stage === stage) this.beginListen();
    }
  }

  private beginListen() {
    if (this.closed) return;
    this.chunks = [];
    this.heardSpeech = false;
    this.silentMs = 0;
    this.recording = true;
    this.options.onEvent({ type: "avatar", state: "listening" });
  }

  private stopRecording() {
    this.recording = false;
    this.chunks = [];
    this.options.onLevel?.(0);
  }

  private play(base64: string): Promise<void> {
    this.stopPlayback();
    this.speaking = true;
    this.options.onSpeaking?.(true);
    return new Promise((resolve) => {
      const audio = new Audio(`data:audio/wav;base64,${base64}`);
      this.audioEl = audio;
      this.playDone = () => {
        this.speaking = false;
        this.options.onSpeaking?.(false);
        resolve();
      };
      audio.onended = () => this.playDone?.();
      audio.onerror = () => this.playDone?.();
      void audio.play().catch(() => this.playDone?.());
    });
  }

  private stopPlayback() {
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl = null;
    }
    if (this.playDone) {
      const done = this.playDone;
      this.playDone = null;
      done();
    } else {
      this.speaking = false;
      this.options.onSpeaking?.(false);
    }
  }
}
