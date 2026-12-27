import { tokenFrom } from "@/lib/server/crypto";
import { fromUnknown, readJson } from "@/lib/server/http";
import { prepareSession } from "@/lib/server/prepare";
import { bundle, requireSession } from "@/lib/server/session";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = await readJson<{ token?: string; source_text?: string }>(request);
    const session = requireSession(tokenFrom(request, body), id);
    if (body.source_text && !session.rubric) session.source_text = body.source_text.slice(0, 20000);
    if (!session.brief?.markdown || !session.rubric) {
      if (session.stage === "pretest") session.stage = "pretest";
      await prepareSession(session);
    }
    return Response.json(bundle(session));
  } catch (error) {
    return fromUnknown(error);
  }
}
