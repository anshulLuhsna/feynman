// Browser side of the voice WebSocket: microphone, playback and turn handling.
// See README.md in this folder for how to use it, and docs/CONTRACT.md section 4 for the protocol.

import type { ServerEvent, StartPhase, VoiceOptions, VoiceStatus } from "./types";

export type * from "./types";

const PLAYBACK_RATE = 24000;
const RECONNECT_DELAYS = [300, 1000, 2000, 4000, 8000];
// Closed on purpose by the server: not available, unknown session, or opened in another tab.
const FINAL_CLOSE_CODES = [1000, 4001, 4004, 4009];
// The host limits how long a connection can last, so the server asks for a new one now and then.
const MOVED = 4010;

/**
 * Runs in the audio thread. Resamples the mic to 16 kHz and posts 100 ms PCM frames.
 * Kept as a string so that it needs no bundler setup or extra file.
 */
export const MIC_WORKLET = `
const OUT_RATE = 16000, FRAME = 1600, HALF = 16;
class MicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / OUT_RATE;
    // Cut everything above 90% of the lower Nyquist limit, or it would alias into speech.
    this.cutoff = 0.9 * Math.min(1, OUT_RATE / sampleRate);
    this.reach = Math.ceil(HALF * Math.max(1, this.step));
    this.port.onmessage = () => this.reset();
    this.reset();
  }
  reset() {
    this.input = new Float32Array(this.reach);
    this.pos = this.reach;
    this.frame = new Int16Array(FRAME);
    this.filled = 0;
    this.energy = 0;
  }
  sample(pos) {
    const mid = Math.floor(pos);
    let sum = 0, weight = 0;
    for (let i = mid - this.reach + 1; i <= mid + this.reach; i++) {
      const x = i - pos, a = Math.PI * x * this.cutoff;
      const w = (a === 0 ? 1 : Math.sin(a) / a) * (0.5 + 0.5 * Math.cos(Math.PI * x / this.reach));
      sum += this.input[i] * w;
      weight += w;
    }
    return sum / weight;
  }
  process(inputs) {
    const channels = inputs[0];
    if (!channels || !channels.length) return true;
    const n = channels[0].length, joined = new Float32Array(this.input.length + n);
    joined.set(this.input);
    for (const c of channels) for (let i = 0; i < n; i++) joined[this.input.length + i] += c[i] / channels.length;
    this.input = joined;
    while (this.pos + this.reach + 1 < this.input.length) {
      const v = Math.max(-1, Math.min(1, this.sample(this.pos)));
      this.frame[this.filled++] = Math.round(v * 32767);
      this.energy += v * v;
      this.pos += this.step;
      if (this.filled === FRAME) {
        this.port.postMessage({ pcm: this.frame.buffer, level: Math.sqrt(this.energy / FRAME) }, [this.frame.buffer]);
        this.frame = new Int16Array(FRAME);
        this.filled = 0;
        this.energy = 0;
      }
    }
    const used = Math.floor(this.pos) - this.reach;
    if (used > 0) { this.input = this.input.slice(used); this.pos -= used; }
    return true;
  }
}
registerProcessor("feynman-mic", MicProcessor);
`;

export type MicProblem = "insecure" | "denied" | "missing" | "busy";

export class MicError extends Error {
  problem: MicProblem;
  constructor(problem: MicProblem, message: string) {
    super(message);
    this.name = "MicError";
    this.problem = problem;
  }
}

function micError(error: unknown): MicError {
  if (error instanceof MicError) return error;
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") {
    return new MicError("denied", "Microphone access is blocked. Allow it in your browser, then try again.");
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return new MicError("missing", "No microphone was found. Connect one, then try again.");
  }
  return new MicError("busy", "The microphone could not be opened. Close other apps that use it, then try again.");
}

/** Plays 24 kHz PCM chunks back to back. */
export class Player {
  private context: AudioContext;
  private sources = new Set<AudioBufferSourceNode>();
  private nextTime = 0;
  private oddByte: number | null = null;
  private onEmpty: () => void;

  constructor(context: AudioContext, onEmpty: () => void) {
    this.context = context;
    this.onEmpty = onEmpty;
  }

