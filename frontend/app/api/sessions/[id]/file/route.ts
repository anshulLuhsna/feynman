import { tokenFrom } from "@/lib/server/crypto";
import { fromUnknown, readJson } from "@/lib/server/http";
import { graphFrom } from "@/lib/server/notes";
import { bundle, fileInternal, requireSession, requireStage } from "@/lib/server/session";
import type { NoteRecord } from "@/lib/server/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = await readJson<{ token?: string; notes?: NoteRecord[] }>(request);
    const session = requireSession(tokenFrom(request, body), id);
    requireStage(session, "repair", "filed");
    if (session.stage === "filed" && session.note_slug) {
      return Response.json(bundle(session, { graph: graphFrom(body.notes || []) }));
    }
    const note = await fileInternal(session, body.notes || []);
    const notes = [...(body.notes || []).filter((item) => item.slug !== note.slug), note];
    return Response.json(bundle(session, { note, graph: graphFrom(notes) }));
  } catch (error) {
    return fromUnknown(error);
  }
}
