import { fromUnknown, readJson } from "@/lib/server/http";
import { bundle, createInternal } from "@/lib/server/session";
import type { NoteRecord } from "@/lib/server/types";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  try {
    const body = await readJson<{
      topic?: string;
      goal?: string;
      source_text?: string;
      note_slug?: string;
      notes?: NoteRecord[];
    }>(request);
    const session = createInternal(body);
    return Response.json(bundle(session));
  } catch (error) {
    return fromUnknown(error);
  }
}