  get playing(): boolean {
    return this.sources.size > 0;
  }

  push(data: ArrayBuffer): void {
    // A chunk can end in the middle of a sample. Keep that byte for the next one.
    let bytes = new Uint8Array(data);
    if (this.oddByte !== null) {
      const joined = new Uint8Array(bytes.length + 1);
      joined[0] = this.oddByte;
      joined.set(bytes, 1);
      bytes = joined;
      this.oddByte = null;
    }
    if (bytes.length % 2) {
      this.oddByte = bytes[bytes.length - 1];
      bytes = bytes.subarray(0, -1);
    }
    if (!bytes.length) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const buffer = this.context.createBuffer(1, bytes.length / 2, PLAYBACK_RATE);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;

    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);
    source.onended = () => {
      this.sources.delete(source);
      if (!this.sources.size) this.onEmpty();
    };
    // Leave a small lead when starting or after a stall, so that late chunks do not click.
    if (this.nextTime < this.context.currentTime + 0.01) this.nextTime = this.context.currentTime + 0.06;
    source.start(this.nextTime);
    this.nextTime += buffer.duration;
    this.sources.add(source);
  }

  stop(): void {
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
    }
    this.sources.clear();
    this.nextTime = 0;
    this.oddByte = null;
  }
}

export function canRecord(): boolean {
  return !!globalThis.navigator?.mediaDevices?.getUserMedia;
}

/** The microphone as 100 ms frames of 16 kHz PCM. */
export class Recorder {
  private stream: MediaStream;
  private context: AudioContext;
  private node: AudioWorkletNode;

  private constructor(stream: MediaStream, context: AudioContext, node: AudioWorkletNode) {
    this.stream = stream;
    this.context = context;
    this.node = node;
  }

  /** Throws MicError. Call it from a click or tap. */
  static async open(onFrame: (pcm: ArrayBuffer, level: number) => void, onLost: () => void): Promise<Recorder> {
    if (!canRecord()) throw new MicError("insecure", "The microphone needs HTTPS or localhost.");
    const context = new AudioContext();
    let stream: MediaStream | null = null;
    try {
      const resumed = context.resume();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      await resumed;
      const url = URL.createObjectURL(new Blob([MIC_WORKLET], { type: "text/javascript" }));
      try {
        await context.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      void context.close().catch(() => {});
      throw micError(error);
    }
    const node = new AudioWorkletNode(context, "feynman-mic", { numberOfOutputs: 0 });
    node.port.onmessage = ({ data }) => onFrame(data.pcm, Math.min(1, data.level * 4));
    context.createMediaStreamSource(stream).connect(node);
    for (const track of stream.getTracks()) track.onended = onLost; // not called by our own stop()
    return new Recorder(stream, context, node);
  }

  enable(on: boolean): void {
    this.stream.getAudioTracks().forEach((track) => (track.enabled = on));
  }

  /** Drop what is still in the filter, such as the tail of Feynman's voice. */
  reset(): void {
    this.node.port.postMessage("reset");
  }

  close(): void {
    this.stream.getTracks().forEach((track) => track.stop());
    this.node.disconnect();
    void this.context.close().catch(() => {});
  }
}

function wav(chunks: ArrayBuffer[]): Blob {
  const size = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const head = new DataView(new ArrayBuffer(44));
  const text = (at: number, value: string) => [...value].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  head.setUint32(4, 36 + size, true);
  text(8, "WAVEfmt ");
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 1, true);
  head.setUint32(24, PLAYBACK_RATE, true);
  head.setUint32(28, PLAYBACK_RATE * 2, true);
  head.setUint16(32, 2, true);
  head.setUint16(34, 16, true);
  text(36, "data");
  head.setUint32(40, size, true);
  return new Blob([head, ...chunks], { type: "audio/wav" });
}

export class VoiceClient {
  private options: VoiceOptions;
  private socket: WebSocket | null = null;
  private recorder: Recorder | null = null;
  private playContext: AudioContext | null = null;
  private player: Player | null = null;

