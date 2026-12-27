import { tokenFrom } from "@/lib/server/crypto";
import { apiError, fromUnknown } from "@/lib/server/http";
import { requireSession } from "@/lib/server/session";
import { runVoiceTurn } from "@/lib/server/voice";
import type { Phase } from "@/lib/contract";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const token = String(form.get("token") || tokenFrom(request) || "");
    const session = requireSession(token, String(form.get("id") || "") || undefined);
    const action = String(form.get("action") || "start") as "start" | "heard" | "skip" | "end" | "retry";
    const phase = (String(form.get("phase") || "") || undefined) as Phase | undefined;
    const transcript = String(form.get("transcript") || "");
    const file = form.get("audio");
    let audio: Buffer | undefined;
    let mime = "audio/wav";
    if (file && typeof file !== "string") {
      audio = Buffer.from(await file.arrayBuffer());
      mime = file.type || mime;
    }
    if (!["start", "heard", "skip", "end", "retry"].includes(action)) {
      return apiError(422, "invalid_request", "Unknown voice action.");
    }
    const result = await runVoiceTurn(session, { action, phase, audio, mime, transcript });
    return Response.json(result);
  } catch (error) {
    return fromUnknown(error);
  }
}
