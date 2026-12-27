import { fromUnknown, readJson } from "@/lib/server/http";
import { findNote } from "@/lib/server/notes";
import type { NoteRecord } from "@/lib/server/types";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const note = findNote(decodeURIComponent(slug));
    if (!note) return Response.json({ error: { code: "not_found", message: "That note does not exist.", retryable: false } }, { status: 404 });
    return Response.json(note);
  } catch (error) {
    return fromUnknown(error);
  }
}

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const body = await readJson<{ notes?: NoteRecord[] }>(request);
    const note = findNote(decodeURIComponent(slug), body.notes || []);
    if (!note) return Response.json({ error: { code: "not_found", message: "That note does not exist.", retryable: false } }, { status: 404 });
    return Response.json(note);
  } catch (error) {
    return fromUnknown(error);
  }
}
