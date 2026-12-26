// Run: node --test tests/
import assert from "node:assert/strict";
import { test } from "node:test";
import { MIC_WORKLET } from "../frontend/lib/voice/index.ts";

/** Feed a tone through the worklet in 128-sample blocks, as a browser does. */
function record(rate, hz, seconds = 1, channels = 1) {
  const frames = [];
  let Processor;
  class Base { port = { postMessage: (m) => frames.push(new Int16Array(m.pcm)) }; }
  new Function("sampleRate", "AudioWorkletProcessor", "registerProcessor", MIC_WORKLET)(
    rate, Base, (_, c) => (Processor = c));
  const mic = new Processor();
  for (let at = 0; at < rate * seconds; at += 128) {
    const block = Float32Array.from({ length: 128 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * (at + i)) / rate));
    mic.process([Array(channels).fill(block)]);
  }
  return frames;
}

const samples = (frames) => frames.flatMap((f) => [...f]).slice(400); // skip the filter's start
const loudness = (x) => Math.sqrt(x.reduce((s, v) => s + (v / 32767) ** 2, 0) / x.length);

for (const rate of [16000, 44100, 48000, 96000]) {
  test(`${rate} Hz mic becomes clean 16 kHz frames`, () => {
    const frames = record(rate, 1000);
    assert.ok(frames.length === 9 || frames.length === 10, `${frames.length} frames in a second`);
    assert.ok(frames.every((f) => f.length === 1600));
    const x = samples(frames);
    assert.ok(Math.abs(loudness(x) - 0.3536) < 0.01, `loudness ${loudness(x)}`);
    // The pitch must survive: count upward zero crossings.
    const crossings = x.filter((v, i) => i && x[i - 1] < 0 && v >= 0).length;
    assert.ok(Math.abs(crossings / (x.length / 16000) - 1000) < 5, `pitch ${crossings / (x.length / 16000)}`);
  });
}

test("sound above 8 kHz does not alias into speech", () => {
  assert.ok(loudness(samples(record(48000, 12000))) < 0.005);
});

test("a stereo mic is mixed to mono at the same loudness", () => {
  assert.ok(Math.abs(loudness(samples(record(48000, 1000, 1, 2))) - 0.3536) < 0.01);
});
