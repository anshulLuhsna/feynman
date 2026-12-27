// Speech to text before there is a session, for the topic on the home page.

import { apiBase } from "../api";
import type { Problem } from "../contract";
import { MicError, Recorder } from "./index";

export type DictationOptions = {
  onText: (text: string) => void;
  /** Called once, with the problem if something went wrong. */
  onEnd: (problem?: Problem) => void;
};

const DOWN: Problem = { code: "voice_failed", message: "The voice connection failed. Try again, or type it.", retryable: true };

export class Dictation {
  private recorder: Recorder | null = null;
  private socket: WebSocket | null = null;
  private early: ArrayBuffer[] = []; // said while the connection was opening
  private finishing = false;
  private ended = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private options: DictationOptions) {}

  /** Throws MicError. Call it from a click, a tap or a key. */
  async start(): Promise<void> {
    const url = new URL("/api/dictate", apiBase() || location.origin);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    try {
      this.recorder = await Recorder.open((pcm) => this.frame(pcm), () => this.end({ code: "mic_lost", message: "The microphone was disconnected.", retryable: false }));
    } catch (error) {
      this.ended = true;
      throw error instanceof MicError ? error : new MicError("busy", "The microphone could not be opened.");
    }
    if (this.ended) return this.recorder.close();
    const socket = (this.socket = new WebSocket(url));
    this.timer = setTimeout(() => this.end(DOWN), 10000); // the server never picked up
    socket.onopen = () => {
      clearTimeout(this.timer);
      this.early.forEach((pcm) => socket.send(pcm));
      this.early = [];
      if (this.finishing) socket.send('{"type":"done"}');
    };
    socket.onmessage = ({ data }) => {
      const event = JSON.parse(data);
      if (event.type === "error") return this.end({ ...DOWN, ...event });
      if (event.text) this.options.onText(event.text);
      if (event.final) this.end();
    };
    socket.onclose = () => this.end();
    socket.onerror = () => this.end(DOWN);
  }

  /** The learner has finished. The last words can still arrive after this. */
  done(): void {
    if (this.finishing || this.ended) return;
    this.finishing = true;
    this.recorder?.enable(false);
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send('{"type":"done"}');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.end(), 6000);
  }

  cancel(): void {
    this.options.onEnd = () => {};
    this.end();
  }

  private frame(pcm: ArrayBuffer): void {
    if (this.finishing) return;
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(pcm);
    else if (this.early.length < 50) this.early.push(pcm);
  }

  private end(problem?: Problem): void {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.timer);
    this.recorder?.close();
    this.socket?.close();
    this.options.onEnd(problem);
  }
}