  private phase: StartPhase | null = null; // the phase in progress, if any
  private started = false; // whether this connection has been told about it
  private turn = 0;
  private speaking = false;
  private dropAudio = false;
  private speechEnded = false;
  private closed = false;
  private failures = 0;
  private micOn = true;
  private recordings = new Map<number, ArrayBuffer[]>(); // what Feynman said, for replay
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: VoiceOptions) {
    this.options = options;
  }

  /**
   * Ask for the microphone, then connect. Call it from a click or tap, or the
   * browser may block sound. Throws MicError if the microphone cannot be used:
   * call open(false) then, to go on by typing.
   */
  async open(withMic = true): Promise<void> {
    if (withMic && !canRecord()) throw new MicError("insecure", "The microphone needs HTTPS or localhost.");
    this.closed = false;
    try {
      // Made before the first await, while the browser still counts this as a tap.
      this.playContext = new AudioContext({ sampleRate: PLAYBACK_RATE });
      this.player = new Player(this.playContext, () => this.finishSpeech());
      const resumed = this.playContext.resume();
      if (withMic) await this.openMic();
      if (this.closed) return;
      await resumed;
    } catch (error) {
      if (this.closed) return; // close() was called while the prompt was open
      this.close();
      throw micError(error);
    }
    if (this.closed) return;
    this.micOn = withMic && this.micOn;
    this.updateTrack();
    this.connect();
  }

  private async openMic(): Promise<void> {
    this.recorder = await Recorder.open((pcm, level) => this.onMicFrame(pcm, level), () => {
      if (this.closed) return;
      this.recorder?.close();
      this.recorder = null;
      this.setMic(false);
      this.options.onEvent({
        type: "error", code: "mic_lost", retryable: false,
        message: "The microphone was disconnected. Connect it and tap the mic, or type instead.",
      });
    });
    if (this.closed) this.recorder.close();
  }

  /**
   * Open or close the learner's mic. While it is off, Feynman waits for a typed answer.
   * Turning it on asks for the microphone if there is none yet, and can throw MicError.
   */
  async setMic(on: boolean): Promise<void> {
    if (on && !this.recorder) await this.openMic();
    this.micOn = on;
    this.updateTrack();
    if (on) this.recorder?.reset();
    this.send({ type: "mic", on });
    this.options.onMic?.(on);
  }

  /** Answer by typing, or by tapping options on a question card. Stops Feynman if he is speaking. */
  answer(answer: { text?: string; choices?: number[] }): void {
    this.stopSpeech();
    this.send({ type: "answer", ...answer });
  }

  /** The visual has finished, or was closed. The next question waits for this. */
  visualDone(): void {
    this.send({ type: "visual.done" });
  }

  /** What Feynman said in a turn, as a WAV file. Null if this page did not hear it. */
  recording(turn: number): Blob | null {
    const chunks = this.recordings.get(turn);
    return chunks?.length ? wav(chunks) : null;
  }

  /** Begin a phase. Safe to call before the connection is ready. */
  start(phase: StartPhase): void {
    this.phase = phase;
    this.started = false;
    this.updateTrack();
    this.sendStart();
  }

  /** "I'm done": end the learner's turn now. */
  done(): void {
    this.send({ type: "done" });
  }

  /** "Tap to interrupt": stop Feynman and listen. */
  interrupt(): void {
    if (!this.speaking) return;
    this.send({ type: "interrupt", turn: this.turn });
    this.stopSpeech();
  }

  retry(): void {
    this.send({ type: "retry" });
  }

  /** Skip the pretest or the current gap. */
  skip(): void {
    this.stopSpeech();
    this.send({ type: "skip" });
  }

  /** End the grill early and grade what we have. */
  end(): void {
    this.stopSpeech();
    this.send({ type: "end" });
  }

  /** Disconnect and release the microphone. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    this.phase = null;
    this.stopSpeech();
    this.recorder?.close();
    void this.playContext?.close().catch(() => {});
    this.socket?.close(1000);
    this.socket = this.recorder = this.playContext = this.player = null;
    this.options.onStatus?.("closed");
  }

  /** Start over with a new connection, when the old one may be dead without knowing it. */
  reconnect(): void {
    if (this.closed || !this.socket) return;
    clearTimeout(this.timer);
    const old = this.socket;
    this.failures = 1;
    this.stopSpeech();
    this.connect();
    old.close();
  }

  // ---------- connection ----------

  private connect(): void {
    if (!this.socket) this.status("connecting");
    else if (this.failures) this.status("reconnecting");
    const base = new URL(this.options.baseUrl ?? location.origin);
    base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
    base.pathname = `/api/sessions/${encodeURIComponent(this.options.sessionId)}/voice`;
    const socket = new WebSocket(base);
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    this.started = false;
    socket.onmessage = ({ data }) => {
      if (socket !== this.socket) return;
      if (typeof data === "string") this.onMessage(JSON.parse(data) as ServerEvent);
      else this.onAudio(data);
    };
    socket.onclose = ({ code }) => {
      if (socket !== this.socket || this.closed) return;
      this.stopSpeech();
      if (code === MOVED) return this.connect();
      const delay = RECONNECT_DELAYS[this.failures++];
      if (FINAL_CLOSE_CODES.includes(code) || delay === undefined) {
        if (code === 4009) {
          this.options.onEvent({
            type: "error", code: "replaced", retryable: false, message: "This session is open in another tab.",
          });
        } else if (delay === undefined) {
          this.options.onEvent({
            type: "error", code: "disconnected", retryable: false, message: "The connection was lost. Reload to go on.",
          });
        }
        this.close();
        return;
      }
      this.status("reconnecting");
      this.timer = setTimeout(() => this.connect(), delay);
    };
  }

  private status(status: VoiceStatus): void {
    this.options.onStatus?.(status);
  }

  private send(message: object): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private sendStart(): void {
    if (!this.phase || this.started || this.failures || this.socket?.readyState !== WebSocket.OPEN) return;
    this.started = true;
    this.send({ type: "start", phase: this.phase });
  }

  private onMessage(event: ServerEvent): void {
    switch (event.type) {
      case "ready":
        this.failures = 0;
        this.status("open");
        // After a reconnect the server may have moved on, so only resume a phase it still expects.
        if (this.phase && event.phase !== this.phase) this.phase = null;
        this.updateTrack();
        if (!this.micOn) this.send({ type: "mic", on: false });
        this.sendStart();
        break;
      case "mic": // the server stopped listening because nobody spoke
        this.micOn = event.on;
        this.updateTrack();
        this.options.onMic?.(event.on);
        break;
      case "speech.start":
        this.player?.stop();
        this.turn = event.turn;
        this.recordings.set(event.turn, []);
        this.dropAudio = this.speechEnded = false;
        this.setSpeaking(true);
        break;
      case "speech.end":
        if (event.turn !== this.turn) break;
        this.speechEnded = true;
        if (event.interrupted) this.stopSpeech();
        else this.finishSpeech();
        break;
      case "stage":
        this.phase = null;
        this.updateTrack();
        break;
    }
    this.options.onEvent(event);
  }

  // ---------- audio ----------

  private onAudio(data: ArrayBuffer): void {
    this.recordings.get(this.turn)?.push(data);
    if (!this.dropAudio) this.player?.push(data);
  }

  private onMicFrame(pcm: ArrayBuffer, level: number): void {
    // Half-duplex: never send Feynman's own voice back.
    if (!this.phase || !this.started || this.speaking || !this.micOn) return;
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    this.socket.send(pcm);
    this.options.onLevel?.(level);
  }

  /** Called when playback runs dry, and when the server has sent everything. */
  private finishSpeech(): void {
    if (!this.speaking || !this.speechEnded || this.player?.playing) return;
    this.send({ type: "playback.done", turn: this.turn });
    this.setSpeaking(false);
  }

  private stopSpeech(): void {
    this.dropAudio = true;
    this.player?.stop();
    this.setSpeaking(false);
  }

  private setSpeaking(speaking: boolean): void {
    if (speaking === this.speaking) return;
    this.speaking = speaking;
    if (!speaking) this.recorder?.reset(); // drop the tail of Feynman's voice
    this.options.onSpeaking?.(speaking);
  }

  /** The mic only hears silence outside a voice phase, such as while the brief is open. */
  private updateTrack(): void {
    this.recorder?.enable(this.phase !== null && this.micOn);
  }
}
