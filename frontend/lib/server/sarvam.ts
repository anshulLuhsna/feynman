const CHAT_URL = "https://api.sarvam.ai/v2/chat/completions";
const STT_URL = "https://api.sarvam.ai/speech-to-text";
const TTS_URL = "https://api.sarvam.ai/text-to-speech";
const EXA_URL = "https://api.exa.ai/search";

export const LIVE_MODEL = "sarvam-105b-conversations";

function sarvamKey(): string {
  return process.env.SARVAM_API_KEY?.trim() || "";
}

export function hasSarvam(): boolean {
  return Boolean(sarvamKey());
}

function extractJson(text: string): Record<string, unknown> {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const data = JSON.parse(trimmed);
    if (data && typeof data === "object") return data as Record<string, unknown>;
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]) as Record<string, unknown>;
  }
  throw new Error("Model JSON was not an object");
}

export async function completeJson(
  messages: { role: string; content: string }[],
  schema: Record<string, unknown>,
  name: string,
  maxTokens = 1600,
): Promise<Record<string, unknown> | null> {
  const key = sarvamKey();
  if (!key) return null;
  const body = {
    model: LIVE_MODEL,
    messages,
    temperature: 0.2,
    reasoning_effort: null,
    max_tokens: maxTokens,
    response_format: { type: "json_schema", json_schema: { name, strict: true, schema } },
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(CHAT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-subscription-key": key,
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({ ...body, temperature: 0.2 + attempt * 0.1 }),
      });
      if (!response.ok) {
        if ([400, 401, 402, 403].includes(response.status)) return null;
        continue;
      }
      const payload = (await response.json()) as { choices?: { message?: { content?: string } }[] };
      const content = payload.choices?.[0]?.message?.content || "";
      return extractJson(content);
    } catch (error) {
      console.warn("Sarvam chat failed", error);
    }
  }
  return null;
}

export async function completeText(system: string, user: string, maxTokens = 200): Promise<string | null> {
  const key = sarvamKey();
  if (!key) return null;
  try {
    const response = await fetch(CHAT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": key,
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: LIVE_MODEL,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: 0.3,
        reasoning_effort: null,
        max_tokens: maxTokens,
      }),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    return payload.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  }
}

function wavDurationSeconds(buffer: Buffer): number {
  if (buffer.length < 44) return 0;
  const sampleRate = buffer.readUInt32LE(24) || 16000;
  const bits = buffer.readUInt16LE(34) || 16;
  const channels = buffer.readUInt16LE(22) || 1;
  const dataSize = Math.max(0, buffer.length - 44);
  return dataSize / (sampleRate * channels * (bits / 8));
}

function sliceWav(buffer: Buffer, startSec: number, durationSec: number): Buffer {
  const sampleRate = buffer.readUInt32LE(24) || 16000;
  const bits = buffer.readUInt16LE(34) || 16;
  const channels = buffer.readUInt16LE(22) || 1;
  const bytesPerSec = sampleRate * channels * (bits / 8);
  const start = 44 + Math.floor(startSec * bytesPerSec);
  const end = Math.min(buffer.length, start + Math.floor(durationSec * bytesPerSec));
  const data = buffer.subarray(start, end);
  const header = Buffer.from(buffer.subarray(0, 44));
  header.writeUInt32LE(36 + data.length, 4);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

async function transcribeOnce(file: Buffer, filename: string, mime: string): Promise<string> {
  const key = sarvamKey();
  if (!key) return "";
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(file)], { type: mime }), filename);
  form.set("model", "saaras:v4");
  form.set("mode", "transcribe");
  form.set("language_code", "en-IN");
  const response = await fetch(STT_URL, {
    method: "POST",
    headers: { "api-subscription-key": key },
    body: form,
  });
  if (!response.ok) {
    const detail = await response.text();
    throw Object.assign(new Error("Speech recognition failed. Try that turn again."), {
      status: 502,
      code: "stt_failed",
      retryable: true,
      detail,
    });
  }
  const payload = (await response.json()) as { transcript?: string };
  return (payload.transcript || "").trim();
}

export async function transcribeAudio(file: Buffer, mime = "audio/wav"): Promise<string> {
  if (!file.length) return "";
  if (!hasSarvam()) return "";
  const isWav = mime.includes("wav") || file.subarray(0, 4).toString() === "RIFF";
  if (isWav && wavDurationSeconds(file) > 29) {
    const parts: string[] = [];
    const total = wavDurationSeconds(file);
    for (let start = 0; start < total; start += 25) {
      const chunk = sliceWav(file, start, 25);
      const text = await transcribeOnce(chunk, "turn.wav", "audio/wav");
      if (text) parts.push(text);
    }
    return parts.join(" ").trim();
  }
  const filename = mime.includes("webm") ? "turn.webm" : mime.includes("ogg") ? "turn.ogg" : "turn.wav";
  return transcribeOnce(file, filename, mime || "audio/wav");
}

export function silentWav(seconds = 0.4, sampleRate = 22050): Buffer {
  const samples = Math.floor(seconds * sampleRate);
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

export async function speak(text: string): Promise<string> {
  const key = sarvamKey();
  if (!key) return silentWav(Math.min(2.5, 0.4 + text.length / 40)).toString("base64");
  const response = await fetch(TTS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-subscription-key": key,
    },
    body: JSON.stringify({
      text: text.slice(0, 2400),
      language_code: "en-IN",
      model: "bulbul:v3",
      speaker: "ratan",
      speech_sample_rate: 22050,
      output_audio_codec: "wav",
    }),
  });
  if (!response.ok) {
    throw Object.assign(new Error("The voice could not speak. Try that turn again."), {
      status: 502,
      code: "tts_failed",
      retryable: true,
    });
  }
  const payload = (await response.json()) as { audios?: string[] };
  const audio = payload.audios?.[0];
  if (!audio) {
    throw Object.assign(new Error("The voice returned no audio. Try that turn again."), {
      status: 502,
      code: "tts_failed",
      retryable: true,
    });
  }
  return audio;
}

export async function searchExa(topic: string, goal: string): Promise<{ title: string; url: string; highlights: string[] }[]> {
  const key = process.env.EXA_API_KEY?.trim();
  if (!key) return [];
  try {
    const response = await fetch(EXA_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": key },
      body: JSON.stringify({
        query: `${topic}. Goal: ${goal}. Explain the core idea, the mechanism, and one concrete example.`,
        type: "auto",
        numResults: 5,
        contents: { highlights: true },
      }),
    });
    if (!response.ok) return [];
    const payload = (await response.json()) as { results?: { title?: string; url?: string; highlights?: string[] }[] };
    return (payload.results || [])
      .filter((item) => item.url)
      .map((item) => ({
        title: item.title || item.url || "Source",
        url: item.url || "",
        highlights: (item.highlights || []).slice(0, 4),
      }));
  } catch {
    return [];
  }
}
